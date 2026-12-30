import { describe, expect, test, vi } from 'vitest';
import { OwnSongs } from '../src/own/songs';
import { beside, type Song } from '../src/songs';
import { bytes, comments, file, flacBlock } from './tagged';

const tagged = (name: string, ...lines: string[]) => file(name, bytes('fLaC', flacBlock(4, comments(...lines), true)));
/** Stands in for the browser's own list of addresses, and keeps count of those in use. */
function addresses() {
  const live = new Map<string, Blob>();
  let made = 0;
  return {
    live,
    createObjectURL: (blob: Blob) => { live.set(`blob:${++made}`, blob); return `blob:${made}`; },
    revokeObjectURL: (url: string) => { live.delete(url); },
  };
}
const three = () => ['01 One.mp3', '02 Two.mp3', '03 Three.mp3'].map((name) => file(name));

describe('a person\'s own songs', () => {
  test('are known by their file names at once, without opening one of thousands', () => {
    const files = Array.from({ length: 2000 }, (_, i) => file(`${String(i).padStart(4, '0')} - Band - Song ${i}.mp3`));
    const opened = vi.spyOn(Blob.prototype, 'slice');
    const urls = addresses();
    const songs = new OwnSongs(files, () => {}, urls);
    expect(songs.list.length).toBe(2000);
    expect(opened).not.toHaveBeenCalled();
    expect(urls.live.size).toBe(0);
    opened.mockRestore();
  });

  test('get their real names once they are looked into, and say so', async () => {
    const heard: number[] = [];
    const songs = new OwnSongs([file('a.mp3'), tagged('x.flac', 'TITLE=Song', 'ARTIST=Band')], (at) => heard.push(at), addresses());
    const before = songs.list[1];
    await songs.look(1);
    expect(songs.list[1]).toMatchObject({ title: 'Song', credit: ['Band'] });
    expect(songs.list[1], 'a new object, so that the page can see the difference').not.toBe(before);
    await songs.look(1);
    await songs.look(7);
    expect(heard).toEqual([1]);
  });

  test('are looked into when they are about to play', async () => {
    const songs = new OwnSongs([tagged('x.flac', 'TITLE=Song')], () => {}, addresses());
    songs.list[0].url();
    await vi.waitFor(() => expect(songs.list[0].title).toBe('Song'));
    expect(songs.list[0].credit).toEqual([]);
  });

  test('have an address one at a time, for as long as they are the last one asked for', () => {
    const urls = addresses();
    const files = three();
    const songs = new OwnSongs(files, () => {}, urls);
    const first = songs.list[0].url();
    expect(songs.list[0].url(), 'playing it again').toBe(first);
    const second = songs.list[1].url();
    expect([...urls.live]).toEqual([[second, files[1]]]);
    songs.release();
    expect(urls.live.size).toBe(0);
    expect(urls.live.has(songs.list[1].url())).toBe(true);
  });
});

describe('songs that the browser cannot play', () => {
  test('are named, and passed over from then on', () => {
    const songs = new OwnSongs(three(), () => {}, addresses());
    songs.list[1].url();
    expect(songs.failed(1)).toEqual({ notice: 'This browser cannot play “Two”.', goOn: true });
    expect(beside(songs.list, 0, 1)).toBe(2);
    expect(beside(songs.list, 2, -1)).toBe(0);
  });

  test('are counted when there are several in a row', () => {
    const songs = new OwnSongs([...three(), ...three(), file('last.mp3')], () => {}, addresses());
    const fail = (at: number) => { songs.list[at].url(); return songs.failed(at).notice; };
    fail(0);
    expect(fail(1)).toBe('This browser cannot play “One” and 1 other.');
    expect(fail(2)).toBe('This browser cannot play “One” and 2 others.');
    songs.list[3].url(); // this one plays
    expect(fail(4)).toBe('This browser cannot play “Two”.');
  });

  test('may be all of them, and then nothing is left to go on to', () => {
    const songs = new OwnSongs(three(), () => {}, addresses());
    const tried: number[] = [];
    let said = { notice: '', goOn: true };
    for (let at = 1; said.goOn; at = beside(songs.list, at, -1)!) {
      tried.push(at);
      songs.list[at].url();
      said = songs.failed(at);
    }
    expect(tried).toEqual([1, 0, 2]);
    expect(said.notice).toBe('This browser cannot play any of these songs.');
  });

  test('may be the only one', () => {
    const songs = new OwnSongs([file('One.wma')], () => {}, addresses());
    for (let i = 0; i < 2; i++) {
      songs.list[0].url();
      expect(songs.failed(0)).toEqual({ notice: 'This browser cannot play “One”.', goOn: false });
    }
  });

  test('are not all tried when there are hundreds', () => {
    const songs = new OwnSongs(Array.from({ length: 500 }, (_, i) => file(`${i}.wma`)), () => {}, addresses());
    let tried = 0;
    for (let goOn = true; goOn; tried++) {
      songs.list[tried].url();
      ({ goOn } = songs.failed(tried));
    }
    expect(tried).toBe(20);
    songs.list[tried].url(); // picked from the list
    expect(songs.failed(tried).goOn, 'but the person can go on').toBe(true);
  });
});

describe('the song beside another', () => {
  const songs = (n: number) => Array.from({ length: n }, () => ({ title: '', credit: [], url: () => '' }) as Song);
  test('goes round at both ends', () => {
    expect([beside(songs(3), 0, 1), beside(songs(3), 2, 1), beside(songs(3), 0, -1)]).toEqual([1, 0, 2]);
    expect(beside(songs(1), 0, 1)).toBe(0);
  });
});

test('a lazy genre tag reaches the song even if it was the first one played', async () => {
  const songs = new OwnSongs([tagged('song.flac', 'GENRE=Rap')], () => {});
  expect(songs.list[0].genre).toBeUndefined();
  await songs.look(0);
  expect(songs.list[0].genre).toBe('Rap');
});
