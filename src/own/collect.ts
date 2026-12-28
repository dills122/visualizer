/** More than a week of music. */
export const MOST_SONGS = 5000;
/** Somebody may drop their whole disk, so the search ends here. */
const MOST_LOOKED_AT = 20_000;

/** Endings of music files. No browser plays all of these, but it is better to say so than to act as if they were not there. */
export const ENDINGS = [
  'mp3', 'mp2', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wave', 'weba', 'mka',
  'aif', 'aiff', 'aifc', 'caf', 'wma', 'ape', 'wv',
];
const MUSIC = new RegExp(`.\\.(${ENDINGS.join('|')})$`, 'i');
/** Lists of songs, and notes without sound, which also call themselves audio. */
const NOT_SOUND = /mpegurl|scpls|midi|pls/i;

export interface Found {
  files: File[];
  /** There was more than anybody can use, and some was left out. */
  more: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true });
/** "2" before "10". */
const inOrder = (a: string, b: string) => collator.compare(a, b) || Number(a > b) - Number(a < b);
const hidden = (name: string) => name.startsWith('.');
const isMusic = ({ name, type }: File) =>
  !hidden(name) && (MUSIC.test(name) || (/^audio\//i.test(type) && !NOT_SOUND.test(type)));

/** The songs among files that were picked, or in a folder that was. */
export function fromList(list: Iterable<File>): Found {
  const path = (file: File) => (file.webkitRelativePath || file.name).split('/');
  const songs = [...list].filter((file) => isMusic(file) && !path(file).some(hidden)).sort((a, b) => byPath(path(a), path(b)));
  return { files: songs.slice(0, MOST_SONGS), more: songs.length > MOST_SONGS };
}

/** The songs among files and folders that were dropped. Must be called during the event itself. */
export async function fromDrop(data: DataTransfer): Promise<Found> {
  // The browser takes the items back as soon as the event is over, so this comes before the first wait.
  const files: File[] = [];
  const folders: FileSystemEntry[] = [];
  for (const item of data.items) {
    const entry = item.kind === 'file' ? item.webkitGetAsEntry?.() : null;
    const file = item.kind === 'file' && !entry?.isDirectory ? item.getAsFile() : null;
    if (file) files.push(file);
    else if (entry?.isDirectory) folders.push(entry);
  }
  const found = fromList(files);
  await walk(folders, found, { looked: 0 });
  return found;
}

/** A folder's own songs come before those in the folders inside it. */
function byPath(a: string[], b: string[]): number {
  for (let i = 0; ; i++) {
    const [endA, endB] = [i === a.length - 1, i === b.length - 1];
    if (endA !== endB) return endA ? -1 : 1;
    const order = inOrder(a[i], b[i]);
    if (order || endA) return order;
  }
}

async function walk(entries: FileSystemEntry[], found: Found, search: { looked: number }): Promise<void> {
  const seen = entries.filter((e) => !hidden(e.name)).sort((a, b) => inOrder(a.name, b.name));
  const files = await Promise.all(seen.filter((e) => e.isFile && MUSIC.test(e.name)).map((e) => open(e as FileSystemFileEntry)));
  found.files.push(...files.filter((file) => file !== null));
  for (const folder of seen.filter((e) => e.isDirectory)) {
    if (found.files.length > MOST_SONGS || search.looked >= MOST_LOOKED_AT) found.more = true;
    if (found.more) break;
    await walk(await list(folder as FileSystemDirectoryEntry, search), found, search);
  }
  if (found.files.length > MOST_SONGS) found.more = true;
  found.files.length = Math.min(found.files.length, MOST_SONGS);
}

const open = (entry: FileSystemFileEntry) =>
  new Promise<File | null>((resolve) => { entry.file(resolve, () => resolve(null)); });

/** What is in a folder. The browser gives 100 names at a time, and an empty list at the end. */
async function list(folder: FileSystemDirectoryEntry, search: { looked: number }): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const all: FileSystemEntry[] = [];
  while (search.looked < MOST_LOOKED_AT) {
    const some = await new Promise<FileSystemEntry[]>((resolve) => { reader.readEntries(resolve, () => resolve([])); });
    if (!some.length) break;
    all.push(...some);
    search.looked += some.length;
  }
  return all;
}
