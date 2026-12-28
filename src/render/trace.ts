import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, NodeMaterial, OrthographicCamera, Scene as Graph, type WebGPURenderer } from 'three/webgpu';
import { Fn, exp, float, instanceIndex, length, max, positionGeometry, select, square, varying, vec2, vec4 } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

export interface TraceOptions {
  uniforms: MusicUniforms;
  /** Steps along the line. */
  points: number;
  /** How many such lines. */
  copies?: number;
  /** Where the line is at `t`, 0..1. The view is 1 high and `aspect` wide, with its middle at 0. */
  place: (t: Node, copy: Node) => Node;
  /** Half the width of the bright core, in the same units. */
  width: (t: Node, copy: Node) => Node;
  light: (t: Node, copy: Node) => Node;
}

/** Glowing lines, the way an oscilloscope draws them. */
export class Trace {
  private readonly graph = new Graph();
  private readonly camera = new OrthographicCamera();
  private readonly material = new NodeMaterial();
  private readonly geometry: BufferGeometry;

  constructor({ uniforms: u, points, copies = 1, place, width, light }: TraceOptions) {
    this.geometry = strip(points);
    const t = positionGeometry.x;
    const side = positionGeometry.y;
    const copy = float(instanceIndex);
    const rows = u.resolution.y;

    const shape = Fn(() => {
      const step = 0.5 / points;
      const here = vec2(place(t, copy)).toVar();
      const along = vec2(place(t.add(step), copy)).sub(vec2(place(t.sub(step), copy))).toVar();
      const long = length(along).toVar();
      const across = select(long.greaterThan(1e-6), vec2(along.y.negate(), along.x).div(max(long, 1e-6)), vec2(0, 1));
      // Three times the core, for the glow around it; never so thin that it breaks up.
      const reach = max(float(width(t, copy)), float(0.8).div(rows)).mul(3);
      const p = here.add(across.mul(side).mul(reach));
      return vec4(p.x.div(u.aspect).mul(2), p.y.mul(2), 0, 1);
    });
    this.material.vertexNode = shape();
    const fine = max(float(width(t, copy)).mul(rows).div(0.8), 0).min(1); // a line thinner than a pixel is fainter instead
    // Where the line bunches up it lies over itself many times, and would burn a hole in the picture.
    const stride = length(vec2(place(t.add(0.5 / points), copy)).sub(vec2(place(t.sub(0.5 / points), copy))));
    const bunched = stride.div(max(float(width(t, copy)), float(0.8).div(rows))).mul(1.6).min(1);
    const colour = varying(light(t, copy).mul(fine).mul(bunched));
    const from = varying(side).mul(3);
    this.material.fragmentNode = vec4(colour.mul(exp(square(from).negate()).add(exp(from.abs().mul(-1.6)).mul(0.12)).sub(0.001).max(0)), 1);
    this.material.transparent = true;
    this.material.side = DoubleSide; // a line that doubles back shows its other face
    this.material.blending = AdditiveBlending;
    this.material.depthTest = this.material.depthWrite = false;

    const mesh = new Mesh(this.geometry, this.material);
    (mesh as unknown as { count: number }).count = copies;
    mesh.frustumCulled = false;
    this.graph.add(mesh);
  }

  /** Adds the lines to whatever is already in the current target. */
  draw(renderer: WebGPURenderer): void {
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.graph, this.camera);
    renderer.autoClear = clear;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A ribbon with `t` along it as x and -1..1 across it as y. */
function strip(points: number): BufferGeometry {
  const at: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= points; i++) {
    at.push(i / points, -1, 0, i / points, 1, 0);
    if (i < points) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setIndex(index);
  return g;
}
