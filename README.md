# Visualizer

Music visuals for the browser, in the spirit of the ones that shipped with desktop players in the 2000s.
Dozens of scenes follow the tempo, the beat, the pitch and the shape of a song.

**[Open it](https://dills122.github.io/visualizer/)**

## Your own music

Drop songs, or a folder of them, anywhere on the page, or choose “Play your music” to pick them. They play in order, folder by
folder, and take the place of the tracks in the list. Titles and artists come from the files themselves, or else from their
names. The files are not sent anywhere, and the page forgets them when it is closed.

Which formats play is up to the browser. MP3, M4A, FLAC and WAV play nearly everywhere. A file that does not play is named
and passed over.

## Any music, from another tab

In Chrome or Edge on a computer, the scenes can follow whatever plays in another tab, such as YouTube:

1. Start the music in its own tab.
2. On the page, choose “Share tab audio”, pick that tab, and leave the switch for its sound on.

The page listens and draws. It records nothing, sends nothing, and leaves the other tab as it is. On Windows and ChromeOS,
sharing the entire screen with its sound lets it follow a music app as well.

## Or from the room, through the microphone

This needs no particular browser, and is offered on phones too. Choose “Use microphone” and put the device where it can
hear the music. Anything plugged into the computer works as well, such as an audio interface or a mixer: with several inputs,
the page lists them under the title.

The page says so for as long as the microphone is on, and the stop button turns it off. It records nothing, sends nothing,
and never plays back what it hears. It waits through the noise of a quiet room until there is something to follow. It cannot
tell talk from music, though talk has no beat for it to find, and hides that of the music if it is louder. One chord held for
more than about four seconds sounds like a fan to it.

## The scenes

Press **S** while playing for six quick picks. If the current scene is outside that set, it takes the last slot.
Choose **View all** for a full-screen gallery over the running visualizer. Browse by family, search by name, or choose a music
genre to see the best matches first. Hover over a preview or focus it with the keyboard to see the scene’s three genre
suggestions in order. The previews are stills so only the main visualizer needs to render.

Choosing a scene returns to the quick picks and turns Auto off. Press **A** to turn it back on.
**Escape** closes the gallery without changing scenes. Press it again to hide the quick picks.

With **Auto** on, the scene list shows the style guiding the next change. A recognized genre from the track list
or a file tag guides three out of four picks. Auto favors the highest-ranked matches and uses the fourth pick to explore
other scenes. It avoids the last ten scenes across track changes. Filtering the gallery leaves Auto unchanged.

For untagged files, shared tabs and microphones, **Auto guess** uses rhythm, bass balance, percussion, melody and dynamics
already measured in the browser. It listens in ten-second windows and takes two agreeing windows to change an existing guess.
An estimate guides two of four picks, with one ordinary shuffle and one pick outside the suggestions. Short introductions,
hybrid songs and half-time rhythms can be ambiguous. **Auto · Shuffle** means there is no current match. Audio stays on the
device. The genre only influences the next scene, leaving each scene's response to the music intact.

| Classics | How the originals worked, rebuilt |
|---|---|
| Warp | MilkDrop: the last frame is warped, dimmed and drawn over with the live sound |
| Phosphor | Geiss: pure brightness, smeared along one flow after another, then coloured |
| Scope | AVS superscopes, the sound wound around globes, tunnels and knots, and WhiteCap: nets that it runs through, folding from hills into a ring, a funnel, a cloth or a pair of lips, with the left speaker on the left and a ridge for whoever sings |
| Range | Windows Media Player's bars, as a landscape that remembers |
| Archive (Beta) | A memory of the PlayStation 2 startup. Kicks build glass towers, bass fills capacitors, snares lift roofs and hi-hats brighten the highest bands. Melody picks out spires by pitch. Districts follow phrases, with swells guiding the scene when the beat is unclear. Reduced motion keeps the camera overhead. |
| Readout | The little spectrum displays of the old players, grown to fill the window: bars with falling caps, mist, flames, stripes, a voiceprint and lamps, each turning into the next |
| Magnet | Magnetosphere, once the iTunes visualizer: charged motes round magnets, drawn in seven ways, from field lines to cut paper |
| Ensemble | Synaesthesia: every tone is a star, as high as it sounds, where its instrument stands between the speakers. The singer is a bird, with a feather for each overtone |
| Undertow | The first iTunes visualizer and its kin: smoke drawn along by one current after another, and a voice that pulls it in from the edges |
| Alembic | Windows Media Player's Alchemy: a melting picture folded into kaleidoscopes, where every sung syllable opens as a flower |
| Lumen | Jeff Minter's light synthesizers: layers of pure light that bend and tint each other, and a voice with wings that bends them all |
| Rails | The coasters people drew with AVS: a ride on rails that are laid at the horizon, out of the tune being sung |
| Helix (Beta) | A 3D spiral of 76 meter bars opens the show. The melody moves a crest along the coil and each kick sends a wave from the center to the rim. Nine more patterns follow. |
| Marionette | The dancers of the old players: a string puppet with a lantern for a head, who dances, sings along and falls asleep |

| Fractals | |
|---|---|
| Flame | Fractal flames, as in Electric Sheep, melting from one recipe into the next |
| Julia | A Julia set with the live sound inside it at every scale, and the whole picture inside every cell |
| Dive | An endless fall into the Mandelbrot set. Each dive ends at a tiny copy of the whole set, where the next begins |
| Fern | Ferns, dragons and snowflakes grown by copying the last frame into itself |
| Nest | A fractal in a fractal in a fractal, without end |
| Bulb | The Mandelbulb, budding with the music |
| Saturn | A ringed Mandelbulb. Notes raise a ridge on its surface and kicks send rings out into space |
| Temple | Halls cut from halls cut from halls |
| Passage | A flight through folded space |

| Matter | |
|---|---|
| Swarm | A cloud that braids into streams in a breakdown and spirals through a vortex at the drop |
| Dahlia, Ink | A flower and fluid |
| Ferro | Ferrofluid spikes over hidden magnets |
| Sand | Cymatics: sand gathering where a sounding plate stands still |
| Coral | Two chemicals growing coral, cells and mazes |
| Lava | A lava lamp: wax that heats, stretches, pinches off, rises and merges |
| Soap | Bubbles with the true colours of thin film, on a film that flows |
| Blaze | A row of burners, one for each pitch, with real fire and smoke |
| Plasma | A plasma globe where the lead climbs the glass, kicks gather the filaments and drops break them free |
| Magma | A lake of magma whose crust cracks to the bass and shatters at a drop |
| Frost | A snow crystal that branches as it grows, remembers the music it froze to and breaks into prisms and ice dust |
| Mercury | Weightless liquid metal that takes one form after another and mirrors itself |
| Cascade | A fountain with the singer in the middle, lit mist and a crown of arching jets that opens wider with the bass |
| Slime | Three colonies of slime mould, spinning nets of veins that a drop blows apart |
| Silk | Ribbons of shot silk in still air, for the quiet parts. The one in front hangs from the tune |
| Aurora | Northern lights over water, for the quiet parts |

| Trips | Poster colour, edge to edge |
|---|---|
| Marble | Marbled paper that is never finished: beats drop the paint, the tune holds the comb |
| Gaze | An endless hyperbolic garden of eyes and flowers. All of them watch the same place, until the music drops |
| Oils | A liquid light show: dyed oil and water between two plates of glass, pressed to the beat |
| Mandala | Rings of petals open in the middle for ever and push the old ones out, each kind turning into the next |
| Meadow | A walk that never arrives: a rainbow road between giant mushrooms, to a sun that is wide awake |
| Cortex | What the brain draws by itself: honeycombs, spirals, cobwebs and tunnels, carved one behind another and melting |
| Facet | Penrose's tiles as blocks that glide past each other on the beat, on a floor that curls up into a tunnel |

## Run it

```bash
npm install
```

```bash
npm run dev
```

It needs Node 22.18 or newer. It uses WebGPU where the browser has it and WebGL 2 elsewhere. Add `?backend=webgl` to the address to force WebGL.

## Shortcuts

| Key | Does |
|---|---|
| Space | Play or pause (songs played here only) |
| ← → | Back or forward 5 seconds |
| ↑ ↓ | Volume |
| N, P | Next or previous track |
| S | Scene list. Choosing one turns automatic changes off |
| [ ] | Previous or next scene in the list |
| 1–9 | One of the first nine scenes |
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
- `src/audio/lead.ts` finds what sings, a voice or the instrument with the tune: how strongly, where each note or syllable
  starts, and how high it is. It stands out from drums by having a pitch, and from the chords behind it by moving.
- `src/music/tracker.ts` lines those features up with what is reaching the listener's ears, so visuals can
  allow for slow wireless headphones, as far as the browser reports their delay. It also limits full-screen
  flashes to three a second and counts 32-beat phrases from the first sound or the latest drop.
- The player and scene list start independently of the graphics engine. The production build splits out Three.js
  so it can stay cached across changes to scenes. Swarm can draw while one background request loads all the
  other scenes. Early manual picks stay queued until that request finishes. Auto then prepares the likely
  next scenes as usual, without fetching JavaScript on the beat.
- `src/scenes/` has one file per scene. A scene sees only `MusicState` and draws into its own texture.
- `src/render/uniforms.ts` gives every scene the last four seconds of sound: `heard(pitch, age)`, `heardSoftly(pitch, age)`
  and the live curve `wave(at)`. `sung(age)` is the melody itself, how strong and how high, and `sungSmoothly(age)` the
  same as a flowing line to draw. Use `heardSoftly` for light that covers much of the screen, so that it does not flicker,
  and `tameRed` in `colour.ts` where much red moves. `singer` is a bright colour that nothing else in the palette has, for
  whoever sings.
- `src/render/feedback.ts` and `trace.ts` are what the classics were made of: a picture drawn from its own last frame,
  and a glowing line of sound.
- `src/render/lights.ts` draws many small round lights at once.
- `src/render/rota.ts` goes through a list on a clock of its own, crossing over slowly. Several side by side, for flow, shape
  and colours, keep a scene from ever seeming to repeat.
- `src/render/stage.ts` blends scenes and applies glow, tone and grain. It keeps the last five scenes in memory,
  and builds the next one in the background (`rehearse.ts`) while the current one plays.
  Each graded frame goes straight to the screen. The music tracker limits its flash signal, but rapid changes
  from scene motion and overlapping particles can still appear in the picture.
- `src/show.ts` draws every frame, lowers the resolution if the machine cannot keep up, and starts again if the
  graphics driver restarts.
- `src/director.ts` decides when to change scene: on phrases, on drops, or every 45 seconds without a beat. The rankings in
  `src/music/fit.ts` guide the shuffle, and scenes marked `calm` are never chosen for a drop. Swarm, Frost and Cascade keep their scene and palette
  for four seconds on a drop so the spiral, shattering ice or fountain can unfold. Auto then takes the next beat, or a
  fresh kick or snare without a beat grid. If nothing arrives within a second, the change expires. Choosing a scene,
  turning off Auto, seeking or starting another song cancels the wait.
- `src/audio/share.ts` asks the browser for the sound of another tab, and `microphone.ts` for the microphone.
- `src/audio/room.ts` is for sound that comes through a microphone. It tells music from the noise of a room by how much the
  sound changes, not by how loud it is, and takes away the echo before the analyzer looks for hits.
- `src/own/` plays the listener's own files. `collect.ts` finds the songs in a drop and `tags.ts` reads titles, artists and genre tags, a few
  kilobytes of each. A file is not opened until its song plays or comes into view in the list, so thousands cost little.
  Nothing in a file is believed: every read is checked against its real size, and there is a limit to how much is read.

**To add a scene**, add its three genre suggestions and a listening cue to `src/music/fit.ts`. Put a 16:9 still in `src/ui/previews/<name>.jpg` under the renderer name.
List the scene in `src/scenes/index.ts` and register its `SceneFactory` in `src/scenes/factories.ts`. Give the singer something of their own to
move, apart from what the kick moves. Then look at it on both backends with `npm run shoot`, and measure its flashing
with `npm run shoot -- --scene NAME --flash`. `node tools/answers.mjs --scene NAME` gives a hint how much it answers
to singing. Read time from `u.clock` and `u.flow` with
`angle(rate)`, `turns(rate)` or `hand(rate, round)`, which come round again where nobody sees it: a plain count of seconds
gets too coarse for graphics cards within hours, and motion begins to jerk. `test/scenes.test.ts` plays every scene for
twelve hours and says which numbers grow.

**To add another sound source**, pass its stream to `follow()` in `src/main.ts`. That sound is analysed and never played,
since it can be heard already. Nobody says when a song starts or stops there, so `LiveAnalyzer` takes a silence for the end
of one and finds the beat afresh.

## Checks

| Command | Checks |
|---|---|
| `npm test` | Tempo, drops, timing, flash limit, scene changes, against synthetic music with known answers, and the tags in all kinds of files, whole and damaged |
| `npm run check:player` | Live playback and analysis in a real browser |
| `npm run check:ui` | The page itself: controls, shortcuts, focus, errors, layout |
| `npm run check:share` | Follows the music in one real browser tab from another: tempo, timing, starting and stopping |
| `npm run check:mic` | Listens through a pretended microphone to music across a room: tempo, timing, the choice of input, letting go |
| `npm run check:build` | The production build plays a track |
| `npm run check:long` | Changes scenes for a long time, and watches that nothing piles up in memory |
| `npm run shoot -- --scene ink --at break,drop` | Saves pictures of a scene at chosen moments, in `shots/` |
| `node tools/watch.mjs --track 0 --from 14` | Saves pictures of the page playing a bundled track, in `shots/` |
| `node tools/listen.mjs song.mp3` | Prints the tempo, energy and drops heard in any audio file (needs ffmpeg) |
| `npm run shoot -- --scene ink --track 7 --at 30,95` | Draws one scene at chosen seconds of a bundled track, in `shots/` |
| `node tools/clip.mjs --scene ink --track 7 --from 37` | Films a scene following a bundled track, with sound, in `shots/` (needs ffmpeg) |
| `npm run shoot -- --scene ink --flash` | Measures flashing, including pure red, under a very fast beat or a bundled track with `--track 0 --from 37` |
| `node tools/bench.mjs --scene swarm,aurora` | Times scene draws in installed Chrome. See the [scene lab](docs/scene-lab.md) for the full catalog and how to read the results. |
| `node tools/answers.mjs --scene ink` | Measures how much a scene moves with someone who sings, or with `--voice drums` |

The browser checks use Playwright, which `npm install` adds. It needs its own browser once:

```bash
npx playwright install chromium
```

`npm run check:ui -- phone desktop` runs only the named groups of page checks.

Every push to a branch runs the browser checks on GitHub, each on a machine of its own (`checks.yml`). The scenes it changes
are measured there too, for how much they flash (`flashing.yml`), and on the branch `next` all of them are. `answers.yml`,
which measures how much they answer to singing, runs only by hand. `main` goes straight to the site, so it only takes
what has passed on `next`.

## Not tested yet

The automated checks use Chromium with software rendering. A separate Chrome run on an Apple M1 Max measured the scene catalog with WebGPU and sampled playback on both graphics backends. These are still open.

- sustained playback, transitions and startup on more graphics cards, laptops and phones
- Safari and Firefox
- timing through real wireless headphones: browsers differ in how well they report the delay
- the microphone in real rooms and on real phones: so far there is only a simulated phone, with echo, noise and no deep
  notes. There the tempo of the bundled tracks came out the same as from the file for about two thirds of the time, twice
  or half as fast for a sixth, and was not found for the rest
- how late a real microphone is: the page assumes 30 milliseconds, since browsers do not say
- following YouTube itself: the checks share a tab of their own, and never a real site
- following a whole computer on Windows and ChromeOS, which other systems do not offer
- flashing is measured from small pictures of a few moments, which is a guide and not a medical guarantee

## What comes next

More places for the music to come from. They are listed under
[integrations](https://github.com/dills122/visualizer/issues?q=is%3Aissue+label%3Aintegration).

## Credits

Open **Credits** for a short thank-you list. Choose **Full credits and licenses** for track sources, scene influences
and individual licenses. The attributions are also in [CREDITS.md](CREDITS.md). The typeface is
[Archivo](https://github.com/Omnibus-Type/Archivo), under the SIL Open Font License.

## License

The code is under the [MIT License](LICENSE). The songs in `public/tracks/` are not: each keeps its own license, listed in
[CREDITS.md](CREDITS.md).
