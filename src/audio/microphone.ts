/** There is no microphone, or the one that was chosen is gone. */
export class NoMicrophone extends Error {}
/** Something else has the microphone, or the system will not hand it over. */
export class InUse extends Error {}

export interface Input { id: string; name: string }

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

/** The inputs to choose from. Browsers name them only once the microphone has been allowed. */
export async function inputs(devices: MediaDevices): Promise<Input[]> {
  const seconds = ['default', 'communications']; // Chrome lists the usual input twice, under these as well
  return (await devices.enumerateDevices())
    .filter((d) => d.kind === 'audioinput' && d.label && !seconds.includes(d.deviceId))
    .map((d) => ({ id: d.deviceId, name: d.label }));
}
