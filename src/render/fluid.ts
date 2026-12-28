import { ClampToEdgeWrapping, NodeMaterial, QuadMesh, type WebGPURenderer } from 'three/webgpu';
import { Fn, float, length, max, min, smoothstep, sqrt, dot, uniform, uv, vec2, vec4 } from './tsl';
import { Feedback } from './feedback';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

/** What is known at one place in the fluid. `at` is 0..1 each way, with y downward. */
export interface Here { at: Node; velocity: Node; dye: Node }

export interface FluidOptions {
  uniforms: MusicUniforms;
  /** Width over height of the fluid. */
  aspect: Node | number;
  /** Rows of the grid for the flow, and of the finer one for what it carries. */
  rows: number;
  dyeRows: number;
  /** Rounds spent each frame on making the flow neither bunch up nor thin out. */
  sweeps: number;
  /** How strongly small whirls are kept alive, which a grid would otherwise smear away. */
  curl: number;
  /** Share of its speed the flow loses each second. */
  drag: number;
  /** The push on the fluid, in heights a second, each second. */
  push: (here: Here) => Node;
  /** What the fluid carries, given what has just been carried here. */
  paint: (here: Here) => Node;
  /** Where the fluid swells, as hot gas does, in shares of its size a second. */
  swell?: (here: Here) => Node;
  /** Whether the fluid can leave through the top. Otherwise it is closed all round. */
  open?: boolean;
}

/**
 * A real fluid in two dimensions, after Jos Stam's stable fluids: the flow carries itself along, is pushed, and is
 * then made free of sources and sinks. Whirls are strengthened after Fedkiw, Stam and Jensen. It cannot blow up:
 * nothing is ever added that was not somewhere before, and speeds are capped.
 */
export class Fluid {
  readonly flow: Feedback;
  readonly dye: Feedback;
  private readonly pressure: Feedback;
  private readonly quads: { move: QuadMesh; ease: QuadMesh; settle: QuadMesh; carry: QuadMesh };
  private readonly cell = uniform(1 / 128);
  private readonly clear = uniform(1);
  private shape = 0;

  constructor(private readonly o: FluidOptions) {
    const wrap = { wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping };
    this.flow = new Feedback(wrap);
    this.dye = new Feedback(wrap);
    this.pressure = new Feedback(wrap);
    const wide = vec2(o.aspect, 1);
    const cell = this.cell;
    const flow = (at: Node): Node => this.flow.picture.sample(at);
    /** Where what is here now was a moment ago, following the flow half way first, so that fast bends stay smooth. */
    const from = (at: Node): Node => {
      const half = at.sub(flow(at).xy.mul(o.uniforms.dt).mul(0.5).div(wide));
      return at.sub(flow(half).xy.mul(o.uniforms.dt).div(wide));
    };
    const next = (x: number, y: number): Node => uv().add(vec2(x, y).mul(cell).div(wide));
    const draw = (node: Node): QuadMesh => {
      const material = new NodeMaterial();
      material.fragmentNode = node;
      return new QuadMesh(material);
    };

    const move = draw(Fn(() => {
      const at = uv();
      const back = from(at);
      const v = flow(back).xy.toVar();
      // Each whirl pulls the flow round itself a little harder.
      const spin = (x: number, y: number): Node => flow(next(x + 1, y)).y.sub(flow(next(x - 1, y)).y).sub(flow(next(x, y + 1)).x).add(flow(next(x, y - 1)).x);
      const slope = vec2(spin(1, 0).abs().sub(spin(-1, 0).abs()), spin(0, 1).abs().sub(spin(0, -1).abs())).toVar();
      slope.divAssign(length(slope).add(1e-4));
      v.addAssign(vec2(slope.y, slope.x.negate()).mul(spin(0, 0)).mul(o.curl).mul(o.uniforms.dt));
      v.addAssign(vec2(o.push({ at, velocity: v, dye: this.dye.picture.sample(at) })).mul(o.uniforms.dt));
      v.mulAssign(float(1).sub(o.uniforms.dt.mul(o.drag)));
      const speed = sqrt(dot(v, v)).toVar();
      v.mulAssign(min(float(3).div(max(speed, 1e-4)), 1));
      return vec4(v.mul(this.clear.oneMinus()), 0, 1);
    })());

    // Pressure in red. Where more flows in than out it rises, and pushes back.
    const ease = draw(Fn(() => {
      const p = (x: number, y: number): Node => this.pressure.picture.sample(next(x, y)).r;
      const bunch = flow(next(1, 0)).x.sub(flow(next(-1, 0)).x).add(flow(next(0, 1)).y).sub(flow(next(0, -1)).y).mul(0.5).toVar();
      if (o.swell) bunch.subAssign(o.swell({ at: uv(), velocity: flow(uv()).xy, dye: this.dye.picture.sample(uv()) }).mul(cell));
      return vec4(p(1, 0).add(p(-1, 0)).add(p(0, 1)).add(p(0, -1)).sub(bunch).mul(0.25).clamp(-50, 50).mul(this.clear.oneMinus()), 0, 0, 1);
    })());

    const settle = draw(Fn(() => {
      const p = (x: number, y: number): Node => this.pressure.picture.sample(next(x, y)).r;
      const v = flow(uv()).xy.sub(vec2(p(1, 0).sub(p(-1, 0)), p(0, 1).sub(p(0, -1))).mul(0.5)).toVar();
      const edge = (x: Node): Node => smoothstep(0, cell.mul(3), x);
      const at = uv();
      v.mulAssign(vec2(edge(at.x).mul(edge(at.x.oneMinus())), edge(at.y.oneMinus()).mul(o.open ? 1 : edge(at.y))));
      return vec4(v, 0, 1);
    })());

    const carry = draw(Fn(() => {
      const at = uv();
      const velocity = flow(at).xy.toVar();
      const dye = this.dye.picture.sample(from(at)).mul(this.clear.oneMinus()).toVar();
      return vec4(o.paint({ at, velocity, dye }));
    })());
    this.quads = { move, ease, settle, carry };
  }

  step(renderer: WebGPURenderer): void {
    this.flow.advance(renderer, () => this.quads.move.render(renderer));
    for (let i = 0; i < this.o.sweeps; i++) this.pressure.advance(renderer, () => this.quads.ease.render(renderer));
    this.flow.advance(renderer, () => this.quads.settle.render(renderer));
    this.dye.advance(renderer, () => this.quads.carry.render(renderer));
    this.clear.value = 0;
  }

  /** Starts again from still, empty fluid. */
  restart(): void {
    this.clear.value = 1;
  }

  /** Only the proportion matters: a picture drawn finer or coarser leaves the fluid as it is. */
  resize(width: number, height: number): void {
    const shape = width / height;
    if (Math.abs(shape - this.shape) < 0.01) return;
    this.shape = shape;
    const fit = (f: Feedback, rows: number) => f.fit(Math.round(rows * shape), rows, rows);
    fit(this.flow, this.o.rows);
    fit(this.pressure, this.o.rows);
    fit(this.dye, this.o.dyeRows);
    this.cell.value = 1 / this.o.rows;
    this.restart();
  }

  dispose(): void {
    for (const f of [this.flow, this.dye, this.pressure]) f.dispose();
    for (const q of Object.values(this.quads)) (q.material as NodeMaterial).dispose();
  }
}
