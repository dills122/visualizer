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
  const input = (deviceId: string, label: string, groupId = `${deviceId} box`, kind = 'audioinput') => ({ deviceId, label, groupId, kind });
  const from = (deviceId: string, groupId: string) => ({ getAudioTracks: () => [{ getSettings: () => ({ deviceId, groupId }) }] }) as unknown as MediaStream;
  const found = (devices: unknown[], using = from('', '')) => inputs(giving(stream, devices).devices, using);

  test('lists what can be heard and nothing else, and which one is in use', async () => {
    const devices = [input('a', 'Built-in Microphone'), input('b', 'Scarlett 2i2'), input('c', 'Speakers', '', 'audiooutput'), input('d', 'Camera', '', 'videoinput')];
    expect(await found(devices, from('b', 'b box'))).toEqual([{ id: 'a', name: 'Built-in Microphone', inUse: false }, { id: 'b', name: 'Scarlett 2i2', inUse: true }]);
  });

  test('knows the usual input by its own name, where Chrome lists it a second time', async () => {
    const devices = [input('default', 'Default - Scarlett 2i2', 'b box'), input('communications', 'Communications - Built-in Microphone', 'a box'), input('a', 'Built-in Microphone'), input('b', 'Scarlett 2i2')];
    const list = await found(devices, from('default', 'b box'));
    expect(list.map((i) => i.id)).toEqual(['a', 'b']);
    expect(list.map((i) => i.inUse)).toEqual([false, true]);
  });

  test('keeps the usual input in the list if it is none of the others', async () => {
    const list = await found([input('default', 'Default input'), input('a', 'Built-in Microphone')], from('default', 'default box'));
    expect(list).toEqual([{ id: 'default', name: 'Default input', inUse: true }, { id: 'a', name: 'Built-in Microphone', inUse: false }]);
  });

  test('has none to offer while the browser keeps their names to itself', async () => {
    expect(await found([input('', '')])).toEqual([]);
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
