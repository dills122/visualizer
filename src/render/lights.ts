import { AdditiveBlending, Mesh, NodeMaterial, OrthographicCamera, PlaneGeometry, Scene as Graph, type WebGPURenderer } from 'three/webgpu';
import { Fn, dot, exp, float, instanceIndex, max, positionGeometry, varying, vec2, vec3, vec4 } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

export interface LightsOptions {
  uniforms: MusicUniforms;
  count: number;
  /** Where light `i` is, in the measure of a `Trace`: the view is 1 high and `aspect` wide, with its middle at 0. The third number is how large. */
  place: (i: Node) => Node;
  light: (i: Node) => Node;
}

/** Many small round lights, added to whatever is there. */
export class Lights {
  private readonly graph = new Graph();
  private readonly camera = new OrthographicCamera();
  private readonly material = new NodeMaterial();
  private readonly geometry = new PlaneGeometry(2, 2);

  constructor({ uniforms: u, count, place, light }: LightsOptions) {
    const i = float(instanceIndex);
    const corner = positionGeometry.xy;
    const least = float(1.2).div(u.resolution.y);
    const spot = varying(vec3(0));
    this.material.vertexNode = Fn(() => {
      const at = vec3(place(i)).toVar();
      const size = max(at.z, least);
      // One that would be smaller than a pixel is fainter instead.
      spot.assign(vec3(light(i)).mul(at.z.div(size).min(1)));
      const p = at.xy.add(corner.mul(size).mul(2));
      return vec4(p.x.div(u.aspect).mul(2), p.y.mul(2), 0, 1);
    })();
    const across = varying(vec2(corner));
    this.material.fragmentNode = vec4(spot.mul(exp(dot(across, across).mul(-5)).sub(0.007).max(0)), 1);
    this.material.transparent = true;
    this.material.blending = AdditiveBlending;
    this.material.depthTest = this.material.depthWrite = false;
    const mesh = new Mesh(this.geometry, this.material);
    (mesh as unknown as { count: number }).count = count;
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
