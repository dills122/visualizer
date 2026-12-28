import { describe, expect, test } from 'vitest';
import { Awake } from '../src/ui/awake';

/** Stands in for the browser's screen wake lock, which it takes away whenever the tab is hidden. */
function screen() {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  let held = 0;
  let refuse = false;
  let asked = 0;
  const locks: EventTarget[] = [];
  return {
    page,
    get held() { return held; },
    get asked() { return asked; },
    refuse: (on: boolean) => { refuse = on; },
    locker: {
      async request() {
        asked++;
        await null;
        if (refuse || page.visibilityState !== 'visible') throw new Error('refused');
        held++;
        let active = true;
        const lock = Object.assign(new EventTarget(), {
          async release() { if (active) { active = false; held--; lock.dispatchEvent(new Event('release')); } },
        });
        locks.push(lock);
        return lock;
      },
    },
    show(visible: boolean) {
      page.visibilityState = visible ? 'visible' : 'hidden';
      if (!visible) for (const lock of locks.splice(0)) void (lock as unknown as { release(): void }).release();
      page.dispatchEvent(new Event('visibilitychange'));
    },
  };
}
const settle = () => new Promise((f) => setTimeout(f, 5));

describe('keeping the screen on', () => {
  test('holds one lock while playing and lets go after', async () => {
    const s = screen();
    const awake = new Awake(s.locker, s.page);
    for (let i = 0; i < 5; i++) awake.set(true); // called on every player event
    await settle();
    expect(s.held).toBe(1);
    awake.set(false);
    await settle();
    expect(s.held).toBe(0);
  });

  test('asks again when the tab comes back', async () => {
    const s = screen();
    new Awake(s.locker, s.page).set(true);
    await settle();
    s.show(false);
    expect(s.held).toBe(0);
    s.show(true);
    await settle();
    expect(s.held).toBe(1);
  });

  test('a pause before the lock arrives still releases it', async () => {
    const s = screen();
    const awake = new Awake(s.locker, s.page);
    awake.set(true);
    awake.set(false);
    await settle();
    expect(s.held).toBe(0);
  });

  test('does without when refused or missing, and tries again on the next play', async () => {
    const s = screen();
    s.refuse(true);
    const awake = new Awake(s.locker, s.page);
    for (let i = 0; i < 5; i++) {
      awake.set(true);
      await settle();
    }
    expect(s.asked).toBe(1);
    s.refuse(false);
    awake.set(false);
    awake.set(true);
    await settle();
    expect(s.held).toBe(1);
    expect(() => new Awake(undefined, s.page).set(true)).not.toThrow();
  });
});
