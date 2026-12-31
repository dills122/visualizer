import { afterEach, describe, expect, test, vi } from 'vitest';
import { readTags } from '../src/own/tags';
import {
  big, box, bytes, chunk, comments, file, flacBlock, frame, id3, id3v1, latin, little, ogg, safe, text, unsynchronised, utf16, utf8,
} from './tagged';

const MB = 2 ** 20;
const music = new Uint8Array(2000).fill(0x55);
const read = (...parts: Uint8Array[]) => readTags(file('x', ...parts));
const nothing = {};

/** How many bytes are read from files while `work` runs. */
async function reading(work: () => Promise<unknown>): Promise<number> {
  let total = 0;
  const original = Blob.prototype.arrayBuffer;
  vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
    total += this.size;
    return original.call(this);
  });
  await work();
  return total;
}
afterEach(() => { vi.restoreAllMocks(); });

describe('ID3 tags, in MP3 files', () => {
  const both = (v: 3 | 4, title: Uint8Array, artist: Uint8Array) => bytes(frame(v, 'TIT2', title), frame(v, 'TPE1', artist));

  test('version 2.2', async () => {
    const tag = id3(2, bytes(frame(2, 'TT2', text.latin('Song')), frame(2, 'TP1', text.utf16('Bänd'))));
    expect(await read(tag, music)).toEqual({ title: 'Song', artist: 'Bänd' });
  });

  test.each([3, 4] as const)('version 2.%i', async (v) => {
    expect(await read(id3(v, both(v, text.latin('Song\0'), text.latin('Band'))), music)).toEqual({ title: 'Song', artist: 'Band' });
  });

  test('every way of writing text', async () => {
    for (const way of [text.utf16, text.utf16big, text.utf16bare, text.utf8]) {
      expect(await read(id3(4, both(4, way('Ночь 夜 🎵'), way('Bänd'))), music)).toEqual({ title: 'Ночь 夜 🎵', artist: 'Bänd' });
    }
    expect((await read(id3(3, frame(3, 'TIT2', text.latin('Café'))), music)).title).toBe('Café');
  });

  test('text that says it is Latin but is not', async () => {
    expect((await read(id3(3, frame(3, 'TIT2', bytes(0, utf8('Café 夜')))), music)).title).toBe('Café 夜');
  });

  test('UTF-16 that leaves out which way round it is', async () => {
    expect((await read(id3(3, frame(3, 'TIT2', bytes(1, utf16('Song', 'little')))), music)).title).toBe('Song');
  });

  test('several artists', async () => {
    expect((await read(id3(4, frame(4, 'TPE1', text.utf8('One\0Two'))), music)).artist).toBe('One, Two');
  });

  test('what follows the end of the text is ignored before version 2.4', async () => {
    expect((await read(id3(3, frame(3, 'TPE1', text.latin('AC/DC\0junk'))), music)).artist).toBe('AC/DC');
  });

  test('the band, where no artist is given', async () => {
    expect((await read(id3(3, frame(3, 'TPE2', text.latin('Band'))), music)).artist).toBe('Band');
    const tag = id3(3, bytes(frame(3, 'TPE2', text.latin('Various')), frame(3, 'TPE1', text.latin('Artist'))));
    expect((await read(tag, music)).artist).toBe('Artist');
  });

  test('a large cover in front is jumped over, not read', async () => {
    const tag = id3(3, bytes(frame(3, 'APIC', new Uint8Array(5 * MB).fill(0xff)), both(3, text.latin('Song'), text.latin('Band'))));
    const song = file('x', tag, new Uint8Array(20 * MB));
    expect(await reading(async () => expect(await readTags(song)).toEqual({ title: 'Song', artist: 'Band' }))).toBeLessThan(50_000);
  });

  test('unsynchronisation of a whole tag, where the sizes are those from before it', async () => {
    const plain = bytes(frame(3, 'APIC', new Uint8Array(3000).fill(0xff)), both(3, text.utf16('Sÿng'), text.utf16('Bänd')));
    expect(await read(id3(3, unsynchronised(plain), { flags: 0x80 }), music)).toEqual({ title: 'Sÿng', artist: 'Bänd' });
  });

  test('unsynchronisation frame by frame, with the length in front', async () => {
    const body = (t: Uint8Array) => bytes(safe(t.length), unsynchronised(t));
    const tag = bytes(frame(4, 'TIT2', body(text.utf16('Sÿng')), { flags: 0x03 }), frame(4, 'TPE1', text.latin('Band')));
    expect(await read(id3(4, tag), music)).toEqual({ title: 'Sÿng', artist: 'Band' });
    expect((await read(id3(4, frame(4, 'TIT2', unsynchronised(text.utf16('Sÿng'))), { flags: 0x80 }), music)).title).toBe('Sÿng');
  });

  test('extended headers', async () => {
    const extended3 = bytes(big(6), new Uint8Array(6));
    expect((await read(id3(3, bytes(extended3, frame(3, 'TIT2', text.latin('Song'))), { flags: 0x40 }), music)).title).toBe('Song');
    const extended4 = bytes(safe(6), 1, 0);
    expect((await read(id3(4, bytes(extended4, frame(4, 'TIT2', text.latin('Song'))), { flags: 0x40 }), music)).title).toBe('Song');
  });

  test('frames in a group', async () => {
    expect((await read(id3(3, frame(3, 'TIT2', bytes(9, text.latin('Song')), { flags: 0x20 })), music)).title).toBe('Song');
    expect((await read(id3(4, frame(4, 'TIT2', bytes(9, text.latin('Song')), { flags: 0x40 })), music)).title).toBe('Song');
  });

  test('compressed and encrypted frames are left alone', async () => {
    const tag = id3(4, bytes(frame(4, 'TIT2', text.latin('zzz'), { flags: 0x08 }), frame(4, 'TPE1', text.latin('Band'))));
    expect(await read(tag, music)).toEqual({ artist: 'Band' });
    expect(await read(id3(3, frame(3, 'TIT2', text.latin('zzz'), { flags: 0x40 })), music)).toEqual(nothing);
  });

  test('version 2.4 with sizes as old iTunes wrote them', async () => {
    const cover = new Uint8Array(300).fill(0xaa);
    const tag = id3(4, bytes(latin('APIC'), big(300), bytes(0, 0), cover, frame(4, 'TIT2', text.latin('Song'))));
    expect((await read(tag, music)).title).toBe('Song');
  });

  test('version 1, for what version 2 leaves out', async () => {
    expect(await read(music, id3v1('Song', 'Band  '))).toEqual({ title: 'Song', artist: 'Band' });
    expect(await read(id3(3, frame(3, 'TIT2', text.latin('Long title'))), music, id3v1('Long', 'Band'))).toEqual({ title: 'Long title', artist: 'Band' });
  });
});

