# Scene lab

Use one named owner per scene or shared module. Record the cue, what should move, before and after frames from the same timestamp, costs and the remaining tradeoff. One person runs the final browser measurements with other graphics jobs stopped and checks the combined tree. Keep prototypes separate from automatic scene selection until their full lifecycle has been tested.

## First pass and next work

| Area | What changed | What to check next |
| --- | --- | --- |
| Shared renderer | Graded frames go directly to the screen. A previous hold froze up to 39% of the Swarm frame for part of a drop. Single scenes now skip the transition noise and second texture lookup. | Check switches between two expensive scenes, interrupted blends and playback after a resize. Measure bright changes on the finished frames. |
| Music response | Plasma dedicates a filament to the lead. Pitch moves its contact up the glass and repeated notes spread the branches. The other filaments gather around the kick. | Check slow sustained notes and mixed tracks. A tone without another onset fades from prominence after 1.4 to 2.4 seconds. Next, try making one Rails gate cross on the downbeat without jolting the camera. |
| Existing scenes | Frost, Cascade and Swarm have new drop gestures. The kick moves Swarm clearly. Pitch alone changes it much less. | Try steering a single stream with pitch in Swarm. Retest Cascade's rising and falling notes before adding any new jet. Keep the crystal and fountain silhouettes clear. |
| Browser | Aurora now loops over its sky layers inside the shader. This keeps 34 layers at high quality and 20 at low. | Profile Aurora, Lava and Mercury during transitions, on integrated graphics and on a phone. Track the actual drawing width alongside the frame intervals. Check startup cost separately. |
| Effects | Aeolian is a separate experiment. Pitch selects hanging strings, note attacks lift weights and drums excite different harmonics. | Measure its geometry uploads, rapid pitch jumps, blends, reduced motion, eviction and return. Other ideas include stamping a moving sheet of metal on each beat and revealing underwater shapes with snare-driven sonar. |

## Listening and looking

Choose a visible gesture for the lead and a different one for the drums. Give each a release so rests look different. Compare against an unchanged clock with the chosen music input muted. A larger pixel change can mean a brighter background, so also check that the intended object moves in the right direction and at the right time.

Use the same scene name, palette, backend, aspect and cue on both sides. Save the first captures before changing the scene. Repeat in portrait and with reduced motion. Check a real recording when available, since a synthetic singer and a drum loop cannot cover dense mixes or long held notes.

```sh
node tools/answers.mjs --scene plasma
node tools/answers.mjs --scene plasma --voice drums
npm run shoot -- --scene plasma --at break,drop
npm run shoot -- --scene plasma --flash
```

Rapid changes can reach the screen. Keep the tracker's flash limiter, reduced motion and the separate flashing tests in the review. Check the actual cue as well as the fast synthetic beat. Treat a passing sample as evidence for that cue only.

## Timing a draw

Use installed Chrome with the project's Playwright dependency. This tool measures a fixed-size scene in a fresh page with the same 124 BPM signal. It writes JSON to standard output. Omit the scene list to cover the current catalog.

```sh
node tools/bench.mjs > bench.json
node tools/bench.mjs --scene aurora,lava,mercury,swarm --warmup 90 --frames 360
node tools/bench.mjs --scene aurora --backend webgl --quality low --size 1280x720
```

The default is WebGPU, 1920 × 1080, high quality, 60 warmup draws and 180 timed draws. Check the actual backend, adapter, fallback, software and error fields. WebGPU waits for queue completion. WebGL includes a one-pixel readback. Compare the same backend, resolution and quality.

First draw includes direct selection and can reflect compilation. The median shows typical work. P95 is the time within which 95% of draws finished. Count draws above 16.7 ms and repeat outliers. The timer excludes the player, audio analysis, presentation and adaptive sizing. Also run the player with audio and observe gaps, resolution changes and switches between scenes. Record both typical and slow runs.

Finish with `npm run build`, `npm test` and `npm run check:long`. The last check compares renderer resource counters across two passes through the catalog.
