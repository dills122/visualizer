// What must hold when the show runs for hours: scenes that come and go leave nothing behind in graphics memory, and
// choosing a scene halfway through a change goes on from what is on show.
import { checks, launch, serve } from './harness.mjs';

const { check, done } = checks();
const server = await serve();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 160, height: 90 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GL Driver Message (OpenGL, Performance')) errors.push(m.text()); });
await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
await page.goto(`${server.url}__blank`);

await page.evaluate(async () => {
  const [{ Stage }, { MusicTracker }, { SCENES }] = await Promise.all([
    import('/src/render/stage.ts'), import('/src/music/tracker.ts'), import('/src/scenes/index.ts'),
  ]);
  const { PALETTES } = await import('/src/render/palette.ts');
  const canvas = document.querySelector('canvas');
  const stage = await Stage.create(canvas, { forceWebGL: true, quality: 'low' });
  stage.resize(160, 90);
  const m = { ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 60, level: 0.6, bass: 0.5, mid: 0.5, high: 0.4, intensity: 0.5 };
  const small = new OffscreenCanvas(160, 90).getContext('2d', { willReadFrequently: true });
  const draw = () => {
    m.flow += m.dt;
    stage.render(m);
  };
  // A cold choice can take many frames. The old palette should last until its replacement actually starts.
  window.palettes = async () => {
    const started = [];
    stage.setScene('range', 0);
    draw();
    stage.setScene('nest', 1, () => started.push('nest'));
    stage.setScene('scope', 1, () => started.push('scope'));
    const waiting = started.length === 0;
    for (let i = 0; !started.length && i < 180; i++) {
      draw();
      await new Promise(requestAnimationFrame);
    }
    draw();
    return { waiting, started };
  };
  const look = () => {
    small.drawImage(canvas, 0, 0);
    return small.getImageData(0, 0, 160, 90).data;
  };
  const at = (progress) => {
    stage.blend.value = progress;
    stage.renderer.setRenderTarget(stage.mixed);
    stage.mixer.render(stage.renderer);
    stage.renderer.setRenderTarget(null);
    stage.grade.render();
    return look();
  };
  // Reuse the same two live textures at every progress value. This also
  // catches the mixer compiling both inputs into one binding on its first draw.
  window.ripple = () => {
    for (const name of ['scope', 'cascade']) {
      stage.setScene(name, 0);
      draw();
    }
    stage.setScene('scope', 1);
    for (let i = 0; i < 20; i++) draw();
    const middle = look();
    const start = at(0);
    const end = at(1);
    // Compare a patch around the nozzle and a patch above the advancing rim.
    const difference = (a, b, y) => {
      let sum = 0;
      for (let row = y - 5; row < y + 5; row++) {
        for (let i = (row * 160 + 70) * 4; i < (row * 160 + 90) * 4; i++) sum += Math.abs(a[i] - b[i]);
      }
      return sum / 800;
    };
    return [66, 24].map((y) => [difference(start, middle, y), difference(middle, end, y)]);
  };
  // Use black and white pictures to test the shape of each transition without
  // mistaking highlights in the live scenes or in the rim for the new scene.
  window.openings = (name) => {
    const next = name === 'range' ? 'scope' : 'range';
    for (const scene of [next, name]) {
      stage.setScene(scene, 0);
      draw();
    }
    stage.setScene(next, 1);
    draw();
    const { renderer, held } = stage;
    for (const [i, target] of held.entries()) {
      renderer.setRenderTarget(target);
      renderer.setClearColor(i ? 0xffffff : 0);
      renderer.clear();
    }
    renderer.setRenderTarget(null);
    renderer.setClearColor(0);
    // Measure the mask itself. Bloom from the previous picture lasts for the
    // frame and can spill across the gaps in the black and white test pattern.
    stage.glow.strength.value = 0;
    renderer.updateFrame(m.dt);
    stage.from.value = held[0].texture;
    stage.to.value = held[1].texture;
    stage.setPalette(PALETTES[0].stops.map(() => [0, 0, 0]));
    const sample = (pixels, radiusX) => {
      return Array.from({ length: 144 }, (_, i) => {
        const a = i * Math.PI / 72;
        const x = Math.floor(80 + radiusX * Math.cos(a));
        const y = Math.floor(45 + 36 * Math.sin(a));
        return pixels[(160 * y + x) * 4];
      });
    };
    const middle = at(0.48);
    const visible = sample(middle, 36).map((v) => v > 150);
    stage.uniforms.motion.value = 0.45;
    // The grade darkens the corners in UV space. Sample at a constant UV radius.
    const calm = sample(at(0.48), 36 * 160 / 90);
    stage.uniforms.motion.value = 1;
    stage.setPalette(PALETTES[0].stops);
    const lit = (x, y) => middle[(160 * y + x) * 4] > 150;
    const result = { low: Math.min(...calm), high: Math.max(...calm) };
    if (name === 'range') {
      const strips = Array.from({ length: 90 }, (_, y) => y > 0 && lit(30, y) && !lit(30, y - 1)).filter(Boolean).length;
      return { ...result, strips };
    }
    if (name === 'rails') {
      const centre = lit(80, 45);
      const sides = lit(105, 45) && lit(55, 45);
      const corners = lit(105, 70) || lit(55, 70);
      return { ...result, centre, sides, corners };
    }
    if (name === 'aurora') {
      // At this size the shoreline is 63 pixels down. Compare the sky with its reflection.
      const extent = (y) => Array.from({ length: 160 }, (_, x) => lit(x, y)).filter(Boolean).length;
      return { ...result, sky: extent(51), water: extent(74), left: lit(10, 45), right: lit(150, 45) };
    }
    return { ...result, count: visible.filter((on, i) => on && !visible.at(i - 1)).length };
  };
  /** Graphics memory in use once every scene has been on show again. */
  window.round = async () => {
    for (const { name } of SCENES) {
      stage.setScene(name, 0);
      for (let i = 0; i < 3; i++) draw();
      await new Promise((r) => setTimeout(r, 0));
    }
    const { geometries, textures, storageAttributes, total } = stage.renderer.info.memory;
    return { geometries, textures, storageAttributes, total };
  };
  /** How much each frame differs from the one before while `names` are chosen, each before the last has come in. */
  window.changes = (names) => {
    for (const name of [...names, names[0]]) { // a scene that is not ready would come in later
      stage.setScene(name, 0);
      draw();
    }
    for (let i = 0; i < 30; i++) draw();
    let last = look();
    const steps = [];
    for (const name of names.slice(1)) {
      stage.setScene(name, 1);
      for (let i = 0; i < 30; i++) {
        draw();
        const now = look();
        steps.push(now.reduce((sum, v, k) => sum + Math.abs(v - last[k]), 0) / now.length);
        last = now;
      }
    }
    return steps;
  };
});

const { waiting, started } = await page.evaluate(() => window.palettes());
check('only the last requested palette starts, after its scene is ready', waiting && started.join() === 'scope', started.join());
const [pool, sky] = await page.evaluate(() => window.ripple());
check('the ring reveals the next scene at the foot of the fountain first', pool[0] > pool[1] + 5, pool.join(', '));
check('the spray above the ring is still Cascade', sky[1] > sky[0] + 5, sky.join(', '));
for (const name of ['scope', 'frost', 'swarm', 'range', 'rails', 'aurora']) {
  const shape = await page.evaluate((scene) => window.openings(scene), name);
  const { low, high } = shape;
  if (name === 'range') {
    check('the sunset opens in separate strips', shape.strips >= 5, shape.strips);
  } else if (name === 'rails') {
    check('the gate opens across the track before its corners', shape.centre && shape.sides && !shape.corners, JSON.stringify(shape));
  } else if (name === 'aurora') {
    check('the curtain crosses from the left with its reflection', shape.left && !shape.right && Math.abs(shape.sky - shape.water) < 6, JSON.stringify(shape));
  } else {
    const expected = { scope: 2, frost: 6, swarm: 3 }[name];
    check(`${name} reveals the next scene in ${expected} directions`, shape.count === expected, shape.count);
  }
  check(`${name} uses an even crossfade with reduced motion`, high - low < 6 && low > 70 && high < 230, [low, high].join(', '));
}
const names = ['nest', 'scope', 'range', 'warp'];
const steps = await page.evaluate((all) => window.changes(all), names);
for (const [i, name] of names.slice(2).entries()) {
  const at = (i + 1) * 30; // the first frame after it was chosen
  const usual = Math.max(...steps.slice(at - 6, at));
  check(`choosing ${name} halfway through a change does not jump`, steps[at] < usual * 1.5 + 0.2, `the picture changed by ${steps[at].toFixed(2)}, and by ${usual.toFixed(2)} at most just before`);
}

const once = await page.evaluate(() => window.round());
const again = await page.evaluate(() => window.round());
for (const what of Object.keys(once)) check(`a second round of all scenes takes no more ${what === 'total' ? 'graphics memory' : what}`, again[what] <= once[what], `${once[what]}, then ${again[what]}`);
check('no errors', errors.length === 0, [...new Set(errors)].join('; ').slice(0, 500));
await browser.close();
await server.close();
done();
