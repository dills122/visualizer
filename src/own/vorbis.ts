import { big, label, little, Pieces, type Span } from './pieces';
import { Findings, MOST_TEXT, utf8, type Tags } from './text';

const NAMES: Record<string, keyof Tags | 'band'> = { TITLE: 'title', ARTIST: 'artist', ALBUMARTIST: 'band', GENRE: 'genre' };

/** Reads the comments of a FLAC file that begins at `start`. */
export async function flac(pieces: Pieces, start = 0): Promise<Tags> {
  for (let at = start + 4; ;) {
    const head = await pieces.at(at, 4);
    if (!head) return {};
    const [from, size] = [at + 4, big(head, 1, 3)];
    if ((head[0] & 0x7f) === 4) return comments(pieces, { from, to: Math.min(from + size, pieces.file.size) });
    if (head[0] & 0x80) return {}; // that was the last block before the music
    at = from + size;
  }
}

/** Reads the comments of an Ogg file with Vorbis, Opus or FLAC in it, which are the second packet of its stream. */
export async function ogg(pieces: Pieces): Promise<Tags> {
  const packet = await secondPacket(pieces);
  if (!packet) return {};
  const inside = new Pieces(packet);
  const head = await inside.at(0, 8);
  if (!head) return {};
  const from = label(head, 0, 8) === 'OpusTags' ? 8 : label(head, 0, 7) === '\x03vorbis' ? 7 : (head[0] & 0x7f) === 4 ? 4 : null;
  return from === null ? {} : comments(inside, { from, to: packet.size });
}

/** Puts the packet together from the pages it is spread over. This reads none of it, however large the cover in it is. */
async function secondPacket(pieces: Pieces): Promise<Blob | null> {
  let stream: number | null = null;
  let packets = 0;
  const parts: Blob[] = [];
  for (let at = 0; ;) {
    const head = await pieces.at(at, 27);
    if (!head || label(head) !== 'OggS') return null;
    const table = await pieces.at(at + 27, head[26]);
    if (!table) return null;
    let from = at + 27 + table.length;
    let to = from;
    if (stream === null && head[5] & 2) { // the first page of a stream, of which a file can have several
      const codec = await pieces.at(from, 8);
      if (codec && /^(\x01vorbis|OpusHead|\x7fFLAC)/.test(label(codec, 0, 8))) stream = little(head, 14);
    }
    const ours = little(head, 14) === stream;
    for (const length of table) {
      to += length;
      if (!ours || length === 255) continue; // the packet goes on
      if (packets++ === 1) return new Blob([...parts, pieces.file.slice(from, to)]);
      from = to;
    }
    if (ours && packets === 1) parts.push(pieces.file.slice(from, to));
    at = to;
  }
}

async function comments(pieces: Pieces, { from, to }: Span): Promise<Tags> {
  const found = new Findings();
  const program = await pieces.at(from, 4);
  if (!program) return {};
  let at = from + 4 + little(program) + 4; // past how many there are, since the end is known anyway
  while (at + 4 <= to) {
    const head = await pieces.at(at, 4);
    if (!head) break;
    const size = little(head);
    if (at + 4 + size > to) break;
    const line = await pieces.at(at + 4, Math.min(size, MOST_TEXT));
    if (!line) break;
    const [, name, value] = /^([^=]+)=(.*)$/s.exec(utf8(line)) ?? [];
    if (name) found.add(NAMES[name.toUpperCase()], value);
    at += 4 + size;
  }
  return found.tags;
}