describe('Vorbis comments', () => {
  const said = comments('ALBUM=Record', 'title=Söng = 1', 'Artist=One', 'ARTIST=Two', 'ALBUMARTIST=Various');
  const both = { title: 'Söng = 1', artist: 'One, Two' };
  const picture = flacBlock(6, new Uint8Array(5 * MB));

  test('in FLAC, after a large cover that is jumped over', async () => {
    const song = file('x', latin('fLaC'), flacBlock(0, new Uint8Array(34)), picture, flacBlock(4, said, true), new Uint8Array(20 * MB));
    expect(await reading(async () => expect(await readTags(song)).toEqual(both))).toBeLessThan(50_000);
  });

  test('in FLAC with an ID3 tag stuck on the front', async () => {
    expect(await read(id3(3, frame(3, 'TIT2', text.latin('Other'))), latin('fLaC'), flacBlock(4, said, true))).toEqual(both);
  });

  const heads = {
    Vorbis: [bytes(1, 'vorbis', new Uint8Array(23)), bytes(3, 'vorbis')],
    Opus: [bytes('OpusHead', new Uint8Array(11)), latin('OpusTags')],
    FLAC: [bytes(0x7f, 'FLAC', 1, 0, 0, 1, 'fLaC', flacBlock(0, new Uint8Array(34))), bytes(0x84, big(said.length, 3))],
  };
  test.each(Object.entries(heads))('in Ogg %s', async (_, [first, second]) => {
    expect(await read(ogg(7, [first, bytes(second, said), music]))).toEqual(both);
  });

  test('in Ogg, spread over many pages by a cover that is not read', async () => {
    const long = bytes(latin('OpusTags'), comments(bytes(latin('METADATA_BLOCK_PICTURE='), new Uint8Array(5 * MB).fill(65)), 'TITLE=Song', 'ARTIST=Band'));
    const song = file('x', ogg(7, [heads.Opus[0], long, music]));
    expect(await reading(async () => expect(await readTags(song)).toEqual({ title: 'Song', artist: 'Band' }))).toBeLessThan(500_000);
  });

  test('in Ogg, beside a stream of something else', async () => {
    const other = ogg(1, [latin('fishead\0'), latin('fisbone\0')]);
    const ours = ogg(2, [heads.Opus[0], bytes(latin('OpusTags'), said)]);
    const end = 27 + 1 + heads.Opus[0].length;
    expect(await read(other.subarray(0, 36), ours.subarray(0, end), other.subarray(36), ours.subarray(end))).toEqual(both);
  });
});

