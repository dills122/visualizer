import { big, label, type Pieces, type Span } from './pieces';
import { Findings, MOST_TEXT, unknown, utf16big, type Tags } from './text';

const ITEMS: Record<string, keyof Tags | 'band'> = { '\xa9nam': 'title', '\xa9ART': 'artist', aART: 'band', '\xa9gen': 'genre' };

/** Reads the tags of an MP4 file. They are often at its end, but the way there leads past the music, not through it. */
export async function mp4(pieces: Pieces): Promise<Tags> {
  let inside: Span | null = { from: 0, to: pieces.file.size };
  for (const type of ['moov', 'udta', 'meta', 'ilst']) {
    inside = await first(pieces, inside, type);
    if (!inside) return {};
    if (type === 'meta') {
      // Four bytes for a version come first, except in files from QuickTime.
      const head = await pieces.at(inside.from, 8);
      if (head && label(head, 4) !== 'hdlr') inside.from += 4;
    }
  }
  const found = new Findings();
  for await (const item of boxes(pieces, inside)) {
    if (!ITEMS[item.type]) continue;
    for await (const { type, from, to } of boxes(pieces, item)) {
      if (type !== 'data' || to - from <= 8) continue;
      const kind = await pieces.at(from, 4);
      const value = await pieces.at(from + 8, Math.min(to - from - 8, MOST_TEXT));
      if (kind && value) found.add(ITEMS[item.type], (big(kind) === 2 ? utf16big : unknown)(value));
    }
  }
  return found.tags;
}

async function first(pieces: Pieces, span: Span, type: string): Promise<Span | null> {
  for await (const box of boxes(pieces, span)) if (box.type === type) return box;
  return null;
}

/** The boxes that a part of the file is made of. */
async function* boxes(pieces: Pieces, { from, to }: Span): AsyncGenerator<Span & { type: string }> {
  for (let at = from; at + 8 <= to;) {
    const head = await pieces.at(at, 8);
    if (!head) return;
    let [size, body] = [big(head), 8];
    if (size === 0) size = to - at; // it runs to the end
    if (size === 1) { // too large for 32 bits
      const long = await pieces.at(at + 8, 8);
      if (!long) return;
      [size, body] = [big(long, 0, 8), 16];
    }
    if (size < body) return;
    const end = Math.min(at + size, to);
    yield { type: label(head, 4), from: at + body, to: end };
    at = end;
  }
}
