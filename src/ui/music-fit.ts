import { MUSIC_FIT, type Genre } from '../music/fit';

export const FIT_TIERS = ['Best match', 'Strong match', 'Also try'] as const;

/** Return new groups without changing the playback order. Within a tier, keep the familiar list order. */
export function byGenre<T extends { name: string }>(scenes: readonly T[], genre: Genre) {
  return FIT_TIERS.map((label, rank) => ({
    label,
    scenes: scenes.filter(({ name }) => MUSIC_FIT[name]?.genres[rank] === genre),
  })).filter((group) => group.scenes.length);
}
