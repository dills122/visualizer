/** Builds tagged music files byte by byte, without any music in them. */

export type Bytes = Uint8Array<ArrayBuffer>;

export function bytes(...parts: (number | string | Uint8Array)[]): Bytes {
  const arrays = parts.map((p) => (typeof p === 'number' ? Uint8Array.of(p) : typeof p === 'string' ? latin(p) : p));
  const all = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const array of arrays) {
    all.set(array, at);
    at += array.length;
  }
  return all;
}
export const latin = (text: string): Bytes => Uint8Array.from(text, (c) => c.charCodeAt(0));
export const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
export const utf16 = (text: string, order: 'little' | 'big'): Bytes =>
  Uint8Array.from([...text].flatMap((c) => c.split('')).flatMap((c) => {
    const pair = [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8];
    return order === 'little' ? pair : pair.reverse();
  }));

export const big = (n: number, size = 4) => Uint8Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** (size - 1 - i)) % 256);
export const little = (n: number, size = 4) => big(n, size).reverse();
/** Seven bits to a byte, as ID3 writes sizes. */
export const safe = (n: number) => Uint8Array.from({ length: 4 }, (_, i) => (n >> (7 * (3 - i))) & 0x7f);

export const file = (name: string, ...parts: Uint8Array[]) => new File(parts as Bytes[], name);

// ID3

/** Text as version 2 stores it, with the number of its encoding in front. */
export const text = {
  latin: (t: string) => bytes(0, latin(t)),
  utf16: (t: string) => bytes(1, 0xff, 0xfe, utf16(t, 'little')),
  utf16big: (t: string) => bytes(1, 0xfe, 0xff, utf16(t, 'big')),
  utf16bare: (t: string) => bytes(2, utf16(t, 'big')),
  utf8: (t: string) => bytes(3, utf8(t)),
};

export function frame(version: 2 | 3 | 4, id: string, body: Uint8Array, { flags = 0, size = body.length } = {}): Bytes {
  if (version === 2) return bytes(id, big(size, 3), body);
  return bytes(id, version === 4 ? safe(size) : big(size), 0, flags, body);
}

export function id3(version: 2 | 3 | 4, body: Uint8Array, { flags = 0, size = body.length } = {}): Bytes {
  return bytes('ID3', version, 0, flags, safe(size), body);
}

export const id3v1 = (title: string, artist: string) =>
  bytes('TAG', latin(title.padEnd(30, '\0')), latin(artist.padEnd(30, '\0')), new Uint8Array(65));

/** Puts a zero after every 0xff, so that nothing in a tag looks like the start of music. */
export const unsynchronised = (data: Uint8Array) => Uint8Array.from([...data].flatMap((b) => (b === 0xff ? [b, 0] : [b])));

// Vorbis comments

export const comments = (...lines: (string | Uint8Array)[]) => bytes(
  little(4), 'test', little(lines.length),
  ...lines.map((line) => (typeof line === 'string' ? utf8(line) : line)).flatMap((line) => [little(line.length), line]),
);

export const flacBlock = (type: number, body: Uint8Array, last = false) => bytes(type | (last ? 0x80 : 0), big(body.length, 3), body);

/** Cuts packets into pages of an Ogg stream, each packet starting on a page of its own. */
export function ogg(serial: number, packets: Uint8Array[], segments = 255): Bytes {
  const pages: Uint8Array[] = [];
  packets.forEach((packet, p) => {
    const lacing = [...Array<number>(Math.floor(packet.length / 255)).fill(255), packet.length % 255];
    for (let at = 0, from = 0; at < lacing.length; at += segments) {
      const table = lacing.slice(at, at + segments);
      const length = table.reduce((a, b) => a + b, 0);
      const kind = (at > 0 ? 1 : 0) | (p === 0 ? 2 : 0);
      pages.push(bytes(
        'OggS', 0, kind, new Uint8Array(8), little(serial), little(pages.length), little(0), table.length, Uint8Array.from(table),
        packet.subarray(from, from + length),
      ));
      from += length;
    }
  });
  return bytes(...pages);
}

// MP4 and WAV

export const box = (type: string, ...parts: Uint8Array[]) => {
  const body = bytes(...parts);
  return bytes(big(body.length + 8), latin(type), body);
};

export const chunk = (id: string, ...parts: Uint8Array[]) => {
  const body = bytes(...parts);
  return bytes(latin(id), little(body.length), body, new Uint8Array(body.length % 2));
};
