import { AdditiveBlending, BoxGeometry, BufferGeometry, DoubleSide, HalfFloatType, InstancedBufferGeometry, InstancedInterleavedBuffer, Mesh, MeshBasicNodeMaterial, NodeMaterial, PerspectiveCamera, QuadMesh, RenderTarget, Scene as Graph, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, attribute, dot, exp, float, floor, fract, hash, instanceIndex, length, max, mix, normalLocal, normalize, positionGeometry, pow, screenUV, select, sin, smoothstep, square, texture, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { tameRed, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Tubes, packed, type End } from '../render/tubes';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { heightOf } from './singer';
import type { Scene, SceneFactory } from './scene';
import { AHEAD, BEHIND, Track, faces, inStep, pace, type Place } from './track';
import { Tune, singerColour } from './tune';

const COUNTRIES = 4;
/** Half the distance between the rails, and how far the backbone of the track hangs below them. */
const GAUGE = 0.62;
const DEEP = 0.62;
/** How high the eye is over the rails. */
const EYE = 1.35;
/** How fast sound runs down the track, in units a second. */
const RACE = 62;
/** What a bar is: a rail, dark steel, a gate, one of the great rings that stand in the water, a note on its way, or a beat marker. */
const [RAIL, STEEL, GATE, RING, NOTE, SIGNAL] = [0, 1, 2, 3, 4, 5];
/** Rows of the curtains of sound. */
const FOLDS = 7;
/** Seconds that a note is seen flying. */
const FLIES = 1.5;
/** Things standing in the water. */
const MOST = 170;

type Three = [number, number, number];
interface Face { at: Three; up: Three; side: Three; ahead: Three }
const add = (a: readonly number[], ...more: [readonly number[], number][]): Three =>
  more.reduce<Three>((sum, [v, k]) => sum.map((x, i) => x + v[i] * k) as Three, [a[0], a[1], a[2]]);
const chance = (n: number, salt: number): number => { const v = Math.sin(n * 91.17 + salt * 47.3) * 24634.63; return v - Math.floor(v); };

/** Signed seconds to the closest bar line. Negative as the rim passes us. */
export function secondsToGate(m: Pick<MusicState, 'locked' | 'bpm' | 'phraseBeat' | 'beatPhase'>): number | null {
  if (!m.locked || m.bpm <= 0) return null;
  const beat = m.phraseBeat % 4 + m.beatPhase;
  return ((beat >= 2 ? 4 : 0) - beat) * 60 / m.bpm;
}

/** A single kick detector for the sleepers, the near rim and the gates laid at the horizon. */
export class RailGates {
  kickAge = 9;
  kickStrength = 0;
  freeGateAge = 9;
  private lastKick = 0;
  private beats = -1;
  private sinceGate = 0;

  /** True to lay a gate now. Always consume a hit, even if the track is too crowded for it. */
  step(m: Pick<MusicState, 'dt' | 'kick' | 'locked' | 'bpm' | 'beatCount'>, distance: number, daring: boolean): boolean {
    this.kickAge = Math.min(9, this.kickAge + m.dt);
    this.freeGateAge = Math.min(9, this.freeGateAge + m.dt);
    const hit = m.kick > this.lastKick + 0.25 && this.kickAge > 0.24;
    this.lastKick = m.kick;
    if (hit) {
      this.kickAge = 0;
      this.kickStrength = m.kick;
      if (!m.locked && this.freeGateAge > 1.4) this.freeGateAge = 0;
    }
    // Half-time at fast tempos. Keep only the strongest free-time gates under reduced motion.
    const beat = Math.floor(m.beatCount / (m.bpm > 140 ? 2 : 1));
    const due = m.locked ? beat !== this.beats : hit && (daring || m.kick > 0.9);
    this.beats = beat;
    this.sinceGate = Math.min(6, this.sinceGate + distance);
    if (!due || this.sinceGate < 6) return false;
    this.sinceGate = 0;
    return true;
  }
}

/**
 * A roller coaster over black water, after the coasters and trains that people drew with Winamp's AVS, and the games
 * that make a road of a song. The track is laid at the horizon from the tune: it climbs, holds and leaps with whoever
 * sings, and seconds later you ride over it. In the moment itself, the voice stands up on both rails as a harp of
 * light that is as high as the note, races ahead, and turns into track where it arrives.
 */
export const createRails: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const fine = quality === 'high';
  const track = new Track();
  const tune = new Tune();
  const snares = new Snares();
  const graph = new Graph();
  const camera = new PerspectiveCamera(74, 1, 0.1, 400);
  const target = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: true, samples: 4 });
  const eye = uniform(new Vector3());
  /** Half the height of a pixel, one unit away. */
  const pixel = uniform(0.002);
  const singer = singerColour(u);
  /** The shore dims when the music is quiet, and comes back with it. */
  const awake = uniform(0.5);

  const fog = (away: Node): Node => exp(away.mul(-0.017));
  /** Every second copy hangs upside down in the water, which is what the water shows. */
  const mirrored = (p: Node, under: Node): Node => {
    const swell = sin(p.x.mul(1.7).add(p.z.mul(0.9)).add(u.clock.angle(1.3))).add(sin(p.z.mul(2.9).sub(p.x.mul(0.6)).sub(u.clock.angle(1.9))));
    const wide = u.heardSoftly(0.06, 0).mul(0.12).add(0.05);
    return vec3(p.x.add(swell.mul(under).mul(wide)), p.y.mul(under.mul(-2).add(1)), p.z);
  };
  const dimmed = (under: Node, high: Node): Node => mix(1, exp(high.max(0).mul(-0.03)).mul(0.62), under);
  /** The colour of a note: deep ones warm, high ones toward the far side of the singer's own colour. */
  const noteColour = (height: Node): Node => turnHue(singer, height.mul(-0.55));

  // ---- the track, its gates and rings ----
  const tubes = new Tubes(1500, fine ? 6 : 4);
  const steel = new MeshBasicNodeMaterial();
  steel.side = DoubleSide;
  {
    const under = float(instanceIndex).min(1);
    const middle = positionGeometry;
    const spoke = attribute('spoke', 'vec3');
    const about = attribute('about', 'vec4');
    const away = length(middle.sub(eye));
    const thick = length(spoke).max(1e-5);
    // Never thinner than a pixel. It gets fainter instead.
    const wider = max(away.mul(pixel).mul(1.4).div(thick), 1);
    steel.positionNode = mirrored(middle.add(spoke.mul(wider)), under);
    const faint = varying(float(1).div(wider));
    const normal = varying(spoke.div(thick));
    const at = varying(middle);
    const [ahead, kind, lead, height] = [varying(about.x), varying(about.y), varying(about.z), varying(about.w)];
    const below = varying(under);
    steel.colorNode = Fn(() => {
      const look = normalize(eye.sub(at)).toVar();
      const facing = abs(dot(normalize(normal), look)).toVar();
      const sound = ahead.max(0).div(RACE).toVar();
      const thump = u.heardSoftly(0.05, sound).toVar();
      const now = u.sung(sound).x.toVar();
      const base = turnHue(u.palette(0.6), sin(ahead.mul(0.012).add(u.flow.angle(0.2))).mul(0.5)).toVar();
      // A rail remembers what was sung when it was laid, and glows once more with what is sung now.
      const rail = mix(base, noteColour(height), lead.min(1).mul(0.85)).mul(thump.mul(0.75).add(0.35)).toVar();
      rail.assign(mix(rail, singer.mul(1.25), now.mul(1.3).min(0.92)));
      rail.mulAssign(pow(facing, 1.6).mul(1.1).add(0.12));
      const dark = u.palette(0.2).mul(pow(facing, 3).mul(0.16).add(0.03)).add(base.mul(pow(facing.oneMinus(), 2)).mul(thump.mul(0.2).add(0.1)));
      const gate = turnHue(u.palette(0.74), height.mul(1.2)).mul(square(thump).mul(1.1).add(0.24)).mul(pow(facing, 1.4).mul(1.2).add(0.1));
      const ring = turnHue(u.palette(0.5), lead.sub(0.5)).mul(u.heardSoftly(lead.mul(0.7).add(0.1), sound).mul(0.9).add(0.12)).mul(pow(facing, 1.4).mul(1.1).add(0.1));
      // Warm, angular downbeats travel towards us. Cool, round notes travel away.
      const marker = mix(u.palette(0.74), u.palette(0.96), height).mul(lead).mul(facing.mul(1.1).add(0.38));
      const note = mix(noteColour(height), vec3(u.singer), 0.7).mul(lead).mul(1.85);
      const c = select(kind.lessThan(0.5), rail, select(kind.lessThan(1.5), dark, select(kind.lessThan(2.5), gate,
        select(kind.lessThan(3.5), ring, select(kind.lessThan(4.5), note, marker)))));
      // What flies right past the eye would cover the whole view. Gates step back sooner while somebody sings: with
      // the hoops of the notes, too much would come and go. And those light up only as they race ahead and grow small.
      const reach = select(kind.lessThan(2.5), tune.at(float(0)).x.mul(16).add(7), select(kind.greaterThan(3.5), 18, 6));
      const close = select(kind.greaterThan(4.5), smoothstep(1.8, 3.8, ahead),
        select(kind.greaterThan(1.5), smoothstep(1.5, reach, length(at.sub(eye))), 1));
      return tameRed(c).mul(close).mul(fog(ahead.abs())).mul(faint).mul(dimmed(below, at.y));
    })();
  }
  const bars = new Mesh(tubes.geometry, steel);
  (bars as unknown as { count: number }).count = 2;
  bars.frustumCulled = false;
  graph.add(bars);

  // ---- what stands in the water: towers with lit windows, peaks, or lanterns that float ----
  const block = new BoxGeometry(1, 1, 1, 1, 2, 1);
  const stood = new InstancedBufferGeometry();
  stood.setAttribute('position', block.getAttribute('position'));
  stood.setAttribute('normal', block.getAttribute('normal'));
  stood.setIndex(block.getIndex());
  const spots = packed(stood, MOST * 2, { spot: 4, shape: 4 }, InstancedInterleavedBuffer);
  const stone = new MeshBasicNodeMaterial();
  stone.side = DoubleSide;
  {
    const spot = attribute('spot', 'vec4'); // where, and how far down the track
    const shape = attribute('shape', 'vec4'); // how wide, how high, which kind, and a number of its own
    const under = float(instanceIndex).mod(2);
    const up = positionGeometry.y.add(0.5);
    const kind = shape.z;
    const own = shape.w;
    const taper = select(kind.lessThan(0.5), 1, select(kind.lessThan(1.5), up.oneMinus().max(0.02), abs(up.sub(0.5)).mul(-1.7).add(1)));
    const local = vec2(positionGeometry.x, positionGeometry.z).mul(shape.x).mul(taper);
    const spun = own.mul(6.28).add(select(kind.greaterThan(1.5), u.clock.angle(0.4), 0));
    const [c, s] = [sin(spun.add(Math.PI / 2)), sin(spun)];
    const afloat = select(kind.greaterThan(1.5), sin(u.clock.angle(0.7).add(own.mul(40))).mul(0.6), 0);
    const p = vec3(spot.x.add(local.x.mul(c)).sub(local.y.mul(s)), spot.y.add(up.mul(shape.y)).add(afloat), spot.z.add(local.x.mul(s)).add(local.y.mul(c)));
    stone.positionNode = mirrored(p, under);
    const at = varying(p);
    const roof = varying(smoothstep(0.5, 0.9, abs(normalLocal.y)));
    const [below, far, sort, mine] = [varying(under), varying(spot.w), varying(kind), varying(own)];
    const [lift, tall, wide, beside] = [varying(up), varying(shape.y), varying(shape.x.max(0.01)), varying(vec2(positionGeometry.x, positionGeometry.z))];
    stone.colorNode = Fn(() => {
      const away = length(at.sub(eye)).toVar();
      const heard = u.heardSoftly(mine.mul(0.8).add(0.05), far.abs().div(RACE)).toVar();
      const hue = turnHue(u.palette(mine.mul(0.4).add(0.42)), mine.sub(0.5).mul(1.6)).toVar();
      // Windows, lit from the ground up by how loud the pitch of the tower is.
      const across = select(abs(beside.x).greaterThan(0.499), beside.y, beside.x).add(0.5).mul(5);
      const floors = lift.mul(tall).mul(1.3);
      const cell = floor(across).add(floor(floors).mul(17)).add(floor(mine.mul(997)));
      const pane = smoothstep(0.12, 0.25, fract(across)).mul(smoothstep(0.88, 0.75, fract(across))).mul(smoothstep(0.2, 0.35, fract(floors))).mul(smoothstep(0.9, 0.75, fract(floors)));
      const clear = smoothstep(75, 25, away);
      const lit = hash(cell).mul(0.75).add(0.25).mul(smoothstep(0.1, -0.1, lift.sub(heard.mul(1.1).add(0.12)))).mul(mix(0.32, pane, clear));
      // The voice turns on the lights on its own floor, all along the shore.
      const sung = tune.at(far.abs().div(RACE)).toVar();
      const storey = exp(square(at.y.sub(sung.y.mul(8).add(10)).div(3.2)).negate()).mul(sung.x).toVar();
      const line = max(away.mul(pixel).mul(2.5).div(wide), 0.018).toVar();
      const [toX, toZ] = [float(0.5).sub(abs(beside.x)), float(0.5).sub(abs(beside.y))];
      const toEdge = mix(max(toX, toZ).min(lift.oneMinus().mul(tall).div(wide)), toX.min(toZ), roof);
      const edge = smoothstep(line, 0, toEdge).mul(float(0.018).div(line)).toVar();
      const inside = roof.oneMinus();
      const tower = hue.mul(awake).mul(lit.mul(inside).mul(0.85).add(0.006).add(edge.mul(heard.mul(0.7).add(0.2)))).toVar();
      tower.assign(mix(tower, singer.mul(mix(0.32, pane, clear)).mul(inside).mul(0.9), storey.mul(1.3).min(1)));
      // Peaks and lanterns glow along their edges.
      const corner = abs(beside.x).min(abs(beside.y)).mul(2);
      const rim = smoothstep(0.75, 1, corner).max(smoothstep(0.06, 0.02, abs(lift.sub(0.5))).mul(select(sort.greaterThan(1.5), 1, 0)));
      // Peaks have contours, as on a map, which fill from the foot like the windows do.
      const level = abs(fract(lift.mul(tall).mul(0.62)).sub(0.5)).toVar();
      const contour = smoothstep(0.13, 0.05, level).mul(clear).add(clear.oneMinus().mul(0.18)).mul(smoothstep(0.15, -0.15, lift.sub(heard.mul(1.2).add(0.15))));
      const peak = hue.mul(awake).mul(rim.mul(0.5).add(contour.mul(0.24)).add(0.02)).mul(heard.mul(0.8).add(0.35));
      const lantern = hue.mul(awake).mul(rim.mul(0.6).add(0.24)).mul(heard.mul(1.3).add(0.3));
      const colour = select(sort.lessThan(0.5), tower, select(sort.lessThan(1.5), peak, lantern));
      return tameRed(mix(colour, singer.mul(rim.mul(0.8).add(select(sort.lessThan(1.5), contour.mul(0.5), 0.5).mul(0.7)).add(0.03)), select(sort.lessThan(0.5), 0, storey.min(1).mul(0.85)))).mul(fog(away)).mul(dimmed(below, at.y));
    })();
  }
  const things = new Mesh(stood, stone);
  things.frustumCulled = false;
  graph.add(things);

  // ---- the voice: a harp on each rail, as high as the tune ----
  const pegs = AHEAD * 2 * FOLDS;
  const harp = new BufferGeometry();
  // `about`: how far ahead, how high up the harp, and the number of its string.
  const harps = packed(harp, pegs, { position: 3, spoke: 3, outward: 3, about: 3 });
  {
    const index: number[] = [];
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < AHEAD - 1; i++) {
        for (let v = 0; v < FOLDS - 1; v++) {
          const a = (side * AHEAD + i) * FOLDS + v;
          index.push(a, a + 1, a + FOLDS, a + 1, a + FOLDS + 1, a + FOLDS);
        }
      }
    }
    harp.setIndex(index);
  }
  const strings = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  {
    const under = float(instanceIndex).min(1);
    const about = attribute('about', 'vec3');
    const sound = about.x.max(0).div(RACE);
    const sung = tune.at(sound);
    const tall = sung.y.mul(2.1).add(2.9).mul(smoothstep(0.02, 0.4, sung.x)).add(u.sung(sound).x.mul(0.5));
    const lean = square(about.y).mul(tall).mul(0.32);
    const p = positionGeometry.add(attribute('spoke', 'vec3').mul(about.y.mul(tall))).add(attribute('outward', 'vec3').mul(lean));
    strings.positionNode = mirrored(p, under);
    const crest = varying(sung.w);
    const [below, lift, string, ahead, loud, high, crisp] = [varying(under), varying(about.y), varying(about.z), varying(about.x), varying(sung.x), varying(sung.y), varying(tall)];
    const at = varying(p);
    strings.colorNode = Fn(() => {
      const away = length(at.sub(eye)).toVar();
      const syllable = u.sung(ahead.max(0).div(RACE)).x.toVar();
      const from = lift.oneMinus().mul(crisp).max(0).toVar();
      const thin = max(away.mul(pixel).mul(1.6), 0.045).toVar();
      const edge = exp(square(from.div(thin)).negate()).mul(float(0.045).div(thin)).mul(1.7).add(exp(from.mul(-3.2)).mul(0.24));
      const wire = exp(square(abs(fract(string).sub(0.5)).sub(0.5).div(0.09)).negate()).mul(smoothstep(38, 8, away)).mul(0.3).mul(lift.mul(0.7).add(0.3));
      const veil = lift.mul(0.05).add(0.05).add(tune.justNow.mul(exp(ahead.mul(-0.06))).mul(0.16));
      const colour = mix(noteColour(high), vec3(u.singer), crest);
      const ripple = exp(from.mul(-3.5)).mul(crest).mul(2.1).mul(u.motion);
      const near = smoothstep(1.5, 6, ahead);
      return vec4(colour.mul(edge.mul(syllable.mul(0.9).add(0.35)).add(wire.mul(syllable.mul(0.8).add(0.2))).add(veil).add(ripple)).mul(loud).mul(near).mul(exp(ahead.mul(-0.012))).mul(dimmed(below, at.y)), 1);
    })();
  }
  const voice = new Mesh(harp, strings);
  (voice as unknown as { count: number }).count = 2;
  voice.frustumCulled = false;
  graph.add(voice);

  // ---- the night ----
  const [right, up, back] = [uniform(new Vector3(1, 0, 0)), uniform(new Vector3(0, 1, 0)), uniform(new Vector3(0, 0, 1))];
  const lens = uniform(0.75);
  graph.backgroundNode = Fn(() => {
    const p = screenUV.sub(0.5).mul(vec2(u.aspect, -1)).mul(2).mul(lens);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).sub(back)).toVar();
    const wet = smoothstep(0.004, -0.004, ray.y).toVar();
    const high = abs(ray.y).toVar();
    const round = atan(ray.x, ray.z.negate()).toVar();
    const front = square(max(dot(normalize(vec2(ray.x, ray.z)), vec2(0, -1)).mul(0.5).add(0.5), 0));
    const bass = u.heardSoftly(0.06, 0.1);
    const glow = tameRed(u.palette(0.3)).mul(exp(high.mul(-9))).mul(bass.mul(0.35).add(0.3)).mul(front.mul(0.8).add(0.25))
      .add(tameRed(tameRed(u.palette(0.52))).mul(exp(high.mul(-38))).mul(bass.mul(0.3).add(0.16)).mul(front.add(0.15)));
    // The sky takes on the note, as high as it stands.
    const sung = tune.at(float(0)).toVar();
    const note = noteColour(sung.y).mul(exp(square(high.sub(sung.y.mul(0.16).add(0.2)).div(0.09)).negate())).mul(sung.x).mul(square(front)).mul(tune.justNow.mul(0.26).add(0.11));
    const grid = vec2(round.mul(46), ray.y.mul(60));
    const own = hash(floor(grid.x).add(floor(grid.y).mul(311)).add(40000));
    const place = fract(grid).sub(vec2(fract(own.mul(17)), fract(own.mul(41))).mul(0.6).add(0.2));
    const star = exp(dot(place, place).mul(-150)).mul(smoothstep(0.72, 1, own)).mul(smoothstep(0.02, 0.2, ray.y)).mul(u.heardSoftly(own.mul(0.3).add(0.65), 0).mul(0.9).add(0.25));
    return u.palette(0.04).mul(0.4).add(glow.add(note).mul(mix(1, 0.55, wet))).add(u.palette(0.9).mul(star));
  })();

  // Rails and lights that rush past would flicker, so each frame melts into the last, and streaks away from where we go.
  const canvas = new Feedback();
  const fresh = uniform(1);
  const rush = uniform(0);
  const blur = new NodeMaterial();
  blur.fragmentNode = Fn(() => {
    const p = uv().sub(0.5);
    return vec4(mix(canvas.picture.sample(p.mul(float(1).sub(rush)).add(0.5)).rgb, (texture(target.texture) as Node).sample(uv()).rgb.clamp(0, 12), fresh), 1);
  })() as Node;
  const blurQuad = new QuadMesh(blur);

  const gates = new RailGates();
  let speed = 16;
  const thrown: { ago: number; height: number }[] = [];
  let surge = 0;
  let sinceLeap = 0;
  let around = 0;
  let phrase: number | null = null;
  let dropped = 0;
  let begun = false;
  const [looks, over] = [new Vector3(), new Vector3()];

  const hoop = (e: Face, corners: number, across: number, rise: number, thick: number, about: number[], turned = 0): void => {
    const spot = (k: number): End => {
      const a = (k / corners) * Math.PI * 2 + turned;
      const spoke = add([0, 0, 0], [e.side, Math.cos(a)], [e.up, Math.sin(a)]);
      return { at: add(e.at, [e.up, rise], [spoke, across]), up: e.ahead, side: spoke };
    };
    for (let k = 0; k < corners; k++) tubes.bar(spot(k), spot(k + 1), thick, about);
  };

  const frame = (here: Place, distance: number): Face => {
    const p = track.at(distance);
    return { ...faces(p), at: [p.x - here.x, p.y - track.sea, p.z - here.z] };
  };

  /** A local gate follows the beat grid even while the older gates follow the shape of the track. */
  const signals = (here: Place, m: MusicState, exitProgress: number): void => {
    const motion = u.motion.value;
    const { kickAge, kickStrength, freeGateAge } = gates;

    // Three luminous sleepers chase each kick away along the rails.
    if (kickAge < 0.48) {
      const drive = kickStrength * motion * (1 - kickAge / 0.48) ** 2;
      for (let j = 0; j < 3; j++) {
        const distance = 3.1 + kickAge * 44 * motion + j * 1.55;
        const e = frame(here, distance);
        const tip = add(e.at, [e.up, 0.08], [e.ahead, 0.72]);
        for (const sign of [-1, 1]) {
          const foot = add(e.at, [e.up, 0.08], [e.side, sign * (1.28 + 0.22 * j)]);
          tubes.bar({ ...e, at: foot }, { ...e, at: tip }, 0.095, [distance, SIGNAL, drive * (2.3 - 0.4 * j), j / 2]);
        }
      }
    }

    // The near rim frames the view on beat one, then clears the edges. No change to the car's speed.
    // Let the exit gate take over before another downbeat can draw a second rim.
    const handover = Math.min(1, exitProgress * 4) * Math.max(0, (motion - 0.45) / 0.55);
    if (handover >= 1) return;
    const until = secondsToGate(m) ?? -freeGateAge;
    const approach = m.bpm > 0 ? Math.min(0.68, 1.8 * 60 / m.bpm) : 0.68;
    if (until < -0.2 || until > approach || awake.value <= 0.16) return;
    const distance = 5.2 + 18 * until * motion + (1 - motion) * 2;
    const e = frame(here, distance);
    const fade = Math.min(1, (approach - until) / 0.26, (until + 0.2) / 0.09);
    const power = fade * Math.min(1, (awake.value - 0.16) * 1.3) * motion * (1 - handover);
    const radius = 2.75;
    hoop(e, 8, radius, EYE, 0.1, [distance, SIGNAL, power * 1.5, 0], Math.PI / 8);
    hoop(e, 8, radius + 0.32, EYE, 0.038, [distance, SIGNAL, power, 1], Math.PI / 8);
    // A pair of inward arrows marks the opening, even on a banked curve.
    for (const sign of [-1, 1]) {
      const tip = add(e.at, [e.up, EYE], [e.side, sign * 1.85]);
      for (const h of [-0.62, 0.62]) {
        const tail = add(e.at, [e.up, EYE + h], [e.side, sign * 2.52]);
        tubes.bar({ at: tail, up: e.up, side: e.ahead }, { at: tip, up: e.up, side: e.ahead },
          0.08, [distance, SIGNAL, power * 1.7, 1]);
      }
    }
  };

  /** Lays bars, blocks and strings along the track as it lies now, seen from over the water below the rider. */
  const build = (here: Place, m: MusicState, exitProgress: number): void => {
    const n = track.places.length;
    const settled: Place[] = [];
    const ends: Face[] = [];
    for (let i = 0; i < n; i++) {
      const p = track.settled(i);
      settled.push(p);
      ends.push({ ...faces(p), at: [p.x - here.x, p.y - track.sea, p.z - here.z] });
    }
    tubes.begin();
    signals(here, m, exitProgress);
    const bone = (i: number): End => ({ ...ends[i], at: add(ends[i].at, [ends[i].up, -DEEP]) });
    const rail = (i: number, s: number): End => ({ ...ends[i], at: add(ends[i].at, [ends[i].side, GAUGE * s]) });
    for (let i = 0; i < n - 1; i++) {
      const [p, q] = [settled[i], settled[i + 1]];
      const [near, next] = [track.distance(i), track.distance(i + 1)];
      // It is still being built at the far end.
      const grown = Math.min(1, (n - 1 - i) / 14);
      for (const s of [-1, 1]) tubes.bar(rail(i, s), rail(i + 1, s), 0.075 * grown, [near, RAIL, p.lead, p.height], [next, RAIL, q.lead, q.height]);
      if (i % 2 === 0 && i < n - 2) tubes.bar(bone(i), bone(i + 2), 0.17 * grown, [near, STEEL, 0, 0]);
      if (p.number % 5 === 0) for (const s of [-1, 1]) tubes.bar(rail(i, s), bone(i), 0.05 * grown, [near, STEEL, 0, 0]);
      const e = ends[i];
      if (p.number % 26 === 0 && p.open && e.up[1] > 0.6) {
        const top = bone(i);
        for (const s of [-1, 1]) {
          const foot = add([top.at[0], -0.2, top.at[2]], [e.side, s * (0.4 + top.at[1] * 0.16)]);
          tubes.bar({ at: top.at, up: e.ahead, side: e.side }, { at: foot, up: e.ahead, side: e.side }, 0.13 * grown, [near, STEEL, 0, 0]);
        }
      }
      const kind = p.country % COUNTRIES;
      if (p.gate) hoop(e, [24, 4, 6, 3][kind], 3.1, 1.5, 0.1 * grown, [near, GATE, 0, (p.number % 3) / 2 - 0.5], [0, Math.PI / 4, 0, Math.PI / 2][kind]);
      if (kind === 3 && p.number % 20 === 7) hoop(e, 28, 8 + 4 * chance(p.number, 4), 0, 0.2 * grown, [near, RING, chance(p.number, 5), 0]);
    }
    // Every syllable throws a hoop round the track, which widens as it races off to where it will be laid.
    for (const { ago, height } of thrown) {
      const p = track.at(3 + ago * RACE * 0.8);
      const f = faces(p);
      const e = { at: [p.x - here.x, p.y - track.sea, p.z - here.z] as Three, up: f.up, side: f.side, ahead: f.ahead };
      hoop(e, 32, 2.4 + 9 * ago, 1, 0.092 + 0.15 * ago, [3 + ago * RACE * 0.8, NOTE, (1 - ago / FLIES) ** 1.5, height]);
    }
    tubes.end();

    let used = 0;
    for (let i = 0; i < n && used < MOST; i++) {
      const p = settled[i];
      if (!p.open || p.number % 3 !== 0) continue;
      const kind = p.country % COUNTRIES;
      const own = chance(p.number, 1);
      if (kind === 3 || (kind === 2 && own > 0.75)) continue;
      const side = p.number % 2 ? 1 : -1;
      const aside = side * (14 + 56 * chance(p.number, 2) ** 1.6);
      const [x, z] = [ends[i].at[0] + Math.cos(p.heading) * aside, ends[i].at[2] + Math.sin(p.heading) * aside];
      const [wide, tall, lift] = kind === 0 ? [3 + 3 * own, 5 + 24 * chance(p.number, 3) ** 2, 0]
        : kind === 1 ? [12 + 14 * own, 7 + 17 * chance(p.number, 3), 0] : [1.6 + 1.4 * own, 3 + 2.4 * own, 2 + 22 * chance(p.number, 3)];
      // Nothing stands where the track comes back.
      let room = Infinity;
      for (let k = 0; k < n; k += 3) room = Math.min(room, Math.hypot(ends[k].at[0] - x, ends[k].at[2] - z));
      const fits = Math.min(1, Math.max(0, (room - wide * 0.75 - 3) / 3)) * Math.min(1, (n - i) / 12);
      for (const copy of [0, 1]) {
        spots.numbers.set([x, lift, z, track.distance(i), wide * fits, tall * fits, kind, own], (used * 2 + copy) * spots.stride);
      }
      used++;
    }
    stood.instanceCount = used * 2;
    things.visible = used > 0;
    spots.send();

    let v = 0;
    for (const s of [-1, 1]) {
      for (let i = 0; i < AHEAD; i++) {
        const { at, up: upward, side } = ends[i + BEHIND];
        const foot = add(at, [side, GAUGE * 1.25 * s], [upward, 0.06]);
        for (let k = 0; k < FOLDS; k++) {
          harps.numbers.set([...foot, ...upward, side[0] * s, side[1] * s, side[2] * s, track.distance(i + BEHIND), k / (FOLDS - 1), track.places[i + BEHIND].number / 2], v);
          v += harps.stride;
        }
      }
    }
    harps.send();
  };

  /** A wide leap of the tune; and where nobody sings, a figure at the start of a phrase. */
  const leapNow = (m: MusicState): number => {
    const off = tune.height - around;
    around += off * (1 - Math.exp(-m.dt / 0.6));
    sinceLeap += m.dt;
    const turned = phrase !== null && phrase !== m.phrase;
    phrase = m.phrase;
    if (tune.strength > 0.35 && Math.abs(off) > 0.42 && sinceLeap > 3) {
      sinceLeap = 0;
      return Math.sign(off);
    }
    return turned && m.intensity > 0.4 ? (m.phrase % 2 ? 1 : -1) : 0;
  };

  return {
    name: 'rails',
    get exit() {
      // Sight one last gate just ahead of the car, including the bank of the track.
      const gate = frame(track.at(0), 8);
      const centre = new Vector3(...add(gate.at, [gate.up, EYE])).project(camera);
      const side = new Vector3(...gate.side);
      const angle = Math.atan2(side.dot(up.value), side.dot(right.value));
      const offset = (n: number) => Math.max(-0.16, Math.min(0.16, n * 0.5));
      return { kind: 'gate' as const, x: 0.5 + offset(centre.x), y: 0.5 - offset(centre.y), angle };
    },
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer, exitProgress = 0) {
      tune.hear(m);
      const calm = u.motion.value;
      const daring = calm > 0.75 ? 1 : 0;
      if (m.drop > 0.95 && dropped < 0.9 && daring) track.plunge();
      dropped = m.drop;
      // The singer is the engine: without one the car idles through quiet music, and every syllable is a push.
      surge += (tune.struck - surge) * (1 - Math.exp(-m.dt / 0.03));
      const wanted = (3 + 16 * m.intensity * Math.min(1, m.level / 0.55) ** 2 + 6 * tune.strength + 6 * m.drop) * (0.4 + 0.6 * calm);
      awake.value += (0.16 + 0.84 * Math.min(1, m.level / 0.45) - awake.value) * (1 - Math.exp(-m.dt / 0.35));
      // Nobody should hang in a loop when the music stops.
      const { slope, open } = track.at(0);
      speed = pace(speed, slope, open ? wanted : Math.max(wanted, 15), m.dt);
      const gate = track.places.findIndex((p, i) => p.gate && track.distance(i) > 0.3);
      const step = speed * (1 + 0.5 * surge * calm) * (m.locked && gate > 0 ? inStep(track.distance(gate), speed, m.beatPhase, m.bpm) : 1);
      const country = Math.floor(m.phrase / 1);
      track.ride(step * m.dt, m.dt, {
        lead: Math.min(1, tune.strength * 1.5), height: tune.height, leap: leapNow(m), intensity: m.intensity, beat: gates.step(m, speed * m.dt, daring === 1),
        country: ((country % COUNTRIES) + COUNTRIES) % COUNTRIES, daring,
      });
      for (const note of thrown) note.ago += m.dt;
      if (thrown[0]?.ago > FLIES) thrown.shift();
      if (tune.struck === 1) thrown.push({ ago: 0, height: heightOf(m.pitch) });
      const here = track.at(0);
      build(here, m, exitProgress);

      snares.strikes(m);
      const [seat, next] = [faces(here), track.at(11)];
      const y = here.y - track.sea;
      eye.value.set(0, y, 0).addScaledVector(new Vector3(...seat.up), EYE);
      const ahead = new Vector3(next.x - here.x, next.y - track.sea, next.z - here.z).addScaledVector(new Vector3(...faces(next).up), EYE * 0.55).sub(eye.value).normalize();
      const upward = new Vector3(...faces(track.at(3)).up).addScaledVector(new Vector3(...seat.side), 0.05 * snares.jolt * calm);
      // The head turns a little later than the car.
      const turn = begun ? 1 - Math.exp(-m.dt * 7) : 1;
      looks.lerp(ahead, turn);
      over.lerp(upward, turn);
      if (looks.length() < 0.2) looks.copy(ahead);
      if (over.length() < 0.2) over.copy(upward);
      camera.position.copy(eye.value);
      camera.up.copy(over).normalize();
      camera.lookAt(eye.value.clone().add(looks));
      const wide = 70 + (speed - 14) * 0.55 * calm;
      if (Math.abs(camera.fov - wide) > 0.01) {
        camera.fov += (Math.min(92, wide) - camera.fov) * (begun ? 1 - Math.exp(-m.dt * 2) : 1);
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      camera.matrixWorld.extractBasis(right.value, up.value, back.value);
      lens.value = Math.tan((camera.fov * Math.PI) / 360);
      pixel.value = lens.value / Math.max(2, target.height);

      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      renderer.setRenderTarget(null);
      // Soften rapid contrast changes when several bright gates pass the camera in succession.
      fresh.value = begun ? afterglow(m.dt, 0.085) : 1;
      rush.value = m.dt * speed * 0.007 * calm;
      begun = true;
      canvas.advance(renderer, () => blurQuad.render(renderer));
    },
    restart() {
      begun = false;
    },
    resize(width: number, height: number) {
      target.setSize(width, height);
      canvas.fit(width, height, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      begun = false;
    },
    dispose() {
      tune.dispose();
      target.dispose();
      canvas.dispose();
      blur.dispose();
      tubes.dispose();
      steel.dispose();
      block.dispose();
      stood.dispose();
      stone.dispose();
      harp.dispose();
      strings.dispose();
      graph.backgroundNode?.dispose(); // three.js does not free this with the rest
    },
  };
};
