/** What each form of Scope is called, and how it is looked at. */
export interface Form {
  name: string;
  /** A net, whose lines lie across the last seconds. The others are wound from forty lines, one for each pitch. */
  net?: boolean;
  /** Walked around, or else seen from the front, swaying by so much to either side. */
  sway?: number;
  /** How far it is looked down upon, in radians, if that does not come and go. */
  tilt?: number;
}

/** In the order in which the shader tells them apart. */
export const FORMS: readonly Form[] = [
  { name: 'globe' },
  { name: 'tunnel', sway: 0, tilt: 0 },
  { name: 'graph' },
  { name: 'bow' },
  { name: 'dish' },
  { name: 'knot' },
  { name: 'hills', net: true, sway: 0.2, tilt: 0.3 },
  { name: 'hole', net: true, sway: 0.35, tilt: 0.5 },
  { name: 'cloth', net: true, sway: 0.4, tilt: 0.25 },
  { name: 'lips', net: true, sway: 0.28, tilt: 0.06 },
  { name: 'funnel', net: true, sway: 0.5, tilt: 0.72 },
  { name: 'tube', net: true, sway: 0, tilt: 0 },
];

/** Nets come in runs, since they fold into each other best. */
const ORDER = ['globe', 'hills', 'hole', 'funnel', 'tunnel', 'graph', 'cloth', 'lips', 'bow', 'dish', 'tube', 'knot']
  .map((name) => FORMS.findIndex((f) => f.name === name));

/** Which form belongs to a phrase of the music. */
export const formAt = (phrase: number): number => ORDER[((phrase % ORDER.length) + ORDER.length) % ORDER.length];
