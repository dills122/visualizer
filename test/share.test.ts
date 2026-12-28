import { describe, expect, test } from 'vitest';
import { NoSound, shareSound, sharing } from '../src/audio/share';

function track(kind: 'audio' | 'video', displaySurface?: string) {
  return { kind, stopped: false, stop() { this.stopped = true; }, getSettings: () => ({ displaySurface }) };
}
function stream(...tracks: ReturnType<typeof track>[]) {
  const of = (kind: string) => () => tracks.filter((t) => t.kind === kind);
  return { getTracks: () => tracks, getAudioTracks: of('audio'), getVideoTracks: of('video') };
}
const giving = (result: unknown) => {
  const asked: any[] = [];
  const devices = { getDisplayMedia: async (options: unknown) => { asked.push(options); if (result instanceof Error) throw result; return result; } };
  return { devices: devices as unknown as MediaDevices, asked };
};

describe('sharing the sound of a tab', () => {
  test('keeps the sound and lets go of the picture', async () => {
    const [audio, video] = [track('audio'), track('video', 'browser')];
    const shared = await shareSound(giving(stream(audio, video)).devices);
    expect(shared?.stream.getAudioTracks()).toEqual([audio]);
    expect(shared?.from).toBe('tab');
    expect(audio.stopped).toBe(false);
    expect(video.stopped).toBe(true);
  });

  test('tells a tab from the whole computer', async () => {
    for (const surface of ['monitor', 'window']) {
      expect((await shareSound(giving(stream(track('audio'), track('video', surface))).devices))?.from).toBe('computer');
    }
  });

  test('asks for music as it is: no clean-up made for speech, and still audible where it plays', async () => {
    const { devices, asked } = giving(stream(track('audio'), track('video')));
    await shareSound(devices);
    expect(asked[0].audio).toMatchObject({ echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false });
    expect(asked[0]).toMatchObject({ selfBrowserSurface: 'exclude', systemAudio: 'include', surfaceSwitching: 'include' });
  });

  test('changing your mind is not an error', async () => {
    expect(await shareSound(giving(new DOMException('Permission denied', 'NotAllowedError')).devices)).toBeNull();
  });

  test('sharing without the sound is one, and lets go of everything', async () => {
    const video = track('video', 'browser');
    await expect(shareSound(giving(stream(video)).devices)).rejects.toBeInstanceOf(NoSound);
    expect(video.stopped).toBe(true);
  });

  test('other failures are passed on', async () => {
    await expect(shareSound(giving(new DOMException('Broken', 'NotReadableError')).devices)).rejects.toThrow('Broken');
  });
});

describe('where sound can be shared', () => {
  const chrome = { CaptureController: class {}, navigator: { mediaDevices: { getDisplayMedia() {} } }, document: {} };
  test('browsers that share sound', () => expect(sharing(chrome)).toBe('yes'));
  test('browsers that share only pictures, or nothing', () => {
    expect(sharing({ ...chrome, CaptureController: undefined })).toBe('other browser');
    expect(sharing({ ...chrome, navigator: {} })).toBe('other browser');
  });
  test('a page shown inside another that does not allow it', () => {
    expect(sharing({ ...chrome, document: { featurePolicy: { allowsFeature: (name: string) => name !== 'display-capture' } } })).toBe('no');
  });
});
