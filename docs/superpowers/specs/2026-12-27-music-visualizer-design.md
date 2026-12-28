# Music visualizer: design

Status: approved in conversation, 2026-12-27

## Intent

Bring back the visualizers that shipped with desktop music players in the late
2000s and early 2010s, rebuilt for the browser with current GPU technology. The
visuals should be beautiful in their own right and clearly driven by the music:
tempo, beats, frequency content and energy.

Get the feel right on free electronic music first. Connect to streaming
services once it feels good.

## Goals

- Full-screen visuals that visibly follow the music, not just its volume.
- Four distinct scenes that blend into each other.
- A small bundled set of electronic tracks licensed for reuse, with credits.
- An audio input that does not care where sound comes from, so tab sharing can
  be added without touching the scenes.

## Non-goals (for the first version)

- YouTube, Spotify or any other service-specific integration.
- Accounts, playlists, a preset editor, user-made scenes, mobile tuning.
- Loading classic MilkDrop presets.

## Anti-goals

- Looking like a spectrum analyzer: bars and waveforms as the main event. The one
  deliberate exception is the scene Readout, which is exactly that: the small
  display of the old players, designed anew to fill the window.
- Reacting to everything at once, so that nothing reads as a hit.
- Lag: visuals that chase the beat rather than land on it.
- Unsafe strobing.

## Experience

1. The page opens on a slow idle visual, the track list, and a play action.
2. Choosing a track starts it. The visuals fill the screen, and the controls
   and cursor fade after a few seconds without input. Any input returns them.
3. Controls: play/pause, previous/next, seek, volume, scene choice, automatic
   scene changes on/off, fullscreen. Each has a keyboard shortcut.
4. The current track's artist, title and license are shown, with a link.

## How it reacts

- Bass drives large movement. Mids drive shape and flow. Highs drive sparkle.
- The beat is predicted from the detected tempo, so a hit lands on time. When
  tempo confidence is low, reaction falls back to detected onsets.
- Levels are normalised against recent loudness, so quiet and loud masters both
  use the full range.
- Longer-term energy separates breakdowns (calm) from drops (explosive).
- Automatic scene changes happen on phrase boundaries or on drops, never at
  arbitrary times.
- Full-screen brightness flashes are limited to three per second. The system
  "reduce motion" setting lowers flash and camera movement further.

## Constraints found in research

- A page cannot read audio from an embedded YouTube player, and YouTube's rules
  do not allow anything to cover the player.
- Spotify no longer gives new apps tempo and beat data, and its developer policy
  prohibits syncing its recordings to visual media. We read this in search
  summaries, not the full policy. Read both in full before any public launch.
- Sharing a tab's sound (`getDisplayMedia`) works only in desktop Chrome and
  Edge and asks permission every time. It has not been tested for this project.
- WebGPU is available in current Chrome, Edge and Safari, and in Firefox on
  Windows and Apple silicon Macs. Elsewhere we need WebGL 2.

## Approaches considered

1. **Own scenes on three.js with WebGPU, falling back to WebGL 2 (chosen).**
   Large particle counts and simulation on the GPU, one codebase for both
   backends, and a look of our own. Costs more design work up front.
2. **Butterchurn, the browser port of MilkDrop.** Quickest route to nostalgia,
   with many presets. We would inherit its look, and it is WebGL only.
3. **Raw WebGPU without a library.** Most control, but we would write our own
   camera, geometry and post-processing, and lose the WebGL fallback.

For sound from other services: tab sharing first, and service-specific
integrations only if tab sharing falls short.

## Decisions

- TypeScript and three.js, with WebGPU first and WebGL 2 as the fallback.
- Audio analysis is ours or permissively licensed. essentia.js is ruled out: it
  is AGPL and has not been updated since 2022.
- Tracks are bundled with the app rather than streamed from their source sites.
- Only CC0 and CC BY tracks, so the app is free to become commercial later.

## Left to the builder

- The look of each scene, the palettes and the post-processing.
- The tempo and onset method, as long as it is tested against known tempos.
- Module layout and build tooling.

## Done when

- Tempo is within 2% on test signals of known tempo, across 80 to 180 BPM.
- All four scenes run on both backends with no console errors.
- Scenes look clearly different in a breakdown and in a drop.
- Every bundled track has a verified license and a visible credit.
- Frame rate on real hardware is checked by the user: this container has no GPU.
