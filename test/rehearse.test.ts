import { describe, expect, test } from 'vitest';
import { rehearse } from '../src/render/rehearse';

/** Notes what is asked of it, and where it was drawing at the time. */
class Recorder {
  autoClear = true;
  target: string | null = 'screen';
  log: string[] = [];
  setRenderTarget(t: string | null) { this.target = t; }
  getRenderTarget() { return this.target; }
  render(what: { id: string }) { this.log.push(`draw ${what.id}`); }
  compute(what: { id: string }) { this.log.push(`run ${what.id}`); }
  async compileAsync(what: { id: string }) { this.log.push(`compile ${what.id} for ${this.target}`); }
  async compileComputeAsync(what: { id: string }) { this.log.push(`compile ${what.id}`); }
}
const thing = (id: string) => ({ id });
const soon = () => Promise.resolve();
const run = (renderer: Recorder, play: (standIn: Recorder) => void, frame = soon) =>
  rehearse(renderer as never, play as never, frame);

describe('a rehearsal', () => {
  test('compiles what a scene draws, for where it draws it, and draws nothing', async () => {
    const r = new Recorder();
    await run(r, (standIn) => {
      standIn.compute(thing('dust'));
      standIn.setRenderTarget('canvas');
      standIn.render(thing('trail'));
      standIn.setRenderTarget(null);
    });
    expect(r.log).toEqual(['compile dust', 'compile trail for canvas']);
  });

  test('compiles each thing once, however often it is drawn', async () => {
    const r = new Recorder();
    const step = thing('step');
    await run(r, (standIn) => { for (let i = 0; i < 260; i++) standIn.render(step); });
    expect(r.log).toHaveLength(1);
  });

  test('leaves the renderer as it was, also between the pieces of work', async () => {
    const r = new Recorder();
    const between: (string | null)[] = [];
    await run(r, (standIn) => {
      standIn.setRenderTarget('canvas');
      standIn.render(thing('a'));
      standIn.render(thing('b'));
      standIn.autoClear = false;
    }, async () => { between.push(r.target); });
    expect(between).toEqual(['screen', 'screen']);
    expect(r.target).toBe('screen');
    expect(r.autoClear).toBe(true);
  });

  test('takes one piece of work a frame, so the scene on show keeps moving', async () => {
    const r = new Recorder();
    const seen: number[] = [];
    await run(r, (standIn) => { for (const id of 'abc') standIn.render(thing(id)); }, async () => { seen.push(r.log.length); });
    expect(seen).toEqual([0, 1, 2]);
  });
});
