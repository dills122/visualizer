import { id3v1, id3v2 } from './id3';
import { mp4 } from './mp4';
import { fromName } from './name';
import { label, Pieces } from './pieces';
import type { Tags } from './text';
import { flac, ogg } from './vorbis';
import { wav } from './wav';

/**
 * Reads the title and artist that a music file gives, as far as it does. Reads only the parts it needs, and goes by
 * what is in the file, not by its name. Never fails: a file that makes no sense has no tags.
 */
export async function readTags(file: Blob): Promise<Tags> {
  const pieces = new Pieces(file);
  const { tags, end } = await id3v2(pieces);
  const head = await pieces.at(end, 12);
  const start = head ? label(head, 0, 12) : '';
  if (start.startsWith('fLaC')) return { ...tags, ...await flac(pieces, end) };
  if (start.startsWith('OggS')) return ogg(pieces);
  if (start.startsWith('ftyp', 4)) return mp4(pieces);
  if (/^(RIFF|RF64).{4}WAVE/s.test(start)) return wav(pieces);
  return { ...await id3v1(new Pieces(file)), ...tags };
}

/** What to call a song: what its tags say, and what its file name says where they say nothing. */
export async function describe(file: File): Promise<{ title: string; artist?: string }> {
  return { ...fromName(file.name), ...await readTags(file) };
}
