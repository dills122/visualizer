import { describe, expect, test } from 'vitest';
import { InUse, NoMicrophone, hearing, inputs, openMicrophone } from '../src/audio/microphone';

function giving(result: unknown, devices: unknown[] = []) {
  const asked: any[] = [];
  const media = {
    getUserMedia: async (options: unknown) => { asked.push(options); if (result instanceof Error) throw result; return result; },
    enumerateDevices: async () => devices,
  };
  return { devices: media as unknown as MediaDevices, asked };
}
const stream = {};
const refusal = (name: string) => giving(new DOMException('Whatever the browser says', name)).devices;

describe('opening the microphone', () => {
  test('asks for music as it is: no clean-up made for speech', async () => {
    const { devices, asked } = giving(stream);
    expect(await openMicrophone(devices)).toBe(stream);
    expect(asked[0].audio).toMatchObject({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(asked[0].video).toBeUndefined();
  });

  test('takes whichever input the system prefers, unless one was chosen', async () => {
    const { devices, asked } = giving(stream);
    await openMicrophone(devices);
    await openMicrophone(devices, 'mixer');
    expect(asked[0].audio.deviceId).toBeUndefined();
    expect(asked[1].audio.deviceId).toEqual({ exact: 'mixer' });
  });

  test('saying no is not an error', async () => {
    expect(await openMicrophone(refusal('NotAllowedError'))).toBeNull();
  });

  test('says when there is none', async () => {
    await expect(openMicrophone(refusal('NotFoundError'))).rejects.toBeInstanceOf(NoMicrophone);
  });

  test('says so too when the chosen one was unplugged since', async () => {
    await expect(openMicrophone(refusal('OverconstrainedError'), 'mixer')).rejects.toBeInstanceOf(NoMicrophone);
  });

  test('says when another app has it', async () => {
    await expect(openMicrophone(refusal('NotReadableError'))).rejects.toBeInstanceOf(InUse);
    await expect(openMicrophone(refusal('AbortError'))).rejects.toBeInstanceOf(InUse);
  });

  test('other failures are passed on', async () => {
    await expect(openMicrophone(refusal('TypeError'))).rejects.toThrow('Whatever the browser says');
  });
});

describe('choosing an input', () => {
  const input = (deviceId: string, label: string, kind = 'audioinput') => ({ deviceId, label, kind });

  test('lists what can be heard, and nothing else', async () => {
    const { devices } = giving(stream, [input('a', 'Built-in Microphone'), input('b', 'Scarlett 2i2'), input('c', 'Speakers', 'audiooutput'), input('d', 'Camera', 'videoinput')]);
    expect(await inputs(devices)).toEqual([{ id: 'a', name: 'Built-in Microphone' }, { id: 'b', name: 'Scarlett 2i2' }]);
  });

  test('leaves out the second names that Chrome gives to the usual input', async () => {
    const { devices } = giving(stream, [input('default', 'Default - Scarlett 2i2'), input('communications', 'Communications - Built-in Microphone'), input('a', 'Built-in Microphone'), input('b', 'Scarlett 2i2')]);
    expect((await inputs(devices)).map((i) => i.id)).toEqual(['a', 'b']);
  });

  test('has none to offer while the browser keeps their names to itself', async () => {
    expect(await inputs(giving(stream, [input('', '')]).devices)).toEqual([]);
  });
});

describe('where the page can listen', () => {
  const browser = { navigator: { mediaDevices: { getUserMedia() {} } }, document: {} };
  const allowing = (yes: boolean) => ({ allowsFeature: (name: string) => name !== 'microphone' || yes });

  test('every browser that has microphones, whether or not it speaks of permissions', () => {
    expect(hearing(browser)).toBe(true);
    expect(hearing({ ...browser, document: { featurePolicy: allowing(true) } })).toBe(true);
  });

  test('not on a page that is not secure, where browsers leave it out', () => {
    expect(hearing({ navigator: {}, document: {} })).toBe(false);
  });

  test('not on a page shown inside another that does not allow it', () => {
    expect(hearing({ ...browser, document: { featurePolicy: allowing(false) } })).toBe(false);
    expect(hearing({ ...browser, document: { permissionsPolicy: allowing(false) } })).toBe(false);
  });
});
