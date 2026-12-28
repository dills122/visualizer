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
  const canvas = document.querySelector('canvas');
  const stage = await Stage.create(canvas, { forceWebGL: true, quality: 'low' });
  stage.resize(160, 90);
  const m = { ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 60, level: 0.6, bass: 0.5, mid: 0.5, high: 0.4, intensity: 0.5 };
  const small = new OffscreenCanvas(160, 90).getContext('2d', { willReadFrequently: true });
  const draw = () => {
    m.flow += m.dt;
    stage.render(m);
  };
  const look = () => {
    small.drawImage(canvas, 0, 0);
    return small.getImageData(0, 0, 160, 90).data;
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
