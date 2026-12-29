// Headless installed Chrome. With no --scene, measure every registered scene.
//   node tools/bench.mjs --scene swarm,range --backend webgpu --quality high --size 1920x1080 --warmup 60 --frames 180 > bench.json
// --transitions measures every ordered pair in the list. --frames sets the blend duration at 60 steps/s.
//   node tools/bench.mjs --transitions --scene aurora,lava,mercury --frames 72
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { serve } from './harness.mjs';

const { values: o } = parseArgs({ options: {
  scene: { type: 'string', default: 'all' }, backend: { type: 'string', default: 'webgpu' },
  quality: { type: 'string' }, size: { type: 'string', default: '1920x1080' },
  warmup: { type: 'string', default: '60' }, frames: { type: 'string' }, transitions: { type: 'boolean' },
} });
const [width, height] = o.size.split('x').map(Number);
const warmup = Number(o.warmup);
const frames = Number(o.frames ?? (o.transitions ? 72 : 180));
let scenes = [...new Set(o.scene.split(',').map((name) => name.trim()))];
if (o.transitions && (scenes.length < 2 || scenes.includes('all') || scenes.includes(''))) {
  throw new Error('--transitions needs at least two distinct names in --scene, e.g. aurora,lava');
}
const quality = o.quality ?? (o.backend === 'webgpu' ? 'high' : 'low');
if (!['webgpu', 'webgl'].includes(o.backend)) throw new Error('--backend must be webgpu or webgl');
if (!['high', 'low'].includes(quality)) throw new Error('--quality must be high or low');
if (!/^\d+x\d+$/.test(o.size) || ![width, height].every((n) => Number.isSafeInteger(n) && n >= 2)) {
  throw new Error('--size must be WIDTHxHEIGHT, at least 2x2');
}
if (!Number.isSafeInteger(warmup) || warmup < 0 || !Number.isSafeInteger(frames) || frames < 1) {
  throw new Error('Use whole numbers with --warmup >= 0 and --frames >= 1');
}

const config = { backend: o.backend, quality, width, height, warmup, frames, budgetMs: 16.7, bpm: 124, stepsPerSecond: 60 };
if (o.transitions) config.blendSeconds = frames / config.stepsPerSecond;
const report = {
  config, results: [],
  method: 'Headless, unpaced render + completion wait. Excludes UI, analysis and presentation. This does not measure live FPS. '
    + (o.transitions ? 'Prepared transitions. First is included in the blend. Each frame advances the blend and palette by 1/frames. '
      : 'First includes setScene and precedes warmup. ') + 'WebGL includes a 1px readback.',
};

