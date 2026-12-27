# Music Visualizer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser page that plays bundled electronic tracks and fills the screen with four blending, music-driven scenes.

**Architecture:** A pure `Analyzer` turns samples into timestamped feature frames. It runs in an AudioWorklet when live and in a plain loop when offline, so tests and screenshots use the same code as playback. `MusicTracker` reads those frames at the time the listener *hears* them and exposes one `MusicState` per rendered frame. Scenes see only `MusicState`, render to their own HDR target, and a compositor blends and grades them.

**Tech Stack:** TypeScript, Vite, three.js 0.188 (`three/webgpu`, `three/tsl`), Vitest, the preinstalled Playwright and Chromium.

**Spec:** `docs/superpowers/specs/2026-12-27-music-visualizer-design.md`

## Global Constraints

- WebGPU first, WebGL 2 fallback, from one TSL codebase. `?backend=webgl` forces the fallback.
- No storage textures and no compute writes outside a particle's own index: the WebGL fallback supports neither.
- Runtime dependencies: `three` and self-hosted fonts only. No essentia.js (AGPL).
- Tracks are CC0 or CC BY only, bundled, each with artist, title, license and source link.
- No more than three full-screen flashes per second. `prefers-reduced-motion` lowers flash and camera movement further.
- Scenes must never import from `src/audio/`; they receive `MusicState`.

## Review Focus

1. Seeking or changing track mid-song: the beat re-locks, and no false drop fires. (Task 3)
2. Silence, pause, and very quiet input: features settle to zero, never NaN, never amplified noise. (Task 1)
3. Returning to a hidden tab: one large time step must not explode a simulation or fire a burst of beats. (Task 4)
4. Bluetooth headphones: visuals follow what is heard, including where `outputLatency` is undefined. (Task 4)
5. Beatless ambient music: confidence stays low and no phantom beats pulse. (Task 2)

## File Structure

| Path | Responsibility |
|---|---|
| `src/audio/types.ts` | `FeatureFrame`, `BeatGrid`, `SPECTRUM_BINS` |
| `src/audio/fft.ts` | Real FFT magnitudes |
| `src/audio/bands.ts` | Log spectrum, bass/mid/high, adaptive normalisation |
| `src/audio/tempo.ts` | Onset envelope to `BeatGrid` |
| `src/audio/sections.ts` | Intensity, breakdowns, drops |
| `src/audio/analyzer.ts` | Combines the above per hop |
| `src/audio/analyzer.worklet.ts`, `src/audio/player.ts` | Live playback and analysis |
| `src/music/tracker.ts`, `src/music/flash.ts` | `MusicState` at heard time, flash limit |
| `src/render/stage.ts` | Renderer, compositor, post-processing |
| `src/render/uniforms.ts`, `src/render/palette.ts`, `src/render/noise.ts` | Shared shader inputs and helpers |
| `src/render/quality.ts` | Resolution scaling from frame time |
| `src/scenes/{ink,swarm,dahlia,passage}.ts` | One scene each |
| `src/director.ts` | Which scene and palette, and when |
| `src/ui/` | Track list, controls, credits |
| `src/tracks.ts`, `public/tracks/` | Track manifest and audio |
| `test/signals.ts` | Synthetic audio with known tempo and structure |
| `tools/shoot.mjs` | Deterministic screenshots and flash measurement |

---

### Task 1: Spectrum features

**Files:** Create project config, `src/audio/{types,fft,bands,analyzer}.ts`, `test/signals.ts`; Test `test/bands.test.ts`

**Interfaces — Produces:**

```ts
const SPECTRUM_BINS = 64
interface BeatGrid { anchor: number; period: number; confidence: number } // s, s/beat, 0..1
interface FeatureFrame {
  time: number            // stream time of the newest sample, seconds
  level: number; bass: number; mid: number; high: number   // 0..1, normalised
  kick: number; hat: number                                // onset strength, 0 when none
  spectrum: Float32Array                                   // SPECTRUM_BINS, 0..1, log-spaced 30 Hz–16 kHz
  beat: BeatGrid; intensity: number; drop: boolean
}
class Analyzer { constructor(sampleRate: number, startTime?: number); push(mono: Float32Array): FeatureFrame[]; reset(startTime: number): void }
// test/signals.ts, all mono at 44100 Hz
sine(hz, seconds, gain?); fourOnFloor(bpm, seconds, opts?); breakbeat(bpm, seconds); pad(seconds); songWithDrop(bpm): { samples, dropAt }
```

Window 2048, hop 512, Hann. Bands: bass 30–150 Hz, mid 150–2500 Hz, high 2.5–16 kHz. Normalise by a running peak with a 12 s release and an absolute floor of −60 dBFS.

- [ ] Write failing tests: a 60 Hz sine gives `bass > 0.8` and `high < 0.1`; an 8 kHz sine the reverse; the same track at gain 1.0 and 0.1 gives mean `level` within 0.05 after 3 s; silence, and noise at −80 dBFS, give every feature `< 0.02` and finite; 1 s after a track stops, `level < 0.02`; pushing in blocks of 128 or 4096 gives identical frames.
- [ ] Run `npx vitest run test/bands.test.ts`: fails, modules missing.
- [ ] Implement; rerun: passes. Commit.

