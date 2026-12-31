import { big, label, Pieces, type Span } from './pieces';
import { Findings, MOST_TEXT, tidy, unknown, utf16, utf16big, utf8, type Tags } from './text';

const FRAMES: Record<string, keyof Tags | 'band'> = {
  TIT2: 'title', TCON: 'genre', TPE1: 'artist', TPE2: 'band',
  TT2: 'title', TCO: 'genre', TP1: 'artist', TP2: 'band',
};
const DECODERS = [unknown, utf16, utf16big, utf8];
/** Tags changed as a whole have to be read as a whole. Without a large cover they are far smaller than this. */
const MOST_WHOLE = 2 * 2 ** 20;

/** Seven bits to a byte, so that a size never looks like the start of music. */
const safe = (bytes: Uint8Array, at: number) => bytes.subarray(at, at + 4).reduce((n, byte) => n * 128 + (byte & 0x7f), 0);

/** Reads an ID3 tag of version 2.2, 2.3 or 2.4, and says where it ends: at `start` if there is none. */
export async function id3v2(pieces: Pieces, start = 0): Promise<{ tags: Tags; end: number }> {
  const head = await pieces.at(start, 10);
  if (!head || label(head, 0, 3) !== 'ID3') return { tags: {}, end: start };
  const [version, flags, size] = [head[3], head[5], safe(head, 6)];
  const span = { from: start + 10, to: Math.min(start + 10 + size, pieces.file.size) };
  const end = start + 10 + size + (version === 4 && flags & 0x10 ? 10 : 0);
  const compressed = version === 2 && (flags & 0x40) !== 0;
  if (version < 2 || version > 4 || compressed) return { tags: {}, end };

  const changed = (flags & 0x80) !== 0;
  if (!changed || version === 4) return { tags: await frames(pieces, span, version, flags), end };
  // Before 2.4, the sizes inside are those from before the tag was changed, so the change is undone first.
  const whole = await pieces.at(span.from, Math.min(span.to - span.from, MOST_WHOLE));
  if (!whole) return { tags: {}, end };
  const original = restored(whole);
  return { tags: await frames(new Pieces(new Blob([original])), { from: 0, to: original.length }, version, flags), end };
}

/** The 128 bytes at the end of a file that were all there was at first. */
export async function id3v1(pieces: Pieces): Promise<Tags> {
  const tail = await pieces.at(pieces.file.size - 128, 128);
  if (!tail || label(tail, 0, 3) !== 'TAG') return {};
  const found = new Findings();
  found.add('title', unknown(tail.subarray(3, 33)).split('\0')[0]);
  found.add('artist', unknown(tail.subarray(33, 63)).split('\0')[0]);
  return found.tags;
}

async function frames(pieces: Pieces, { from, to }: Span, version: number, flags: number): Promise<Tags> {
  const found = new Findings();
  const [idLength, headLength] = version === 2 ? [3, 6] : [4, 10];
  let at = from;
  if (version > 2 && flags & 0x40) {
    const extended = await pieces.at(at, 4);
    if (extended) at += version === 4 ? safe(extended, 0) : 4 + big(extended);
  }
  while (at + headLength < to) {
    const head = await pieces.at(at, headLength);
    if (!head) break;
    const id = label(head, 0, idLength);
    if (!/^[A-Z\d]+$/.test(id)) break; // the rest is filling
    let size = version === 2 ? big(head, 3, 3) : big(head, 4);
    if (version === 4) size = await size4(pieces, head, at, to);
    const body = at + headLength;
    if (body + size > to) break;
    if (FRAMES[id]) found.add(FRAMES[id], ...await text(pieces, body, size, version, version === 2 ? 0 : head[9], flags));
    at = body + size;
  }
  return found.tags;
}

/** Old versions of iTunes wrote ordinary numbers in 2.4 tags. The size that leads to another frame is the right one. */
async function size4(pieces: Pieces, head: Uint8Array, at: number, to: number): Promise<number> {
  const [right, wrong] = [safe(head, 4), big(head, 4)];
  const leads = async (size: number) => {
    const next = at + 10 + size;
    const id = next < to ? await pieces.at(next, Math.min(4, to - next)) : null;
    return next === to || (id !== null && /^([A-Z\d]{4}|\0+)$/.test(label(id)));
  };
  return right === wrong || await leads(right) || !await leads(wrong) ? right : wrong;
}

async function text(pieces: Pieces, at: number, size: number, version: number, format: number, flags: number): Promise<string[]> {
  const later = version === 4;
  if (format & (later ? 0x0c : 0xc0)) return []; // compressed or encrypted
  let skip = 0;
  if (format & (later ? 0x40 : 0x20)) skip += 1; // the group it belongs to
  if (later && format & 0x01) skip += 4; // its length, once more
  let body = size > skip ? await pieces.at(at + skip, Math.min(size - skip, MOST_TEXT)) : null;
  if (!body) return [];
  if (later && (format & 0x02 || flags & 0x80)) body = restored(body);
  const texts = (DECODERS[body[0]]?.(body.subarray(1)) ?? '').split('\0');
  // Since 2.4 there can be several. Before that, anything after the first is left over from something else.
  return later ? texts : texts.filter(tidy).slice(0, 1);
}

/** Undoes "unsynchronisation": a zero put after every 0xff, so that old players would not take a tag for music. */
function restored(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.length);
  let length = 0;
  for (let i = 0; i < bytes.length; i++) {
    out[length++] = bytes[i];
    if (bytes[i] === 0xff && bytes[i + 1] === 0) i++;
  }
  return out.subarray(0, length);
}
