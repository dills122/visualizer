import { HalfFloatType, LinearFilter, NearestFilter, NodeMaterial, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { Fn, Loop, dot, float, floor, fract, max, min, mix, select, texture, uniform, uv, vec2, vec3, vec4 } from './tsl';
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
/** Seven changes, which are more than three flashes, take at least this long. The limit is one second. */
const SPAN = 1.02;
/** What is a change, of all light and of pure red, and how much of one is left to a cell that is held: a bit under the limits. */
const STEP = [0.09, 0.055] as const;
const PLAY = [0.05, 0.03] as const;
/** How fast the light that a held cell is kept to may rise in a second, while the flashing lasts and once it is over. */
const RISE = [0.2, 0.7] as const;

/** How much brighter or darker a place may be than its cell, to hide the edges between cells, and what that lets through. */
const BLUR = 0.06;
const LEAK = 0.08;

const cell = (x: number, y: number): Node => vec2(x / ACROSS, y / DOWN);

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
 * come within a second, that part stays dark until the flashing is over. Slower beats and small lights pass untouched.
 *
 * All of it happens on the graphics card, before the frame is shown. Two kinds of flash are watched, each in pictures
 * of its own: number 0 is all light, and number 1 is pure red, which takes less to do harm.
 */
export class Guard {
  /** What is about to be shown goes in here. */
  readonly picture = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false });
  private readonly dt = uniform(1 / 60);
  private readonly fresh = uniform(1);
  /** How much light of each kind every cell gives. */
  private readonly light = new Tiles(1);
  /** For each cell and kind: the most or least light since it last turned; whether it was up (1) and held (2); how long ago it turned; the dark it is held to. */
  private readonly cells = new Tiles(2);
  /** For the cells to both sides of each, and each kind: the share that has just gone up, and down. */
  private readonly rows = new Tiles(2);
  /** For ten degrees around each cell: how long ago the last six changes were, newest first; whether the last was up; and the time that seven changes would take if it went up now. Two pictures for each kind. */
  private readonly views = new Tiles(4);
  /** How much of its light every cell may show. */
  private readonly gain = new Tiles(1, LinearFilter);

  constructor() {
    this.light.draws((_, at) => this.measure(at));
    this.cells.draws((kind, at) => this.follow(kind, at));
    this.rows.draws((kind, at) => this.share(at, 0, (near) => this.changed(kind, near)));
    this.views.draws((tile, at) => this.count(tile, at));
    this.gain.draws((_, at) => this.allow(at));
  }

  resize(width: number, height: number): void {
    this.picture.setSize(width, height);
  }

  /** Looks at `picture`, and decides what may be shown of it. */
  watch(renderer: WebGPURenderer, dt: number): void {
    this.dt.value = dt;
    // In this order: whether a cell may rise depends on what its surroundings did before this frame.
    for (const step of [this.light, this.cells, this.rows, this.views, this.gain]) step.render(renderer);
    this.fresh.value = 0;
  }

  /** What may be shown. */
  get output(): Node {
    return Fn(() => {
      const smooth = this.gain.read(0, uv()).x;
      // Nearly the same all over a cell. Smooth steps alone would let light through where cells next to each other differ.
      const size = vec2(ACROSS, DOWN);
      const p = uv().mul(size).sub(0.5).toVar();
      const near = fract(p).sub(0.5).mul(6).add(0.5).clamp(0, 1);
      const own = this.gain.read(0, floor(p).add(near).add(0.5).div(size)).x.toVar();
      return vec4((texture(this.picture.texture) as Node).sample(uv()).rgb.mul(smooth.clamp(own.sub(BLUR), own.add(BLUR))), 1);
    })() as Node;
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
    // Red counts as pure from 80% of all the light.
    const purity = c.r.div(c.r.add(c.g).add(c.b).add(1e-4)).sub(0.7).div(0.08).clamp(0, 1);
    return vec4(dot(c, vec3(0.2126, 0.7152, 0.0722)), max(c.r.sub(c.g).sub(c.b), 0).mul(purity), 0, 1);
  }

  private follow(kind: Node, at: Node): Node {
    const both = this.light.read(0, at).toVar();
    const v = select(kind.lessThan(0.5), both.x, both.y).toVar();
    const last = this.cells.read(kind, at).toVar();
    const step = mix(float(STEP[0]), STEP[1], kind);
    const wasUp = fract(last.y.mul(0.5)).greaterThan(0.25).toVar();
    const wasHeld = last.y.greaterThan(1.5);

    // Whether one more change would be too many, in any view that this cell is part of
    const soonest = float(9).toVar();
    for (const x of [-1, -0.5, 0, 0.5, 1]) for (const y of [-1, 0, 1]) {
      soonest.assign(min(soonest, this.views.read(kind.mul(2).add(1), vec2(at).add(cell(x * REACH[0], y * REACH[1]))).w));
    }
    const enough = soonest.add(this.dt).lessThan(SPAN);
    // What is bright already may go dark first.
    const starts = enough.and(wasUp.not());
    // It comes back slowly, or that would be a flash as well.
    const dark = min(v, last.w.add(this.dt.mul(select(enough, RISE[0], RISE[1])))).toVar();
    const held = starts.or(wasHeld.and(enough.or(dark.lessThan(v)))).toVar();

    const far = select(wasUp, max(last.x, v), min(last.x, v)).toVar();
    const turned = select(wasUp, far.sub(v), v.sub(far)).greaterThanEqual(step).and(min(far, v).lessThan(0.8)).toVar();
    const isUp = select(turned, wasUp.not(), wasUp);
    const state = vec4(select(turned, v, far), select(isUp, 1, 0).add(select(held, 2, 0)), select(turned, 0, min(last.z.add(this.dt), 9)), select(held, dark, v));
    return select(this.fresh.greaterThan(0.5), vec4(v, 0, 9, v), state);
  }

  /** Whether a cell has just gone up, and whether down. */
  private changed(kind: Node, at: Node): Node {
    const c = this.cells.read(kind, at).toVar();
    const up = fract(c.y.mul(0.5)).greaterThan(0.25);
    return select(c.z.lessThan(TOGETHER), select(up, vec2(1, 0), vec2(0, 1)), vec2(0));
  }

  /** The average of `of` over ten degrees of view from left to right (0) or from top to bottom (1), all inside the picture. */
  private share(at: Node, axis: 0 | 1, of: (at: Node) => Node): Node {
    const [cells, size, reach] = [[ACROSS, DOWN][axis], VIEW[axis], REACH[axis]];
    const along = (v: Node): Node => (axis === 0 ? vec2(v, vec2(at).y) : vec2(vec2(at).x, v));
    const middle = (axis === 0 ? vec2(at).x : vec2(at).y).clamp((reach + 0.5) / cells, (cells - size + reach + 0.5) / cells).toVar();
    const sum = vec2(0).toVar();
    Loop(size, ({ i }: { i: Node }) => { sum.addAssign(of(along(middle.add(float(i).sub(reach).div(cells)))).xy); });
    return vec4(sum.div(size), 0, 1);
  }

  private count(tile: Node, at: Node): Node {
    const kind = floor(tile.div(2)).toVar();
    const share = this.share(at, 1, (near) => this.rows.read(kind, near)).toVar(); // going up, and going down

    const newer = this.views.read(kind.mul(2), at).toVar();
    const older = this.views.read(kind.mul(2).add(1), at).toVar();
    const wentUp = older.z.greaterThan(0.5).toVar();
    const goesUp = wentUp.not().and(share.x.greaterThanEqual(SHARE)).and(share.x.greaterThanEqual(share.y));
    const goesDown = wentUp.and(share.y.greaterThanEqual(SHARE)).and(share.y.greaterThan(share.x));
    const changed = goesUp.or(goesDown).toVar();
    const a = min(newer.add(this.dt), 9).toVar();
    const b = min(older.xy.add(this.dt), 9).toVar();
    const four = select(changed, vec4(0, a.xyz), a).toVar();
    const two = select(changed, vec2(a.w, b.x), b).toVar();
    const isUp = select(changed, float(1).sub(older.z), older.z).toVar();
    // What goes up comes down again, and as soon as the last times, that is. Both must be allowed.
    const down = min(four.y.sub(four.x), four.w.sub(four.z));
    const seven = select(isUp.greaterThan(0.5), two.y, min(two.y, two.x.add(down)));
    const isFirst = tile.sub(kind.mul(2)).lessThan(0.5);
    const calm = select(isFirst, vec4(9), vec4(9, 9, 0, 9));
    return select(this.fresh.greaterThan(0.5), calm, select(isFirst, four, vec4(two, isUp, seven)));
  }

  private allow(at: Node): Node {
    const light = this.light.read(0, at).toVar();
    const [all, red] = [light.x, light.y].map((v: Node, kind) => {
      const c = this.cells.read(kind, at).toVar();
      return select(c.y.greaterThan(1.5), c.w.add(PLAY[kind]).div(max(v, 1e-4)), 1);
    });
    return vec4(min(min(all, red), 1).sub(LEAK).div(1 - LEAK).max(0), 0, 0, 1);
  }
}