### Task 2: Tempo and beat grid

**Files:** Create `src/audio/tempo.ts`; Modify `src/audio/analyzer.ts`; Test `test/tempo.test.ts`

**Interfaces — Produces:** `class TempoTracker { constructor(hopRate: number); push(onset: number, time: number): BeatGrid; reset(): void }`

Autocorrelate the last 8 s of onset envelope twice a second; score each lag by a four-harmonic comb and a log-normal prior centred on 125 BPM; refine the peak by parabolic interpolation. Fit phase against a pulse train, then ease `anchor` and `period` toward the fit so the grid never jumps while locked.

- [ ] Write failing tests: `fourOnFloor` at 80, 100, 124, 140, 174 and 180 BPM is within 2% after 8 s with `confidence > 0.5`; `breakbeat(174)` is within 2% of 174 or 87; grid beats land within 25 ms of true kicks; `pad` and white noise keep `confidence < 0.3`; a change from 124 to 140 BPM re-locks within 10 s.
- [ ] Run: fails. Implement. Run: passes. Commit.

### Task 3: Breakdowns and drops

**Files:** Create `src/audio/sections.ts`; Modify `src/audio/analyzer.ts`; Test `test/sections.test.ts`

**Interfaces — Produces:** `class SectionTracker { push(bassRaw: number, levelRaw: number, time: number): { intensity: number; drop: boolean }; reset(): void }`

Intensity compares a 1.5 s average with the range seen over the last 45 s. A drop is bass returning to the top of that range after at least 4 s near the bottom of it, no more than once per 15 s.

- [ ] Write failing tests: `songWithDrop(128)` fires exactly one drop, within 1 s of `dropAt`; mean intensity is below 0.4 in the breakdown and above 0.7 after the drop; steady `fourOnFloor` fires none in 60 s; `reset()` mid-song, then 30 s of steady beat, fires none, and tempo re-locks within 8 s.
- [ ] Run: fails. Implement. Run: passes. Commit.

### Task 4: Music state

**Files:** Create `src/music/{tracker,flash}.ts`; Test `test/tracker.test.ts`

**Interfaces — Produces:**

```ts
interface MusicState {
  time: number; dt: number                       // dt clamped to 1/20 s
  level: number; bass: number; mid: number; high: number  // smoothed, fast attack, slow release
  kick: number; hat: number                      // envelopes: 1 at the hit, decaying
  beatPulse: number; beatPhase: number; beatCount: number; bpm: number; locked: boolean
  flow: number                                   // accumulated motion, faster when the music is bigger
  intensity: number; drop: number                // drop: 1 at the drop, decaying over about 4 s
  flash: number                                  // the only signal allowed to change whole-frame brightness
  spectrum: Float32Array
}
class MusicTracker { constructor(opts: { reducedMotion: boolean }); add(frames: FeatureFrame[]): void; update(heardTime: number, dt: number): MusicState; reset(): void }
function heardTime(ctx: Pick<AudioContext, 'currentTime' | 'baseLatency'> & { outputLatency?: number }): number
class FlashLimiter { constructor(maxPerSecond?: number); trigger(amount: number, time: number): number }
```

`beatPulse` comes from the grid when `confidence > 0.4`, otherwise from kicks.

- [ ] Write failing tests: a kick stamped at 1.0 s shows in `kick` only once `heardTime` reaches 1.0; on a locked grid with one kick removed, `beatPulse` still peaks on that beat; `update` with `dt = 30` returns `dt === 0.05` and raises `beatCount` without more than one pulse; `heardTime` works without `outputLatency`; triggering a flash at 16 Hz yields at most three in any second, and with `reducedMotion` flash never exceeds 0.25; after input stops, all envelopes fall below 0.02 within 3 s.
- [ ] Run: fails. Implement. Run: passes. Commit.

### Task 5: Playback

**Files:** Create `src/audio/{analyzer.worklet,player}.ts`; Test in the browser through `tools/shoot.mjs --live`

**Interfaces — Produces:**

```ts
class Player extends EventTarget {               // events: 'state', 'ended', 'error'
  load(url: string): void; play(): Promise<void>; pause(): void; seek(seconds: number): void
  volume: number; readonly playing: boolean; readonly position: number; readonly duration: number
  onFrames: (frames: FeatureFrame[]) => void; onReset: () => void
  readonly heardTime: number
  connect(source: AudioNode): void               // where tab sharing plugs in later
}
```

The volume control sits after the analysis tap, so turning the sound down does not calm the visuals.

- [ ] Implement, and check in Chromium: frames arrive about 86 times a second at 44.1 kHz; `seek` triggers `onReset`; volume 0 still gives `level > 0`; a missing file raises `error`. Commit.

### Task 6: Stage and the Ink scene

**Files:** Create `src/render/{stage,uniforms,palette,noise}.ts`, `src/scenes/ink.ts`, `tools/shoot.mjs`; Test `test/palette.test.ts` and screenshots

**Interfaces — Produces:**

