import { describe, expect, test } from 'vitest';
import { MOST_SONGS, fromDrop, fromList } from '../src/own/collect';

const names = (found: { files: File[] }) => found.files.map((f) => f.name);
const song = (name: string, type = '') => new File(['x'], name, { type });
const inFolder = (path: string) => Object.assign(song(path.split('/').at(-1)!), { webkitRelativePath: path });

/** A folder as the browser hands it over: 100 entries at a time, in no particular order. */
interface Tree { [name: string]: Tree | string }
function entry(name: string, what: Tree | string): any {
  if (typeof what === 'string') {
    return { name, isFile: true, isDirectory: false, file: (ok: any, no: any) => (what === 'locked' ? no(new Error()) : ok(song(name))) };
  }
  const inside = Object.entries(what).map(([n, w]) => entry(n, w));
  return {
    name, isFile: false, isDirectory: true,
    createReader: () => ({ readEntries: (ok: any) => setTimeout(() => ok(inside.splice(0, 100))) }),
  };
}

/** A drop, whose items are gone as soon as the event is over. */
function drop(tree: Tree): DataTransfer {
  let live = true;
  const items = Object.entries(tree).map(([name, what]) => ({
    get kind() { return live ? 'file' : ''; },
    webkitGetAsEntry: () => (live ? entry(name, what) : null),
    getAsFile: () => (live && typeof what === 'string' ? song(name) : null),
  }));
  queueMicrotask(() => { live = false; });
  return { items } as unknown as DataTransfer;
}

describe('dropped songs', () => {
  test('come in the order a person would put them', async () => {
    expect(names(await fromDrop(drop({ '10 Ten.mp3': '', '2 Two.mp3': '', '1 One.flac': '' })))).toEqual(['1 One.flac', '2 Two.mp3', '10 Ten.mp3']);
  });

  test('come folder by folder, those outside the inner folders first', async () => {
    const found = await fromDrop(drop({
      'Album 10': { 'c.mp3': '' },
      'Album 2': { 'Disc 2': { 'a.mp3': '' }, 'Disc 1': { 'b.mp3': '' }, 'z.mp3': '' },
      'loose.mp3': '',
    }));
    expect(names(found)).toEqual(['loose.mp3', 'z.mp3', 'b.mp3', 'a.mp3', 'c.mp3']);
  });

  test('are all found in a folder of hundreds', async () => {
    const many = Object.fromEntries(Array.from({ length: 350 }, (_, i) => [`${i + 1}.mp3`, '']));
    expect(names(await fromDrop(drop({ many })))).toEqual(Object.keys(many));
  });

  test('leave behind what is hidden, what is not music, and what cannot be opened', async () => {
    const found = await fromDrop(drop({
      album: { '._a.mp3': '', 'a.mp3': '', 'cover.jpg': '', 'list.m3u': '', 'locked.mp3': 'locked', '.trash': { 'b.mp3': '' } },
      'notes.txt': '', '.c.mp3': '',
    }));
    expect(names(found)).toEqual(['a.mp3']);
    expect(found.more).toBe(false);
  });

  test('may be none', async () => {
    expect(await fromDrop(drop({ photos: { 'a.jpg': '' } }))).toEqual({ files: [], more: false });
    const link = { items: [{ kind: 'string', getAsFile: () => null }] } as unknown as DataTransfer;
    expect((await fromDrop(link)).files).toEqual([]);
  });

  test('are taken without folders where the browser does not know them', async () => {
    const items = [{ kind: 'file', getAsFile: () => song('b.mp3') }, { kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => song('a.mp3') }];
    expect(names(await fromDrop({ items } as unknown as DataTransfer))).toEqual(['a.mp3', 'b.mp3']);
  });

  test('are cut off at a number nobody listens through', async () => {
    const many = Object.fromEntries(Array.from({ length: MOST_SONGS + 1 }, (_, i) => [`${i}.mp3`, '']));
    const found = await fromDrop(drop({ a: { '1.mp3': '' }, b: many }));
    expect(found.files.length).toBe(MOST_SONGS);
    expect(found.more).toBe(true);
  });

  test('a folder that contains itself comes to an end', async () => {
    const loop: any = { name: 'loop', isFile: false, isDirectory: true };
    loop.createReader = () => { let given = false; return { readEntries: (ok: any) => { ok(given ? [] : [loop, loop]); given = true; } }; };
    const items = [{ kind: 'file', webkitGetAsEntry: () => loop, getAsFile: () => null }];
    expect(await fromDrop({ items } as unknown as DataTransfer)).toEqual({ files: [], more: true });
  });

  test('a folder that breaks off gives what it had', async () => {
    const folder = entry('album', {});
    let batch = 0;
    folder.createReader = () => ({ readEntries: (ok: any, no: any) => (batch++ ? no(new Error()) : ok([entry('a.mp3', '')])) });
    const items = [{ kind: 'file', webkitGetAsEntry: () => folder, getAsFile: () => null }];
    expect(names(await fromDrop({ items } as unknown as DataTransfer))).toEqual(['a.mp3']);
  });
});

describe('picked songs', () => {
  test('are sorted and sifted like dropped ones', () => {
    const picked = [song('10.mp3'), song('2.mp3'), song('cover.png', 'image/png'), song('._2.mp3')];
    expect(names(fromList(picked))).toEqual(['2.mp3', '10.mp3']);
    const folder = ['m/b/1.mp3', 'm/a/2.mp3', 'm/.x/3.mp3', 'm/4.mp3', 'm/a/deep/5.mp3', 'm/a/10.mp3'].map(inFolder);
    expect(names(fromList(folder))).toEqual(['4.mp3', '2.mp3', '10.mp3', '5.mp3', '1.mp3']);
  });

  test('are known by either their name or their type', () => {
    const yes = [song('a.OPUS'), song('b.m4a', 'audio/mp4'), song('c', 'audio/mpeg'), song('d.xyz', 'audio/x-new'), song('e.ogg', 'application/ogg')];
    const no = [song('a.txt'), song('b.m3u8', 'audio/mpegurl'), song('c.pls', 'audio/x-scpls'), song('d.mid', 'audio/midi'), song('e.mp4', 'video/mp4'), song('mp3')];
    expect(names(fromList([...yes, ...no]))).toEqual(yes.map((f) => f.name));
  });

  test('are cut off as well', () => {
    const found = fromList(Array.from({ length: MOST_SONGS + 5 }, (_, i) => song(`${i}.mp3`)));
    expect([found.files.length, found.more]).toEqual([MOST_SONGS, true]);
  });
});
