// What must hold for flashes, whatever a scene draws and whatever plays: large areas are kept from flashing more than
// three times a second, and everything that may flash looks as if nobody watched over it.
import { ACROSS, DOWN, flashingArea, redFlashingArea } from './flashing.ts';
import { checks, launch, serve } from './harness.mjs';

const { check, done } = checks();
const server = await serve();
const browser = await launch();
const errors = [];
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 192, height: 108 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GL Driver Message (OpenGL, Performance')) errors.push(m.text()); });
  await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
  await page.goto(`${server.url}__blank`);
  return page;
};

/** The first four seconds of a made-up scene, as the light of every cell. */
const film = (page, name, guarded, backend) => page.evaluate(async ({ name, guarded, backend }) => {
  const [{ cellLight }, { Stage }, { MusicTracker }, { SCENES }, { DataTexture, FloatType, HalfFloatType, DataUtils, LinearFilter }] = await Promise.all([
    import('/tools/flashing.ts'), import('/src/render/stage.ts'), import('/src/music/tracker.ts'), import('/src/scenes/index.ts'), import('/@id/three/webgpu'),
  ]);
  const onOff = (t, hz) => ((t * hz) % 1 < 0.5 ? 0 : 1);
  const pictures = {
    strobe: (x, y, t) => Array(3).fill(0.03 + 2 * onOff(t, 5)),
    'fast strobe': (x, y, t) => Array(3).fill(0.03 + 2 * onOff(t, 10)),
    'checkered strobe': (x, y, t) => Array(3).fill(((Math.floor(x * 12) + Math.floor(y * 7)) % 2 === onOff(t, 5) ? 0.8 : 0.1)),
    'red strobe': (x, y, t) => [1.5 * onOff(t, 5), 0, 0],
    // Pure red that grows orange before it is cut off, so that it is not pure where it is reddest. Too dim to flash by its light.
    'red that grows hot': (x, y, t) => [[0.1, 0, 0], [0.2, 0.065, 0], [0, 0, 0], [0, 0, 0]][Math.floor((t * 5 % 1) * 4)],
    // White this bright may flicker, but not red.
    'glaring red': (x, y, t) => [onOff(t, 5) ? 30 : 2.2, 0, 0],
    'strobe in a corner': (x, y, t) => Array(3).fill(x < 0.5 && y < 0.5 ? 0.03 + 2 * onOff(t, 5) : 0.6),
    stutter: (x, y, t) => Array(3).fill((t * 3.7 + 0.5 + 0.4 * Math.sin(4 * t)) % 1 < 0.3 + 0.2 * Math.sin(7 * t) ? 0.7 : 0.1),
    'scattered strobe': (x, y, t) => Array(3).fill((Math.floor(x * 24) * 5 + Math.floor(y * 13) * 3) % 17 < 7 ? 0.1 + onOff(t, 4) : 0.2),
    'drum and bass': (x, y, t) => Array(3).fill(0.1 + 1.2 * Math.exp(-9 * ((t * 174 / 60) % 1))),
    beat: (x, y, t) => Array(3).fill(0.1 + 1.6 * Math.exp(-5 * ((t * 128 / 60) % 1))),
    // Three flashes all over in a second, which are allowed, and after them only small things move.
    'three flashes and a spark': (x, y, t) => Array(3).fill(x > 0.48 && x < 0.52 && y > 0.46 && y < 0.54 ? 0.1 + 0.7 * onOff(t, 6) : 0.2 + 0.6 * (t % 2 < 0.9 ? onOff(t % 2, 3.5) : 0)),
    sparks: (x, y, t) => Array(3).fill((Math.floor(x * 24) * 5 + Math.floor(y * 13) * 3) % 17 === 0 ? 0.1 + onOff(t + x, 9) : 0.2),
    // A steady red whose hue wavers round the point where red counts as pure. Its light and its redness hardly change.
    'wavering red': (x, y, t) => [0.6, 0.6 * (0.17 + 0.05 * (onOff(t, 5) * 2 - 1)), 0.6 * 0.17],
    'slow swell': (x, y, t) => Array(3).fill(0.4 + 0.38 * Math.sin(6.283 * (0.3 * t + x))),
  };
  const [w, h] = [96, 54];
  const data = new Uint16Array(w * h * 4).fill(DataUtils.toHalfFloat(1));
  const output = new DataTexture(data, w, h, undefined, HalfFloatType);
  output.magFilter = output.minFilter = LinearFilter;
  let now = 0;
  const scene = { name, output, resize() {}, dispose() {}, update() {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) pictures[name]((i + 0.5) / w, (j + 0.5) / h, now).forEach((v, c) => { data[(j * w + i) * 4 + c] = DataUtils.toHalfFloat(v); });
    output.needsUpdate = true;
  } };
  const listing = { name, group: 'Matter', make: () => scene };
  SCENES.push(listing);
  const canvas = document.querySelector('canvas').cloneNode();
  document.body.replaceChildren(canvas);
  const stage = await Stage.create(canvas, { forceWebGL: backend === 'webgl', quality: 'low', guarded });
  stage.resize(192, 108);
  stage.setScene(name, 0);
  const m = { ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 30 };
  const whole = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true });
  const light = [];
  for (let k = 0; k < 4 * 30; k++) {
    now = k / 30;
    stage.render({ ...m, time: now });
    whole.drawImage(canvas, 0, 0);
    light.push([now, cellLight(whole.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)]);
    if (k % 10 === 0) await new Promise((f) => setTimeout(f, 0));
  }
  SCENES.splice(SCENES.indexOf(listing), 1);
  return light;
}, { name, guarded, backend });

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const flashes = (f) => flashingArea(f.map(([t, cells]) => [t, cells.map(luminance)]));
const percent = (x) => `${Math.round(x * 100)}%`;
/** The largest difference between two films in any cell that `counts`. */
const apart = (a, b, counts = () => true) => Math.max(...a.map(([, cells], k) => Math.max(...cells.map((c, i) => (counts(i % ACROSS, Math.floor(i / ACROSS)) ? Math.abs(luminance(c) - luminance(b[k][1][i])) : 0)))));
/** How much light a film gives on average, in its last three seconds. */
const brightness = (f) => { const late = f.slice(30).flatMap(([, cells]) => cells.map(luminance)); return late.reduce((a, b) => a + b, 0) / late.length; };

