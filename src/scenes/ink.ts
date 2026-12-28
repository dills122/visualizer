import { HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RenderTarget, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cos, dot, exp, float, fract, length, max, mix, normalize, pow, sin, smoothstep, square, texture, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow, healed } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const TAU = Math.PI * 2;
/** The liquid runs past the edges of the view, so its border is never seen. */
const OVERSCAN = 1.15;

/**
 * Descended from MilkDrop: each frame is the last one, warped, with new ink added on the beat.
 * What is stored is thickness, hue and heat; a second pass lights it as a liquid surface.
 */
export const createInk: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const height = quality === 'high' ? 720 : 480;
  const target = () => new RenderTarget(2, 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  let previous = target();
  let next = target();
  /** Drawn through an afterglow: over fast drums, the ripples alone would flicker. */
  const lit = new Feedback();
  const fresh = uniform(1);

  const held = texture(previous.texture) as Node;
  const source = { sample: (at: Node): Node => healed(held.sample(at)) };
  const texel = uniform(new Vector2(1 / 1280, 1 / 720));
  const hue = uniform(0);
  const foldFrom = uniform(1);
  const foldTo = uniform(1);
  const foldMix = uniform(1);
  const turn = uniform(1);
  /** How far `flow` has moved since the last frame. */
  const moved = uniform(0);
  let lastFlow: number | null = null;

  const centred = (at: Node): Node => at.sub(0.5).mul(vec2(u.aspect, 1));
  const inLiquid = (p: Node): Node => p.div(vec2(u.aspect, 1)).div(OVERSCAN).add(0.5);

  /** The singer holds a brush that goes round and round: the higher the tune, the further out. Where it is and was, and how hard it presses. */
  const pen = uniform(new Vector2());
  const penBefore = uniform(new Vector2());
  const press = uniform(0);
  /** How far everything else steps back for the singer. Slow, so that gaps between words do not show. */
  const heed = uniform(0);
  let sweep = 0;
  let written = false;
  let lastNote = 0;
  let rested = 9;
  let reached = 0.2;

  const step = new NodeMaterial();
  step.fragmentNode = Fn(() => {
    const p = centred(uv()).mul(OVERSCAN).toVar();
    const r = length(p).toVar();
    const drive = u.intensity.mul(0.7).add(0.3);

    // Carry: a slow spiral outwards, a push on each beat, and turbulence.
    const outward = p.mul(u.beat.mul(0.55).add(u.bass.mul(0.25)).add(u.drop.mul(0.9)).add(0.13));
    const around = vec2(p.y.negate(), p.x).mul(turn).mul(float(0.22).div(r.add(0.25))).mul(drive);
    const churn = swirl2(p.mul(1.5), u.flow.hand(0.6, SWIRL2_ROUND)).mul(u.mid.mul(0.2).add(0.12)).mul(smoothstep(0.04, 0.4, r).mul(0.8).add(0.2)).mul(drive);
    const velocity = outward.add(around).add(churn).mul(u.motion);
    const from = inLiquid(p.sub(velocity.mul(u.dt)));

    const old = source.sample(from).toVar();
    const spread = source.sample(from.add(vec2(texel.x, 0))).add(source.sample(from.sub(vec2(texel.x, 0))))
      .add(source.sample(from.add(vec2(0, texel.y)))).add(source.sample(from.sub(vec2(0, texel.y)))).mul(0.25);
    old.assign(mix(old, spread, 0.06));
    const edge = smoothstep(0, 0.02, from.x).mul(smoothstep(1, 0.98, from.x)).mul(smoothstep(0, 0.02, from.y)).mul(smoothstep(1, 0.98, from.y));
    const thickness = old.r.mul(exp(u.dt.mul(-0.2))).mul(edge);

    // New ink: a ring shaped by the spectrum, and three wandering drops.
    const angle = atan(p.y, p.x).div(TAU).add(u.flow.turns(0.03));
    const pitch = abs(fract(angle.mul(2)).mul(2).sub(1));
    const loud = u.heard(pitch.mul(0.85), 0);
    const breathe = sin(u.flow.angle(0.31)).mul(0.05).add(0.09);
    const ringAt = breathe.add(loud.mul(0.24)).add(sin(angle.mul(TAU * 3).add(u.flow.angle(1))).mul(0.012));
    const width = loud.mul(0.012).add(0.004);
    const ring = exp(square(r.sub(ringAt).div(width)).negate()).mul(loud.add(0.12));
    const ink = ring.mul(u.beat.mul(14).add(u.level.mul(4)).add(0.5)).toVar();
    for (let i = 0; i < 3; i++) {
      const speed = 0.55 + i * 0.17;
      const [across, up] = [u.flow.angle(speed * 1.3).add(i * 2.1 * 1.3 + i), u.flow.angle(speed * 1.7).add(i * 2.1 * 1.7)];
      const path = (ago: Node) => vec2(sin(across.sub(ago.mul(1.3))), cos(up.sub(ago.mul(1.7)))).mul(vec2(u.aspect.mul(0.42), 0.42));
      // Drawn as a stroke from where it was last frame, so fast ones leave a line and not dots.
      const at = path(float(0)).toVar();
      const back = path(moved.mul(speed)).sub(at).toVar();
      const along = dot(p.sub(at), back).div(dot(back, back).max(1e-8)).clamp(0, 1);
      const size = u.hat.mul(0.016).add(0.006);
      ink.addAssign(exp(square(length(p.sub(at).sub(back.mul(along))).div(size)).negate()).mul(u.hat.mul(14).add(u.mid.mul(4))));
    }
    const drawn = penBefore.sub(pen).toVar();
    const near = dot(p.sub(pen), drawn).div(dot(drawn, drawn).max(1e-8)).clamp(0, 1);
    const nib = press.mul(0.03).add(0.008);
    const stroke = exp(square(length(p.sub(pen).sub(drawn.mul(near))).div(nib)).negate()).mul(press).mul(22).toVar();
    const splash = exp(square(length(p.sub(pen)).sub(u.note.oneMinus().mul(0.17)).div(0.009)).negate()).mul(u.note).mul(press).mul(16);
    stroke.addAssign(splash);
    ink.addAssign(stroke);
    const added = ink.mul(u.dt).mul(1.6);
    const colour = mix(fract(hue.add(r.mul(0.5))), 0.97, stroke.div(ink.add(1e-3)).clamp(0, 1));
    const share = added.div(thickness.add(added).add(0.02));
    return vec4(
      thickness.add(added).min(3),
      mix(old.g, colour, share.clamp(0, 1)),
      old.b.mul(exp(u.dt.mul(-4.5))).add(added.mul(2)).min(4),
      // How much of it is the singer's own ink.
      max(old.a.mul(exp(u.dt.mul(-0.9))), stroke.div(ink.add(1e-3)).mul(share.mul(6)).clamp(0, 1)),
    );
  })() as Node;

  /** Folds the plane into `n` mirrored wedges. One wedge leaves it as it is. */
  const fold = (p: Node, n: Node): Node => {
    const wedge = float(TAU).div(n);
    const a = atan(p.y, p.x).add(u.flow.angle(0.05));
    const folded = abs(fract(a.div(wedge)).sub(0.5)).mul(wedge);
    const r = length(p);
    return mix(p, vec2(cos(folded), sin(folded)).mul(r), smoothstep(1.5, 2, n));
  };

  const surface = Fn(([at]: Node[]) => {
    const e = vec2(texel).mul(1.5);
    const here = source.sample(at).toVar();
    const slope = vec2(
      source.sample(at.add(vec2(e.x, 0))).r.sub(source.sample(at.sub(vec2(e.x, 0))).r),
      source.sample(at.add(vec2(0, e.y))).r.sub(source.sample(at.sub(vec2(0, e.y))).r),
    );
    const normal = normalize(vec3(slope.mul(-2.6), 0.5)).toVar();
    const light = normalize(vec3(sin(u.clock.angle(0.21)).mul(0.7), 0.6, 0.55));
    const body = smoothstep(0, 1.1, here.r).toVar();
    const veins = pow(abs(sin(here.r.mul(9).add(here.g.mul(6)))), 6).mul(body).mul(0.35);
    const tone = body.mul(0.42).add(abs(here.g.mul(2).sub(1)).mul(0.42)).add(veins.mul(0.35));
    const diffuse = max(dot(normal, light), 0).mul(0.85).add(0.2);
    const gloss = pow(max(dot(normal, normalize(light.add(vec3(0, 0, 1)))), 0), 70).mul(smoothstep(0.05, 0.5, here.r));
    const rim = square(float(1).sub(normal.z)).mul(body);
    // Between the ink, dim smoke, so the frame is never empty.
    const q = at.sub(0.5).mul(vec2(u.aspect, 1));
    const smoke = swirl2(q.mul(0.9).add(swirl2(q.mul(0.7), u.clock.hand(0.05, SWIRL2_ROUND)).mul(0.6)), u.clock.hand(0.04, SWIRL2_ROUND));
    const haze = u.palette(length(smoke).mul(0.26).add(0.1)).mul(u.level.mul(0.22).add(0.1)).mul(float(1).sub(body));
    const usual = haze.add(u.palette(tone).mul(diffuse).mul(body.mul(1.15)))
      .add(u.palette(fract(here.g.add(0.25)).mul(0.35).add(0.5)).mul(rim).mul(0.55))
      .add(u.palette(0.95).mul(gloss).mul(0.55))
      .add(u.palette(0.7).mul(here.b).mul(0.45)).toVar();
    // The singer pours a colour of its own, as bright as any other ink, and the rest steps back while it does.
    const bright = vec3(0.2126, 0.7152, 0.0722);
    const turned = turnHue(usual, 2.1).toVar();
    const own = turned.mul(dot(usual, bright).div(max(dot(turned, bright), 1e-3)).min(2)).mul(1.15);
    const mine = smoothstep(0.12, 0.5, here.a);
    return mix(usual.mul(heed.mul(-0.5).add(1)), own, mine);
  }) as Node;

  const light = new NodeMaterial();
  light.fragmentNode = Fn(() => {
    const p = centred(uv());
    // A snare tears the ink across: thin rings of it turn against each other for a moment.
    const torn = sin(length(p).mul(58)).mul(u.snare).mul(u.motion).mul(0.13).toVar();
    const wrung = vec2(p.x.mul(cos(torn)).sub(p.y.mul(sin(torn))), p.x.mul(sin(torn)).add(p.y.mul(cos(torn)))).toVar();
    const place = (n: Node) => inLiquid(fold(wrung, n));
    const now = mix(surface(place(foldFrom)), surface(place(foldTo)), foldMix).toVar();
    // The brush itself is wet and bright, in every mirror, and a ring leaves it with each note.
    const sung = (n: Node): Node => {
      const off = length(fold(p, n).sub(fold(pen, n))).toVar();
      const bead = exp(off.mul(-30)).mul(0.8).add(exp(square(off.div(press.mul(0.02).add(0.012))).negate()).mul(1.6)).mul(press);
      return bead.add(exp(square(off.sub(u.note.oneMinus().mul(0.24)).div(0.011)).negate()).mul(u.note).mul(press).mul(0.9));
    };
    now.addAssign(turnHue(u.palette(0.84), 1.7).mul(mix(sung(foldFrom), sung(foldTo), foldMix)));
    return vec4(mix(lit.picture.sample(uv()).rgb, now, fresh), 1);
  })() as Node;

  const stepQuad = new QuadMesh(step);
  const lightQuad = new QuadMesh(light);
  const folds = [1, 6, 1, 4, 1, 8, 2];
  let phrase = 0;

  return {
    name: 'ink',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const now = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      if (now !== phrase) {
        phrase = now;
        foldFrom.value = foldTo.value;
        foldTo.value = folds[((now % folds.length) + folds.length) % folds.length];
        foldMix.value = 0;
        turn.value *= -1;
      }
      foldMix.value = Math.min(1, foldMix.value + m.dt / 1.6);
      hue.value = (m.beatCount * 0.137) % 1;
      // Music that went by unseen, behind another scene or tab, must not be drawn as one long stroke.
      const since = m.flow - (lastFlow ?? m.flow);
      moved.value = since < 0.5 ? since : 0;
      fresh.value = lastFlow === null ? 1 : afterglow(m.dt, 0.07);
      lastFlow = m.flow;

      sweep = (sweep + m.dt * 1.9 * u.motion.value) % (TAU * 100);
      penBefore.value.copy(pen.value);
      reached += (0.07 + 0.36 * m.pitch - reached) * (1 - Math.exp(-m.dt / 0.06));
      pen.value.set(Math.cos(sweep) * reached * 1.15, Math.sin(sweep) * reached);
      rested += m.dt;
      const struck = m.note > lastNote + 0.2 && rested > 0.15;
      if (struck) { // every note is a new stroke, begun somewhere else round the ring
        rested = 0;
        sweep += 2.39996;
        pen.value.set(Math.cos(sweep) * reached * 1.15, Math.sin(sweep) * reached);
      }
      lastNote = m.note;
      if (struck || !written || press.value < 0.02) penBefore.value.copy(pen.value); // it was lifted in between
      written = true;
      heed.value += (Math.min(1, m.lead * 1.4) - heed.value) * (1 - Math.exp(-m.dt / 0.6));
      press.value = Math.min(1, m.lead * 1.3) * (0.4 + 0.6 * u.motion.value);

      held.value = previous.texture;
      renderer.setRenderTarget(next);
      stepQuad.render(renderer);
      [previous, next] = [next, previous];
      held.value = previous.texture;
      lit.advance(renderer, () => lightQuad.render(renderer));
    },
    resize(width: number, h: number) {
      lit.fit(width, h, h);
      const w = Math.round((height * width) / h);
      if (Math.abs(previous.width - w) > 2) {
        previous.setSize(w, height);
        next.setSize(w, height);
        texel.value.set(1 / w, 1 / height);
      }
    },
    dispose() {
      for (const t of [previous, next, lit]) t.dispose();
      step.dispose();
      light.dispose();
    },
  };
};
