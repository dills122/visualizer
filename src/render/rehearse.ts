import type { Camera, Material, Object3D, RenderTarget, WebGPURenderer } from 'three/webgpu';

const nextFrame = (): Promise<unknown> => new Promise((resolve) => { requestAnimationFrame(resolve); });

/**
 * Runs `play` with a stand-in for the renderer that draws nothing, then builds the shaders for all it would have
 * drawn, in the background and at most one a frame. Building them on first use would freeze the picture.
 */
export async function rehearse(renderer: WebGPURenderer, play: (standIn: WebGPURenderer) => void, frame = nextFrame): Promise<void> {
  const work: (() => Promise<unknown>)[] = [];
  const seen = new Set<unknown>();
  const once = (thing: unknown, build: () => Promise<unknown>) => {
    if (seen.has(thing)) return;
    seen.add(thing);
    work.push(build);
  };
  let target: RenderTarget | null = null;
  const own: Record<string | symbol, unknown> = {
    setRenderTarget: (t: RenderTarget | null) => { target = t; },
    getRenderTarget: () => target,
    compute: (node: Parameters<WebGPURenderer['compute']>[0]) => once(node, () => renderer.compileComputeAsync(node as never)),
    render: (what: Object3D, camera: Camera) => {
      const into = target;
      // A full-screen quad lends its material a vertex shader only while it is drawn.
      const material = (what as { material?: Material & { vertexNode?: unknown } }).material;
      const vertex = material?.vertexNode;
      once(what, () => {
        const before = renderer.getRenderTarget();
        const usual = material?.vertexNode;
        renderer.setRenderTarget(into);
        if (material) material.vertexNode = vertex;
        try {
          return renderer.compileAsync(what, camera);
        } finally {
          if (material) material.vertexNode = usual;
          renderer.setRenderTarget(before);
        }
      });
    },
  };
  play(new Proxy(renderer, {
    get(real, key) {
      if (key in own) return own[key];
      const value = Reflect.get(real, key, real) as unknown;
      return typeof value === 'function' ? value.bind(real) : value;
    },
    set(_, key, value) { // meant for drawing that is not going to happen
      own[key] = value;
      return true;
    },
  }));

  const building: Promise<unknown>[] = [];
  for (const build of work) {
    await frame();
    building.push(build());
  }
  await Promise.all(building);
}