describe('MP4 tags', () => {
  const data = (value: Uint8Array, kind = 1) => box('data', big(kind), big(0), value);
  const list = box('ilst', box('\xa9alb', data(utf8('Record'))), box('\xa9nam', data(utf8('Söng'))), box('\xa9ART', data(utf8('Band'))));
  const handler = box('hdlr', new Uint8Array(25));
  const moov = box('moov', box('mvhd', new Uint8Array(100)), box('trak', new Uint8Array(500)), box('udta', box('meta', big(0), handler, list)));
  const start = box('ftyp', latin('M4A \0\0\0\0'));
  const both = { title: 'Söng', artist: 'Band' };

  test('at the start of the file', async () => {
    expect(await read(start, moov, box('mdat', music))).toEqual(both);
  });

  test('at its end, without reading the music on the way', async () => {
    const song = file('x', start, box('mdat', new Uint8Array(20 * MB)), moov);
    expect(await reading(async () => expect(await readTags(song)).toEqual(both))).toBeLessThan(50_000);
  });

  test('after music with a 64-bit size', async () => {
    expect(await read(start, big(1), latin('mdat'), big(music.length + 16, 8), music, moov)).toEqual(both);
  });

  test('in a last part that says only that it runs to the end', async () => {
    expect(await read(start, big(0), moov.subarray(4))).toEqual(both);
  });

  test('without a version in front of the list, as QuickTime writes it', async () => {
    expect(await read(start, box('moov', box('udta', box('meta', handler, list))))).toEqual(both);
  });

  test('the album artist, where no other is given, and UTF-16', async () => {
    const only = box('ilst', box('aART', data(utf16('Bänd', 'big'), 2)));
    expect(await read(start, box('moov', box('udta', box('meta', big(0), handler, only))))).toEqual({ artist: 'Bänd' });
  });
});

describe('WAV tags', () => {
  const wav = (...chunks: Uint8Array[]) => { const all = bytes(latin('WAVE'), ...chunks); return bytes(latin('RIFF'), little(all.length), all); };
  const format = chunk('fmt ', new Uint8Array(16));

  test('after the music', async () => {
    const info = chunk('LIST', latin('INFO'), chunk('ISFT', latin('Lavf\0')), chunk('INAM', latin('Song\0')), chunk('IART', latin('Café\0\0')));
    const song = file('x', wav(format, chunk('data', new Uint8Array(20 * MB + 1)), info));
    expect(await reading(async () => expect(await readTags(song)).toEqual({ title: 'Song', artist: 'Café' }))).toBeLessThan(50_000);
  });

  test('from a program that forgot to fill up odd lengths', async () => {
    const info = bytes(latin('INFO'), latin('INAM'), little(5), latin('Song\0'), latin('IART'), little(4), latin('Band'));
    expect(await read(wav(format, bytes(latin('LIST'), little(info.length), info)))).toEqual({ title: 'Song', artist: 'Band' });
  });

  test('in the variant for files over 4 GB', async () => {
    const rest = chunk('LIST', latin('INFO'), chunk('INAM', latin('Song')));
    expect(await read(latin('RF64'), little(0xffffffff), latin('WAVE'), chunk('ds64', new Uint8Array(28)), rest)).toEqual({ title: 'Song' });
  });

  test('kept as ID3', async () => {
    const tag = id3(3, frame(3, 'TIT2', text.latin('Song')));
    expect(await read(wav(format, chunk('data', music), chunk('id3 ', tag)))).toEqual({ title: 'Song' });
  });

  test('other lists say nothing about the song', async () => {
    expect(await read(wav(format, chunk('LIST', latin('adtl'), chunk('INAM', latin('No')))))).toEqual(nothing);
  });
});

