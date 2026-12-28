import { DataUtils, HalfFloatType, LinearFilter, NearestFilter, NodeMaterial, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { Fn, Loop, abs, dot, exp, float, floor, fract, max, min, mix, select, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from './tsl';
import type { Node } from './tsl';

/** The picture is watched in cells this size, as when its flashing is measured (tools/flashing.ts). */
const ACROSS = 48;
const DOWN = 27;
/** Ten degrees of view, in cells, and how far that reaches to the left and up from the one in the middle. */
const VIEW = [16, 9] as const;
const REACH = [8, 4] as const;
/** Changes this close together are seen as one. */
const TOGETHER = 0.1;
/** The share of ten degrees of view that may flash as often as it likes. The limit is a quarter. */
const SHARE = 0.18;
/** The share that changes, together with what begins to, from which another flash is taken to be coming. */
const WARN = 0.25;
/** Seven changes, which are more than three flashes, take at least this long. The limit is one second. */
const SPAN = 1.02;
/** What is a change, of all light and of pure red, and how much of one shows that it has begun: a bit under the limits. */
const STEP = [0.09, 0.055] as const;
const BEGUN = [0.04, 0.025] as const;
/** The share of red in all the light from which it counts as pure: a bit under the limit of 80%. */
const PURE = 0.78;
/** For how many seconds the picture lingers while it is held, and how long it takes to be itself again. */
const LINGER = 4;
/** The soonest that a picture which lingers can have changed so much, of all light and of pure red. */
const SLOWLY = [0.38, 0.25] as const;
const RELEASE = 0.6;
/** Over how many cells around what is held that fades, so that no cell shows. */
const SOFTEN = 3;

const cell = (x: number | Node, y: number | Node): Node => vec2(x as Node, y as Node).div(vec2(ACROSS, DOWN));

/** Calls `each` with how far every cell in a square is from the one in the middle. */
const around = (reach: number, each: (x: Node, y: Node) => void): void => {
  const side = reach * 2 + 1;
  Loop(side * side, ({ i }: { i: Node }) => each(float(i).mod(side).sub(reach), floor(float(i).div(side)).sub(reach)));
};

/** Small pictures side by side in one texture, drawn from how they were a frame ago. */
class Tiles {
  private now: RenderTarget;
  private before: RenderTarget;
  private readonly source: Node;
  private readonly quad: QuadMesh;

  constructor(private readonly count: number, filter: typeof LinearFilter | typeof NearestFilter = NearestFilter) {
    const make = () => new RenderTarget(ACROSS * count, DOWN, { type: HalfFloatType, minFilter: filter, magFilter: filter, depthBuffer: false });
    this.now = make();
    this.before = make();
    this.source = texture(this.now.texture);
    this.quad = new QuadMesh(new NodeMaterial());
  }

  /** As it is now. */
  get target(): RenderTarget {
    return this.now;
  }

  /** `draw` is given the number of a picture and a place in it. */
  draws(draw: (tile: Node, at: Node) => Node): void {
    (this.quad.material as NodeMaterial).fragmentNode = Fn(() => {
      const x = uv().x.mul(this.count).toVar();
      return draw(floor(x), vec2(fract(x), uv().y));
    })() as Node;
  }

  /** Holds the last frame while this one is drawn, and this one after. Beyond the edge is the cell at the edge. */
  read(tile: Node | number, at: Node): Node {
    const inside = vec2(at).clamp(cell(0.5, 0.5), cell(ACROSS - 0.5, DOWN - 0.5));
    return this.source.sample(vec2(inside.x.add(tile).div(this.count), inside.y)).level(0);
  }

  render(renderer: WebGPURenderer): void {
    this.source.value = this.now.texture;
    renderer.setRenderTarget(this.before);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    [this.now, this.before] = [this.before, this.now];
    this.source.value = this.now.texture;
  }
}

/**
 * Keeps large areas from flashing more than three times in a second, whatever a scene draws and whatever plays, since
 * that can set off seizures (WCAG 2.3.1). It counts the flashes in every part of the picture, and where a fourth would
 * come within a second, that part lingers until the flashing is over: what is new fades in slowly over what was there.
 * So it keeps its light, and what stands still looks as ever. Slower beats and small lights pass untouched.
 *
 * All of it happens on the graphics card, before the frame is shown. Two kinds of flash are watched, each in pictures
 * of its own: number 0 is all light, and number 1 is pure red, which takes less to do harm.
 */
export class Guard {
  /** What is about to be shown goes in here. */
  readonly picture = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false });
  private readonly dt = uniform(1 / 60);
  private readonly fresh = uniform(1);
  /** How much light of each kind every cell gives, and whether its red is pure. */
  private readonly light = new Tiles(1);
  /** For each cell and kind: the most or least light since it last turned; whether that was up; how long ago it turned; 1 if it begins to turn back, and 2 more if red was pure at that most or least. */
  private readonly cells = new Tiles(2);
  /** For ten degrees around each cell: how long ago the last six changes were, newest first; whether the last was up; and whether it is held. Two pictures for each kind. */
  private readonly views = new Tiles(4);
  /** How much every cell is held, from 0 to 1, and how much the picture lingers there. */
  private readonly held = new Tiles(1);
  private readonly lingers = new Tiles(1, LinearFilter);
  /** What was shown last, and what is shown now. */
  private before = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false });
  private now = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false });
  private readonly shown = texture(this.now.texture);
  private readonly blend = new QuadMesh(new NodeMaterial());

  constructor() {
    this.light.draws((_, at) => this.measure(at));
    this.cells.draws((kind, at) => this.follow(kind, at));
    this.views.draws((tile, at) => this.count(tile, at));
    this.held.draws((_, at) => {
      // Whether any view that this cell is part of is held
      const any = float(0).toVar();
      Loop(VIEW[0] * VIEW[1], ({ i }: { i: Node }) => {
        const k = float(i);
        const view = vec2(at).sub(cell(k.mod(VIEW[0]).sub(REACH[0]), floor(k.div(VIEW[0])).sub(REACH[1]))).toVar();
        any.assign(max(any, max(this.views.read(1, view).w, this.views.read(3, view).w)));
      });
      return vec4(max(any, this.held.read(0, at).x.sub(this.dt.div(RELEASE))).mul(float(1).sub(this.fresh)), 0, 0, 1);
    });
    this.lingers.draws((_, at) => {
      const [sum, weights] = [float(0).toVar(), float(0).toVar()];
      around(SOFTEN, (x, y) => {
        const weight = smoothstep(SOFTEN + 1, 0, vec2(x, y).length());
        sum.addAssign(this.held.read(0, vec2(at).add(cell(x, y))).x.mul(weight));
        weights.addAssign(weight);
      });
      return vec4(sum.div(weights), 0, 0, 1);
    });
    (this.blend.material as NodeMaterial).fragmentNode = Fn(() => {
      const held = this.lingers.read(0, uv()).x.toVar();
      const share = exp(this.dt.negate().div(max(held.mul(held).mul(LINGER), 1e-4))).oneMinus();
      // More than all the light that a screen has would count for more than it looks.
      const next = (texture(this.picture.texture) as Node).sample(uv()).rgb.clamp(0, 1);
      return vec4(mix((this.shown as Node).sample(uv()).rgb, next, max(share, this.fresh)), 1);
    })() as Node;
  }

  resize(width: number, height: number): void {
    for (const target of [this.picture, this.before, this.now]) target.setSize(width, height);
    this.fresh.value = 1;
  }

  /** Looks at `picture`, and decides what is shown of it. */
  watch(renderer: WebGPURenderer, dt: number): void {
    this.dt.value = dt;
    for (const step of [this.light, this.cells, this.views, this.held, this.lingers]) step.render(renderer);
    this.shown.value = this.now.texture;
    renderer.setRenderTarget(this.before);
    this.blend.render(renderer);
    renderer.setRenderTarget(null);
    [this.now, this.before] = [this.before, this.now];
    this.shown.value = this.now.texture;
    this.fresh.value = 0;
  }

  /** How much of the picture lingers so much that it can be seen, 0..1. Slow: only for tools. */
  async heldShare(renderer: WebGPURenderer): Promise<number> {
    const pixels = (await renderer.readRenderTargetPixelsAsync(this.held.target, 0, 0, ACROSS, DOWN)) as Uint16Array;
    const row = pixels.length >= ACROSS * DOWN * 4 + (DOWN - 1) * 64 ? (ACROSS + 16) * 4 : ACROSS * 4; // WebGPU fills rows up to 256 bytes
    let held = 0;
    for (let y = 0; y < DOWN; y++) for (let x = 0; x < ACROSS; x++) if (DataUtils.fromHalfFloat(pixels[y * row + x * 4]) > 0.2) held++;
    return held / (ACROSS * DOWN);
  }

  /** What is shown. */
  get output(): Node {
    return vec4((this.shown as Node).sample(uv()).rgb, 1);
  }

  private measure(at: Node): Node {
    const [across, down] = [8, 6];
    const sum = vec3(0).toVar();
    const picture = texture(this.picture.texture) as Node;
    Loop(across * down, ({ i }: { i: Node }) => {
      const k = float(i);
      const spot = vec2(k.mod(across).add(0.5).div(across), floor(k.div(across)).add(0.5).div(down)).sub(0.5);
      sum.addAssign(picture.sample(vec2(at).add(spot.mul(cell(1, 1)))).level(0).rgb);
    });
    const c = sum.div(across * down).toVar();
    const pure = select(c.r.greaterThan(c.r.add(c.g).add(c.b).add(1e-4).mul(PURE)), 1, 0);
    return vec4(dot(c, vec3(0.2126, 0.7152, 0.0722)), max(c.r.sub(c.g).sub(c.b), 0), pure, 1);
  }

  private follow(kind: Node, at: Node): Node {
    const both = this.light.read(0, at).toVar();
    const v = select(kind.lessThan(0.5), both.x, both.y).toVar();
    const last = this.cells.read(kind, at).toVar();
    const wasUp = last.y.greaterThan(0.5).toVar();
    const far = select(wasUp, max(last.x, v), min(last.x, v)).toVar();
    const back = select(wasUp, far.sub(v), v.sub(far)).toVar();
    // Purity only says whether a change of red counts, which it does if the red is pure before or after. Were red weighed
    // by its purity, one that wavers a little in hue would seem to come and go.
    const pureNow = both.z.greaterThan(0.5).toVar();
    const pureFar = select(abs(far.sub(v)).lessThan(1e-6), pureNow, last.w.greaterThan(1.5)).toVar();
    const counts = min(far, v).lessThan(0.8).and(kind.lessThan(0.5).or(pureNow).or(pureFar)).toVar();
    const turned = back.greaterThanEqual(mix(float(STEP[0]), STEP[1], kind)).and(counts).toVar();
    const begins = turned.not().and(back.greaterThan(mix(float(BEGUN[0]), BEGUN[1], kind))).and(counts);
    const flags = select(begins, 1, 0).add(select(select(turned, pureNow, pureFar), 2, 0));
    const state = vec4(select(turned, v, far), select(turned, float(1).sub(last.y), last.y), select(turned, 0, min(last.z.add(this.dt), 9)), flags);
    return select(this.fresh.greaterThan(0.5), vec4(v, 0, 9, select(pureNow, 2, 0)), state);
  }

  /**
   * The share of ten degrees of view, all inside the picture, that last turned that way (1 is up, 0 is down) less than
   * `within` seconds ago; and that share together with what begins to.
   */
  private share(kind: Node, at: Node, way: Node, within: Node): Node {
    const [w, h] = VIEW;
    const corner = floor(vec2(at).mul(vec2(ACROSS, DOWN))).sub(vec2(...REACH)).clamp(vec2(0, 0), vec2(ACROSS - w, DOWN - h)).toVar();
    const sum = vec2(0).toVar();
    Loop(w * h, ({ i }: { i: Node }) => {
      const k = float(i);
      const c = this.cells.read(kind, corner.add(vec2(k.mod(w), floor(k.div(w)))).add(0.5).div(vec2(ACROSS, DOWN))).toVar();
      const same = abs(c.y.sub(way)).lessThan(0.5);
      const turned = select(same.and(c.z.lessThan(within)), 1, 0);
      sum.addAssign(vec2(turned, max(turned, select(same, 0, c.w.mod(2)))));
    });
    return sum.div(w * h);
  }

  private count(tile: Node, at: Node): Node {
    const kind = floor(tile.div(2)).toVar();
    const newer = this.views.read(kind.mul(2), at).toVar();
    const older = this.views.read(kind.mul(2).add(1), at).toVar();
    const a = min(newer.add(this.dt), 9).toVar();
    // Where things move, some places brighten while others darken. So a change is only undone by what comes after it.
    const share = this.share(kind, at, float(1).sub(older.z), min(a.x.sub(0.001), TOGETHER)).toVar();
    const changed = share.x.greaterThanEqual(SHARE).toVar();
    const b = min(older.xy.add(this.dt), 9).toVar();
    // One more change would be the seventh, or the sixth, after which the seventh comes even if the picture lingers.
    const enough = min(b.y, b.x.add(mix(float(SLOWLY[0]), SLOWLY[1], kind))).lessThan(SPAN);
    const held = select(enough.and(changed.or(share.y.greaterThanEqual(WARN)).or(older.w.greaterThan(0.5))), 1, 0);
    const four = select(changed, vec4(0, a.xyz), a).toVar();
    const two = select(changed, vec2(a.w, b.x), b).toVar();
    const isUp = select(changed, float(1).sub(older.z), older.z).toVar();
    const isFirst = tile.sub(kind.mul(2)).lessThan(0.5);
    const calm = select(isFirst, vec4(9), vec4(9, 9, 0, 0));
    return select(this.fresh.greaterThan(0.5), calm, select(isFirst, four, vec4(two, isUp, held)));
  }
}