```ts
interface Scene { readonly name: string; readonly output: Texture; update(m: MusicState, renderer: WebGPURenderer): void; resize(w: number, h: number): void; dispose(): void }
type SceneFactory = (ctx: { uniforms: MusicUniforms; quality: 'high' | 'low' }) => Scene
class Stage { static create(canvas: HTMLCanvasElement, opts: { forceWebGL: boolean }): Promise<Stage>; setScene(name: string, seconds: number): void; render(m: MusicState): void; resize(): void; readonly backend: 'webgpu' | 'webgl' }
```

`MusicUniforms` mirrors `MusicState` and adds a spectrum-history texture (64 bins by 256 frames), so scenes can make sound travel through space. The compositor blends two scenes with a noise-shaped wipe, then applies bloom, tone mapping, vignette and grain.

**Ink** is the MilkDrop descendant: the previous frame is warped by curl noise and fed back, ink enters on beats, and density is lit as a liquid surface.

- [ ] Write a failing palette test: every palette has five stops, its darkest below 0.03 luminance and its brightest above 0.5. Implement until it passes.
- [ ] Implement the stage, Ink and `tools/shoot.mjs --scene --at --backend`, which steps the offline analyzer at a fixed 60 Hz and saves a PNG.
- [ ] Shoot breakdown and drop on both backends: no console errors, clearly different images, similar results across backends. Commit.

### Task 7: The Swarm scene

**Files:** Create `src/scenes/swarm.ts`

260,000 GPU particles (65,000 on the low setting) in a curl-noise field that morphs between attractor shapes on phrases. Kicks send a shock outward; highs make a random subset glint; drops scatter the form and let it regather.

- [ ] Implement; shoot as in Task 6; check that a 20 s run leaves no particle NaN or beyond the bounds. Commit.

### Task 8: The Dahlia scene

**Files:** Create `src/scenes/dahlia.ts`

About 6,000 lit, solid petals in golden-angle order on a dome. Spectrum history travels from centre to rim, so each beat is a ripple through the flower. It opens with intensity and closes in breakdowns.

- [ ] Implement; shoot as in Task 6. Commit.

### Task 9: The Passage scene

**Files:** Create `src/scenes/passage.ts`

A raymarched flight through folded architecture. Light pulses run down the passage from past beats, speed follows `flow`, and drops open the space out. At most 72 steps, 48 on the low setting.

- [ ] Implement; shoot as in Task 6. Commit.

### Task 10: Director and quality

**Files:** Create `src/director.ts`, `src/render/quality.ts`; Test `test/director.test.ts`, `test/quality.test.ts`

**Interfaces — Produces:**

```ts
class Director { constructor(scenes: string[]); auto: boolean; update(m: MusicState): { scene: string; blend: number; palette: number } | null; choose(scene: string): void }
class QualityGovernor { constructor(opts: { min: number; max: number }); frame(dtMs: number): number } // returns resolution scale
```

- [ ] Write failing tests: automatic changes happen only when `beatCount % 32 === 0` or on a drop, and at least 20 s apart; a drop cuts in 0.4 s and a phrase blends over 4 s; without a beat lock, it changes every 45 s with a 6 s blend; the same scene never repeats; `auto = false` never changes; the governor lowers scale after 1 s at 30 ms frames, recovers no more than once per 5 s, stays within bounds, and ignores a single 2 s frame.
- [ ] Run: fails. Implement. Run: passes. Commit.

### Task 11: Interface

**Files:** Create `index.html`, `src/main.ts`, `src/ui/*`, `src/tracks.ts`; Test `tools/ui-check.mjs`

Shortcuts: Space play/pause, ←/→ seek 5 s, N/P next/previous, 1–4 scene, A automatic, F fullscreen, ↑/↓ volume. Controls and cursor fade after 3 s without input while playing.

- [ ] Implement, and check in Chromium: the page idles before play; choosing a track plays it; controls hide after 3 s and return on pointer move or key; every shortcut works; controls are reachable by keyboard and stay visible while focused; credits link to the license; a failed track shows a message and leaves the list usable; the layout holds at 1440×900 and 390×844. Commit.

### Task 12: Tracks

**Files:** Add `public/tracks/*`, `CREDITS.md`; Modify `src/tracks.ts`; Test `test/tracks.test.ts`

- [ ] Choose four to six CC0 or CC BY tracks across house, techno, drum and bass, and ambient. Read the license on each source page and record that page's link.
- [ ] Write a failing test: every manifest entry has artist, title, source link, an existing file, and a license of `CC0-1.0` or `CC-BY-*`. Add tracks until it passes.
- [ ] Run the analyzer over each and note the tempo and drops found. Commit.

### Task 13: Final check

- [ ] `npm test`, `npm run build` and `npx tsc --noEmit` pass.
- [ ] All four scenes, both backends, breakdown and drop: no console errors.
- [ ] `tools/shoot.mjs --flash` on a 16-hits-per-second signal: no more than three luminance flashes (a swing of 10% or more, both ways) in any second, for every scene.
- [ ] Write `README.md`: how to run it, shortcuts, how the audio input is structured, what has not been tested. Commit.