describe('files that cannot be trusted', () => {
  test('no tags, no bytes, no sense', async () => {
    for (const parts of [[], [bytes(0)], [music], [latin('ID3')], [latin('fLaC')], [latin('OggS')], [latin('RIFF\0\0\0\0WAVE')], [box('ftyp')], [latin('TAG')]]) {
      expect(await read(...parts)).toEqual(nothing);
    }
  });

  test('sizes that go past the end, and sizes of nothing', async () => {
    const huge = big(0xffffffff);
    const title = frame(3, 'TIT2', text.latin('Song'));
    const vorbis = (size: Uint8Array) => bytes(little(0), little(0xffffffff), size, utf8('TITLE=Song'));
    const cases: [Uint8Array[], object][] = [
      [[id3(3, title, { size: 2 ** 28 - 1 })], { title: 'Song' }],
      [[id3(3, title, { size: 2 ** 28 - 1, flags: 0x80 })], { title: 'Song' }],
      [[id3(3, frame(3, 'TIT2', text.latin('Song'), { size: 0xffffffff })), music], nothing],
      [[id3(3, bytes(huge, title), { flags: 0x40 })], nothing],
      [[id3(4, bytes(big(0), title), { flags: 0x40 })], nothing],
      [[latin('fLaC'), bytes(4, 0xff, 0xff, 0xff), comments('TITLE=Song')], { title: 'Song' }],
      [[latin('fLaC'), flacBlock(4, vorbis(huge), true)], nothing],
      [[latin('fLaC'), flacBlock(4, vorbis(little(0)), true)], nothing],
      [[latin('fLaC'), flacBlock(4, huge, true)], nothing],
      [[box('ftyp'), huge, latin('moov')], nothing],
      [[box('ftyp'), big(1), latin('mdat'), huge, huge], nothing],
      [[box('ftyp'), big(1), latin('mdat'), big(0, 8), music], nothing],
      [[box('ftyp'), big(3), latin('mdat'), music], nothing],
      [[latin('RIFF'), huge, latin('WAVE'), latin('LIST'), huge, latin('INFO'), latin('INAM'), little(4), latin('Song')], { title: 'Song' }],
      [[latin('RIFF'), huge, latin('WAVE'), latin('LIST'), huge, latin('INFO'), latin('INAM'), huge, latin('Song')], { title: 'Song' }],
    ];
    for (const [i, [parts, said]] of cases.entries()) expect(await read(...parts), `case ${i}`).toEqual(said);
  });

  /** The same few bytes, over and over. */
  const again = (few: Uint8Array) => new Uint8Array(8 * MB).map((_, i) => few[i % few.length]);
  test.each<[string, () => Uint8Array]>([
    ['ID3 frames', () => id3(3, again(frame(3, 'TIT2', bytes())))],
    ['unsynchronised bytes', () => id3(3, again(bytes(0xff)), { flags: 0x80 })],
    ['FLAC blocks', () => bytes(latin('fLaC'), again(flacBlock(1, bytes())))],
    ['comments', () => bytes(latin('fLaC'), bytes(4, 0xff, 0xff, 0xff), little(0), little(0xffffffff), again(little(0)))],
    ['MP4 boxes', () => bytes(box('ftyp'), again(box('free')))],
    ['WAV chunks', () => bytes(latin('RIFF\0\0\0\0WAVE'), again(chunk('fact')))],
    ['Ogg pages', () => again(ogg(1, [bytes(0)]))],
    ['pages of one Ogg packet', () => bytes(ogg(1, [latin('OpusHead')]), again(bytes('OggS', 0, 0, new Uint8Array(8), little(1), new Uint8Array(8), 1, 255, new Uint8Array(255))))],
  ])('endless %s are given up on soon', async (_, hostile) => {
    const song = file('x', hostile());
    const began = performance.now();
    expect(await reading(() => readTags(song))).toBeLessThan(5 * MB);
    expect(performance.now() - began).toBeLessThan(1000);
  });

  test('a file that is gone by the time it is read', async () => {
    const gone = { size: 5000, slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('Gone', 'NotReadableError')) }) };
    expect(await readTags(gone as unknown as Blob)).toEqual(nothing);
  });

  test('text of any length and kind comes out as one short line', async () => {
    const { title } = await read(id3(4, frame(4, 'TIT2', text.utf8(` a\r\n\tb\x1b[31m ${'🎵'.repeat(900)}`))), music);
    expect(title).toMatch(/^a b \[31m 🎵+$/u);
    expect([...title!].length).toBeLessThanOrEqual(200);
  });

  test('damage anywhere never throws', async () => {
    const good = [
      id3(3, unsynchronised(bytes(frame(3, 'TIT2', text.utf16('Song')), frame(3, 'TPE1', text.latin('Band')))), { flags: 0x80 }),
      id3(4, bytes(frame(4, 'APIC', new Uint8Array(200)), frame(4, 'TIT2', text.utf8('Song')), frame(4, 'TPE1', text.utf8('Band')))),
      bytes(latin('fLaC'), flacBlock(0, new Uint8Array(34)), flacBlock(4, comments('TITLE=Song', 'ARTIST=Band'), true)),
      ogg(7, [bytes('OpusHead', new Uint8Array(11)), bytes(latin('OpusTags'), comments('TITLE=Song', 'ARTIST=Band'))]),
      bytes(box('ftyp'), box('moov', box('udta', box('meta', big(0), box('ilst', box('\xa9nam', box('data', big(1), big(0), utf8('Song')))))))),
      bytes(latin('RIFF\0\0\0\0WAVE'), chunk('LIST', latin('INFO'), chunk('INAM', latin('Song')))),
    ];
    let seed = 1;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let round = 0; round < 1500; round++) {
      const bad = good[round % good.length].slice();
      for (let i = random(4); i >= 0; i--) bad[random(bad.length)] = [0, 1, 0x7f, 0x80, 0xff, random(256)][random(6)];
      const tags = await read(random(3) ? bad : bad.subarray(0, random(bad.length)));
      for (const value of Object.values(tags)) expect(value).toMatch(/^\S/);
    }
  });
});

test('text genre tags work in the same file formats as song titles', async () => {
  expect(await read(id3(2, frame(2, 'TCO', text.latin('Rap'))), music)).toEqual({ genre: 'Rap' });
  expect(await read(id3(4, frame(4, 'TCON', text.utf8('K-Pop'))), music)).toEqual({ genre: 'K-Pop' });
  expect(await read(latin('fLaC'), flacBlock(4, comments('genre=Country'), true))).toEqual({ genre: 'Country' });
  const opus = [bytes('OpusHead', new Uint8Array(11)), bytes('OpusTags', comments('GENRE=Techno')), music];
  expect(await read(ogg(7, opus))).toEqual({ genre: 'Techno' });
  const list = box('ilst', box('\xa9gen', box('data', big(1), big(0), utf8('Jazz'))));
  const start = box('ftyp', latin('M4A '), big(0));
  expect(await read(start, box('moov', box('udta', box('meta', big(0), list))))).toEqual({ genre: 'Jazz' });
  const info = chunk('LIST', latin('INFO'), chunk('IGNR', latin('Metal\0')));
  expect(await read(latin('RIFF'), little(4 + info.length), latin('WAVE'), info)).toEqual({ genre: 'Metal' });
});
