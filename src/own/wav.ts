import { id3v2 } from './id3';
import { label, little, type Pieces, type Span } from './pieces';
import { Findings, MOST_TEXT, unknown, type Tags } from './text';

const ITEMS: Record<string, keyof Tags> = { INAM: 'title', IART: 'artist', IGNR: 'genre' };

/** Reads the tags of a WAV file, which some programs write in its own way and others as ID3. */
export async function wav(pieces: Pieces): Promise<Tags> {
  const found = new Findings();
  let id3: Tags = {};
  for await (const { id, from, to } of chunks(pieces, { from: 12, to: pieces.file.size })) {
    if (/^id3 $/i.test(id)) id3 = (await id3v2(pieces, from)).tags;
    const kind = id === 'LIST' ? await pieces.at(from, 4) : null;
    if (!kind || label(kind) !== 'INFO') continue;
    for await (const item of chunks(pieces, { from: from + 4, to })) {
      const value = ITEMS[item.id] ? await pieces.at(item.from, Math.min(item.to - item.from, MOST_TEXT)) : null;
      if (value) found.add(ITEMS[item.id], unknown(value).split('\0')[0]);
    }
  }
  return { ...found.tags, ...id3 };
}

/** The chunks that a part of the file is made of. */
async function* chunks(pieces: Pieces, { from, to }: Span): AsyncGenerator<Span & { id: string }> {
  for (let at = from; at + 8 <= to;) {
    const head = await pieces.at(at, 8);
    if (!head) return;
    const end = Math.min(at + 8 + little(head, 4), to);
    yield { id: label(head), from: at + 8, to: end };
    // An odd length is filled up with a zero, unless the program forgot. No chunk's name starts with one.
    const filling = little(head, 4) % 2 ? await pieces.at(end, 1) : null;
    at = end + (filling?.[0] === 0 ? 1 : 0);
  }
}
