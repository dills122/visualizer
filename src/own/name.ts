import { tidy } from './text';

/**
 * A track number in front of a title: "03 Title", "3. Title", "3 - Title", or "1-03 Title" for the first disc. A bare
 * number is not one unless it starts with a zero, or "99 Problems" would lose its 99.
 */
const TRACK_NUMBER = /^(?:\d-\d\d(?=\s)|0\d{1,2}(?=[\s-])|\d{1,3}(?=\s*[.)]\s*[^\s\d]|\s+[-–—]\s))[\s.)–—-]*/;

/** Title and artist as people write them in file names, such as "03 - Artist - Title.mp3". */
export function fromName(fileName: string): { title: string; artist?: string } {
  const bare = tidy(fileName.replace(/\.[a-z\d]{2,4}$/i, ''));
  const name = /\s/.test(bare) ? bare : tidy(bare.replaceAll('_', ' '));
  const parts = name.replace(TRACK_NUMBER, '').split(/\s+[-–—]\s+/).filter(Boolean);
  if (parts.length < 2) return { title: parts[0] || name || 'Untitled' };

  // A number further on means that the album came first: "Artist - Album - 03 - Title".
  const rest = parts.map((_, i) => parts.slice(i).join(' - '));
  const numbered = rest.findIndex((text, i) => i > 0 && TRACK_NUMBER.test(text));
  return { title: rest[Math.max(1, numbered)].replace(TRACK_NUMBER, ''), artist: parts[0] };
}
