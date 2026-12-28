/**
 * Seconds from a sound in the room until it gets here. An estimate, since nobody reports it: the browser takes about
 * 0.015 (measured in Chromium with a pretended microphone), and real ones add their own.
 */
export const ROOM_DELAY = 0.03;

/** There is no microphone, or the one that was chosen is gone. */
export class NoMicrophone extends Error {}
/** Something else has the microphone, or the system will not hand it over. */
export class InUse extends Error {}

export interface Input { id: string; name: string; inUse: boolean }

interface Policy { allowsFeature(name: string): boolean }
interface Surroundings {
  navigator: { mediaDevices?: { getUserMedia?: unknown } };
  document: { featurePolicy?: Policy; permissionsPolicy?: Policy };
}

/**
 * Whether this page can listen at all. Browsers leave microphones out on pages that are not secure, and a page
 * shown inside another needs its leave. Only Chrome and its relatives say so beforehand; the others just refuse.
 */
export function hearing({ navigator, document }: Surroundings): boolean {
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  return !!navigator.mediaDevices?.getUserMedia && policy?.allowsFeature('microphone') !== false;
}

/** Asks for the microphone, or for the input with this `id`. Null if the person or their browser says no. */
export async function openMicrophone(devices: MediaDevices, id?: string): Promise<MediaStream | null> {
  const audio: MediaTrackConstraints = {
    echoCancellation: false, noiseSuppression: false, autoGainControl: false, // made for speech, and hard on music
    ...(id && { deviceId: { exact: id } }),
  };
  try {
    return await devices.getUserMedia({ audio });
  } catch (error) {
    const { name } = error as DOMException;
    if (name === 'NotAllowedError') return null;
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new NoMicrophone();
    if (name === 'NotReadableError' || name === 'AbortError') throw new InUse();
    throw error;
  }
}

/** The inputs to choose from, `stream` being the one in use. Browsers name them only once the microphone is allowed. */
export async function inputs(devices: MediaDevices, stream: MediaStream): Promise<Input[]> {
  const using = stream.getAudioTracks()[0].getSettings();
  const found = (await devices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.label);
  // Chrome lists the usual input twice: by its own name, and as one of these.
  const second = (id = '') => id === 'default' || id === 'communications';
  const same = (d: MediaTrackSettings, e: MediaTrackSettings) => d.deviceId === e.deviceId || (second(e.deviceId) && d.groupId === e.groupId);
  return found
    .filter((d) => !second(d.deviceId) || !found.some((other) => !second(other.deviceId) && same(other, d)))
    .map((d) => ({ id: d.deviceId, name: d.label, inUse: same(d, using) }));
}
