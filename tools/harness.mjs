// Shared by the browser checks: a dev server, a browser with WebGPU, and synthetic audio files.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import * as signals from '../test/signals.ts';

// Unlike import, require also finds a copy installed for the whole machine.
const { chromium } = createRequire(import.meta.url)('playwright');

/** With `right`, `samples` are the left side. */
export function wav(samples, rate = signals.RATE, right = null) {
  const sides = right ? [samples, right] : [samples];
  const step = sides.length * 2;
  const size = samples.length * step;
  const b = Buffer.alloc(44 + size);
  b.write('RIFF', 0); b.writeUInt32LE(36 + size, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(sides.length, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * step, 28); b.writeUInt16LE(step, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(size, 40);
  sides.forEach((side, s) => {
    for (let i = 0; i < side.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, side[i])) * 32767), 44 + i * step + s * 2);
  });
  return b;
}

const cache = new Map();
const make = {
  'house.wav': () => signals.fourOnFloor(124, 40),
  'song.wav': () => signals.songWithDrop(128).samples,
  'strobe.wav': () => signals.fourOnFloor(180, 30),
  /** A high note on the left, a low one on the right. */
  'sides.wav': () => [signals.sine(2000, 8, 0.4), signals.sine(300, 8, 0.4)],
};

/**
 * `coarse` draws a sixteenth of the pixels, for checks of all but the picture: without a graphics card, it holds up the
 * page. GitHub's machines take half a minute to build some scenes, so there one light scene goes by all their names.
 */
export async function serve({ coarse = false } = {}) {
  const server = await createServer({
    logLevel: 'error',
    server: { port: 0, host: '127.0.0.1' },
    plugins: [{
      name: 'test-audio',
      enforce: 'pre',
      transform(_, id) {
        if (!coarse || !process.env.CI) return null;
        if (id.endsWith('src/scenes/swarm.ts')) return `
          import { createScope } from './scope';
          export const createSwarm = (ctx) => Object.defineProperty(createScope(ctx), 'name', { value: 'swarm' });
        `;
        if (!id.endsWith('src/scenes/factories.ts')) return null;
        return `
          import { SCENES } from './index';
          import { createScope } from './scope';
          export const FACTORIES = new Map(SCENES.map(({ name }) =>
            [name, (ctx) => Object.defineProperty(createScope(ctx), 'name', { value: name })]));
        `;
      },
      transformIndexHtml: () => (coarse ? [{ tag: 'script', injectTo: 'head-prepend', children: `Object.defineProperty(window, 'devicePixelRatio', { value: 0.25 })` }] : []),
      configureServer: (s) => { s.middlewares.use('/__test/', (req, res, next) => {
        const name = req.url.slice(1).split('?')[0];
        if (!make[name]) return next();
        if (!cache.has(name)) {
          const [left, right] = [make[name]()].flatMap((sound) => (Array.isArray(sound) ? sound : [sound]));
          cache.set(name, wav(left, signals.RATE, right));
        }
        const body = cache.get(name);
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        const from = range ? Number(range[1]) : 0;
        const to = range?.[2] ? Number(range[2]) : body.length - 1;
        res.writeHead(range ? 206 : 200, {
          'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': to - from + 1,
          ...(range && { 'content-range': `bytes ${from}-${to}/${body.length}` }),
        });
        res.end(body.subarray(from, to + 1));
      }); },
    }],
  });
  await server.listen();
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}

/**
 * `strict` keeps the browser's rule that sound may only start from a click. `shares` is the title of the tab to
 * pick whenever a page asks to share one, which takes the full browser: the lighter one cannot share. `microphone` is a
 * WAV file that pretended microphones hear, over and over.
 */
export const launch = ({ strict = false, shares = '', microphone = '' } = {}) => chromium.launch({
  ...(shares && { channel: 'chromium', ignoreDefaultArgs: ['--mute-audio'] }),
  // Without the Vulkan flags, software WebGPU crashes when it presents to a canvas.
  args: [
    '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan',
    '--use-vulkan=swiftshader', '--use-angle=swiftshader', ...(strict ? [] : ['--autoplay-policy=no-user-gesture-required']),
    ...(shares ? [`--auto-select-tab-capture-source-by-title=${shares}`] : []),
    ...(microphone ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${microphone}`] : []),
  ],
});

/** Records failures by name and exits non-zero if there were any. */
export function checks() {
  let failed = 0;
  return {
    check(name, ok, detail = '') {
      if (!ok) failed++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`);
    },
    done() { if (failed) { console.log(`${failed} failed`); process.exitCode = 1; } else console.log('all passed'); },
  };
}
