# Visualizer

Music visuals for the browser, in the spirit of the ones that shipped with desktop players in the 2000s.
Four scenes follow the tempo, the beat, the pitch and the shape of a song.

## Run it

```bash
npm install
```

```bash
npm run dev
```

It uses WebGPU where the browser has it and WebGL 2 elsewhere. Add `?backend=webgl` to the address to force WebGL.

## Shortcuts

| Key | Does |
|---|---|
| Space | Play or pause |
| ← → | Back or forward 5 seconds |
| ↑ ↓ | Volume |
| N, P | Next or previous track |
| 1–4 | Choose a scene (turns automatic changes off) |
| A | Automatic scene changes on or off |
| T | Track list |
| F | Full screen |

## How it fits together

```
sound ─► Analyzer ─► MusicTracker ─► MusicState ─► scenes ─► Stage ─► screen
         audio thread  what is heard now             each its own picture  blends, grades
```

- `src/audio/` turns samples into features: band levels, onsets, a beat grid, intensity and drops. It runs on
  the audio thread and does not know where the sound comes from.
- `src/music/tracker.ts` lines those features up with what is reaching the listener's ears, so visuals stay on
  the beat even through wireless headphones. It also limits full-screen flashes to three a second.
- `src/scenes/` has one file per scene. A scene sees only `MusicState` and draws into its own texture.
- `src/render/stage.ts` blends scenes and applies glow, tone and grain.
- `src/director.ts` decides when to change scene: on phrases, on drops, or every 45 seconds without a beat.

**To add a scene**, write a `SceneFactory` and list it in `src/scenes/index.ts`.

**To add another sound source**, such as a shared browser tab, pass it to `Player.connect()`.

## Checks

| Command | Checks |
|---|---|
| `npm test` | Tempo, drops, timing, flash limit, scene changes, against synthetic music with known answers |
| `npm run check:player` | Live playback and analysis in a real browser |
| `npm run check:ui` | The page itself: controls, shortcuts, focus, errors, layout |
| `npm run check:build` | The production build plays a track |
| `npm run shoot -- --scene ink --at break,drop` | Saves pictures of a scene at chosen moments, in `shots/` |
| `node tools/watch.mjs --track 0 --from 14` | Saves pictures of the page playing a bundled track, in `shots/` |
| `node tools/listen.mjs song.mp3` | Prints the tempo, energy and drops heard in any audio file (needs ffmpeg) |
| `npm run shoot -- --scene ink --flash` | Measures how much of the screen flashes under a very fast beat |

The browser checks need Playwright with Chromium.

## Credits

Tracks and their licenses are listed in [CREDITS.md](CREDITS.md). The typeface is
[Archivo](https://github.com/Omnibus-Type/Archivo), under the SIL Open Font License.
