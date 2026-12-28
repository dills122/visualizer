/** Seconds that sound shared by a browser takes to get here after it is made. Measured in Chromium, where it was steady. */
export const TAB_DELAY = 0.065;

/** Something was shared, but not its sound. */
export class NoSound extends Error {}

export interface Shared {
  stream: MediaStream;
  from: 'tab' | 'computer';
}

/** Not in TypeScript's own types yet. */
interface FocusController { setFocusBehavior(behaviour: string): void }
interface Surroundings {
  CaptureController?: new () => object;
  navigator: { mediaDevices?: { getDisplayMedia?: unknown } };
  document: { featurePolicy?: { allowsFeature(name: string): boolean } };
}

/**
 * Whether this page can hear other tabs. Every browser that shares sound also has CaptureController, and those
 * that share only pictures do not. `no` is for a page shown inside another that forbids it.
 */
export function sharing(w: Surroundings): 'yes' | 'other browser' | 'no' {
  if (!w.CaptureController || !w.navigator.mediaDevices?.getDisplayMedia) return 'other browser';
  return w.document.featurePolicy?.allowsFeature('display-capture') === false ? 'no' : 'yes';
}

/** Opens the browser's own prompt. Must be called from a click or key press. Null if the person changed their mind. */
export async function shareSound(devices: MediaDevices): Promise<Shared | null> {
  const options = {
    controller: stayHere(),
    video: { displaySurface: 'browser' }, // cannot be left out, and opens the prompt on the list of tabs
    audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false, // made for speech, and hard on music
      suppressLocalAudioPlayback: false, // the tab goes on playing out loud
    },
    selfBrowserSurface: 'exclude', surfaceSwitching: 'include', systemAudio: 'include',
  };
  let stream: MediaStream;
  try {
    stream = await devices.getDisplayMedia(options as DisplayMediaStreamOptions);
  } catch (error) {
    if ((error as DOMException).name === 'NotAllowedError') return null;
    throw error;
  }
  const surface = stream.getVideoTracks()[0]?.getSettings().displaySurface;
  const silent = stream.getAudioTracks().length === 0;
  for (const track of silent ? stream.getTracks() : stream.getVideoTracks()) track.stop(); // nobody looks at the picture
  if (silent) throw new NoSound();
  return { stream, from: surface === 'monitor' || surface === 'window' ? 'computer' : 'tab' };
}

/** Otherwise the browser jumps to the shared tab, away from the visuals. */
function stayHere(): FocusController | undefined {
  const Controller = (globalThis as Partial<Surroundings>).CaptureController;
  if (!Controller) return undefined;
  const controller = new Controller() as FocusController;
  for (const behaviour of ['focus-capturing-application', 'no-focus-change']) {
    try {
      controller.setFocusBehavior(behaviour);
      break;
    } catch {
      // An older browser that knows only the other name.
    }
  }
  return controller;
}
