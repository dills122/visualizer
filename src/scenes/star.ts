import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, NodeMaterial, OrthographicCamera, Scene as Graph, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, attribute, cos, exp, float, max, min, positionGeometry, sin, uniform, varying, vec3, vec4 } from '../render/tsl';
import type { Node } from '../render/tsl';
import type { MusicUniforms } from '../render/uniforms';
import { SPIKES } from './layers';

const EYE = 3.2;
const CORE = 0.26;

/** A star of glass pyramids that turns in space. Each is as long as its own pitch is loud. */
export class Star {
  readonly yaw = uniform(0);
  readonly tilt = uniform(0);
  /** How far all of them are thrown out at once. */
  readonly flare = uniform(0);
  readonly strength = uniform(0);
  private readonly graph = new Graph();
  private readonly camera = new OrthographicCamera();
  private readonly material = new NodeMaterial();
  private readonly geometry = pyramids();

  constructor(u: MusicUniforms, colour: (at: Node) => Node, slide: Node) {
    const which = attribute('which', 'float');
    const tip = attribute('tip', 'float');
    this.material.vertexNode = Fn(() => {
      const long = u.heardSoftly(which.mul(0.8), 0).mul(0.75).add(0.14).add(this.flare);
      const p = positionGeometry.mul(CORE).add(attribute('way', 'vec3').mul(tip.mul(long).add(tip.mul(CORE)))).toVar();
      const x = p.x.mul(cos(this.yaw)).add(p.z.mul(sin(this.yaw)));
      const z = p.z.mul(cos(this.yaw)).sub(p.x.mul(sin(this.yaw)));
      const y = p.y.mul(cos(this.tilt)).sub(z.mul(sin(this.tilt)));
      const near = z.mul(cos(this.tilt)).add(p.y.mul(sin(this.tilt)));
      const seen = float(EYE * 1.12).div(max(float(EYE).sub(near), 0.5));
      return vec4(x.mul(seen).div(u.aspect), y.mul(seen), 0, 1);
    })();
    const near = varying(attribute('corner', 'vec3'));
    const up = varying(tip);
    const edge = min(near.x, min(near.y, near.z));
    // Bright along the edges, with soft bands of light that climb toward the tip.
    const face = sin(up.mul(17).sub(slide)).mul(0.5).add(0.5).mul(0.22).add(0.1);
    const light = exp(edge.mul(-26)).mul(0.85).add(face.mul(up.mul(0.7).add(0.3)));
    this.material.fragmentNode = vec4(vec3(colour(varying(which).add(up.mul(0.18)))).mul(light).mul(this.strength).mul(abs(up.sub(1)).mul(0.5).add(0.5)), 1);
    this.material.transparent = true;
    this.material.side = DoubleSide;
    this.material.blending = AdditiveBlending;
    this.material.depthTest = this.material.depthWrite = false;
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.graph.add(mesh);
  }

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

/** Three sides for every spike. `position` is the foot, `way` where the tip points, and `corner` is 1 in a place of its own for each corner, to find the edges. */
function pyramids(): BufferGeometry {
  const lists = { position: [] as number[], way: [] as number[], which: [] as number[], tip: [] as number[], corner: [] as number[] };
  SPIKES.forEach((d, n) => {
    const off = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const side = cross(d, off);
    const long = Math.hypot(...side);
    const s = side.map((v) => v / long);
    const t = cross(d, s);
    const foot = (k: number) => {
      const a = (k * Math.PI * 2) / 3;
      return d.map((v, i) => v + (s[i] * Math.cos(a) + t[i] * Math.sin(a)) * 0.52);
    };
    for (let k = 0; k < 3; k++) {
      [foot(k), foot(k + 1), [0, 0, 0]].forEach((p, at) => {
        lists.position.push(...p);
        lists.way.push(...d);
        lists.which.push(n / SPIKES.length);
        lists.tip.push(at === 2 ? 1 : 0);
        lists.corner.push(...[0, 1, 2].map((i) => Number(i === at)));
      });
    }
  });
  const g = new BufferGeometry();
  const size = { position: 3, way: 3, which: 1, tip: 1, corner: 3 };
  for (const [name, list] of Object.entries(lists)) g.setAttribute(name, new Float32BufferAttribute(list, size[name as keyof typeof size]));
  return g;
}