const [, , only = '', one = ''] = process.argv; // webgpu or webgl alone, and one scene, if wanted
await Promise.all(['webgpu', 'webgl'].filter((b) => b.includes(only)).map(async (backend) => {
  const both = async (name) => {
    const page = await open(); // a page for all would lose its oldest pictures after sixteen
    const films = [await film(page, name, false, backend), await film(page, name, true, backend)];
    await page.close();
    return films;
  };
  for (const [name, measure] of [['strobe', flashes], ['fast strobe', flashes], ['checkered strobe', flashes], ['red strobe', redFlashingArea], ['red that grows hot', redFlashingArea], ['glaring red', redFlashingArea], ['stutter', flashes], ['scattered strobe', flashes], ['strobe in a corner', flashes]].filter(([name]) => name.includes(one))) {
    const [free, guarded] = await both(name);
    const [before, after] = [measure(free), measure(guarded)];
    check(`${backend}: a ${name} is held back`, before > 0.3 && after < 0.2, `${percent(before)} of the view flashes unguarded, ${percent(after)} guarded`);
    const kept = brightness(guarded) / brightness(free);
    check(`${backend}: and does not go dark`, kept > 0.6, `${percent(kept)} of the light is left`);
    if (name.endsWith('corner')) {
      const far = apart(free, guarded, (x, y) => x > ACROSS * 0.8 || y > DOWN * 0.85);
      // The strobe's own glow flickers that much there, and lingers with it.
      check(`${backend}: the rest of the picture stays as it is`, far < 0.1, `up to ${far.toFixed(3)} apart`);
    }
  }
  for (const name of ['beat', 'drum and bass', 'three flashes and a spark', 'sparks', 'wavering red', 'slow swell'].filter((name) => name.includes(one))) {
    const [free, guarded] = await both(name);
    const [difference, before] = [apart(free, guarded), flashes(free)];
    check(`${backend}: ${name} left alone`, difference < 0.02 && before < 0.15, `up to ${difference.toFixed(3)} apart, ${percent(before)} of the view flashes`);
  }
}));
check('no page errors', errors.length === 0, [...new Set(errors)].join('; ').slice(0, 600));
await browser.close();
await server.close();
done();