// Runs entirely in the page. Advance the same synthetic groove independently of rendering speed.
async function measure({ scene, to, config: c }) {
  const [{ Stage }, { Analyzer }, { MusicTracker }, { PALETTES, blendPalettes }, { RATE, fourOnFloor }] = await Promise.all([
    import('/src/render/stage.ts'), import('/src/audio/analyzer.ts'), import('/src/music/tracker.ts'),
    import('/src/render/palette.ts'), import('/test/signals.ts'),
  ]);
  const tracker = new MusicTracker({ reducedMotion: false });
  const dt = 1 / c.stepsPerSecond;
  tracker.add(new Analyzer(RATE).push(fourOnFloor(c.bpm, 1 + (c.warmup + c.frames) * dt)));
  let lost;
  const stage = await Stage.create(document.querySelector('canvas'), {
    forceWebGL: c.backend === 'webgl', quality: c.quality, onLost: (e) => { lost = e; },
  });
  stage.resize(c.width, c.height);
  stage.setPalette(PALETTES[0].stops);

  const { device, gl } = stage.renderer.backend;
  const info = device?.adapterInfo;
  const debug = gl?.getExtension('WEBGL_debug_renderer_info');
  const adapter = gl ? gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
    : [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(' ');
  const software = info?.isFallbackAdapter === true || /swiftshader|llvmpipe|softpipe|software|basic render driver|lavapipe/i.test(adapter);
  const identified = adapter && adapter !== 'WebKit WebGL';
  const pixel = new Uint8Array(4);
  const samples = [];
  const submitted = [];
  let firstMs;
  for (let i = 0; i <= c.warmup + c.frames; i++) {
    const music = tracker.update(i * dt, dt);
    if (!i && to) {
      stage.setScene(scene, 0);
      stage.prepare(to, music);
      // Wait without advancing the simulated cue. The next render completes the rehearsal.
      while (stage.rehearsal && !stage.rehearsal.over) await new Promise(requestAnimationFrame);
    }
    const start = performance.now();
    if (!i && !to) stage.setScene(scene, 0);
    if (to && i > c.warmup) {
      if (i === c.warmup + 1) {
        if (!stage.isReady(to)) throw new Error(`Failed to prepare ${to}`);
        stage.setScene(to, c.blendSeconds);
      }
      stage.setPalette(blendPalettes(PALETTES[0], PALETTES[1], (i - c.warmup) / c.frames));
    }
    stage.render(music);
    const submittedAt = to ? performance.now() : 0;
    if (device) await device.queue.onSubmittedWorkDone();
    else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const ms = Math.round((performance.now() - start) * 1000) / 1000;
    if (lost) throw lost;
    if (i === (to ? c.warmup + 1 : 0)) firstMs = ms;
    if (i > c.warmup) {
      samples.push(ms);
      if (to) submitted.push(submittedAt - start);
    }
  }
  if (gl && (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)) throw new Error('WebGL context lost or draw failed');

  const median = (values) => {
    const middle = Math.floor(values.length / 2);
    return Number(((values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2).toFixed(3));
  };
  samples.sort((a, b) => a - b);
  submitted.sort((a, b) => a - b);
  return {
    backend: stage.backend, fallback: stage.backend !== c.backend,
    adapter: adapter || 'unknown', software: identified || software ? software : null,
    barrier: device ? 'queue.onSubmittedWorkDone' : 'readPixels',
    firstMs, medianMs: median(samples), ...(to && { submitMedianMs: median(submitted) }),
    p95Ms: samples[Math.ceil(c.frames * 0.95) - 1], missed: samples.filter((ms) => ms > c.budgetMs).length,
  };
}

let server, browser;
try {
  server = await serve();
  browser = await chromium.launch({ channel: 'chrome' });
  report.chrome = browser.version();
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,"><canvas></canvas>' }));
  const blank = `${server.url}__blank`;
  if (o.scene === 'all') {
    const page = await context.newPage();
    await page.goto(blank);
    scenes = await page.evaluate(async () => (await import('/src/scenes/index.ts')).SCENES.map((s) => s.name));
    await page.close();
  }

  // A new page per scene keeps stage resources and errors isolated.
  const cases = scenes.flatMap((scene) => o.transitions
    ? scenes.filter((to) => to !== scene).map((to) => ({ scene, to })) : [{ scene }]);
  for (const test of cases) {
    const scene = test.to ? `${test.scene} → ${test.to}` : test.scene;
    const page = await context.newPage();
    const errors = new Set();
    page.on('pageerror', (e) => errors.add(e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('Could not prepare ')) errors.add(m.text()); });
    const timeout = setTimeout(() => page.close({ reason: 'Scene timed out' }).catch(() => {}), 60000 + (warmup + frames) * 1000);
    try {
      await page.goto(blank);
      const result = await page.evaluate(measure, { ...test, config });
      if (errors.size) throw new Error([...errors].join('\n'));
      if (result.fallback) console.error(`${scene}: fell back to ${result.backend}`);
      if (result.software !== false) console.error(`${scene}: ${result.software ? 'software rendering' : 'unknown adapter'}`);
      report.results.push({ ...test, ...result });
    } catch (e) {
      report.results.push({ ...test, error: e.message });
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
      await page.close();
    }
  }
} catch (e) {
  report.error = e.message;
  process.exitCode = 1;
} finally {
  await Promise.all([browser?.close(), server?.close()]);
  console.log(JSON.stringify(report, null, 2));
}
