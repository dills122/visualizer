import { expect, test } from 'vitest';
import { Shelf } from '../src/render/shelf';

function shelf(limit: number) {
  const log: string[] = [];
  return { log, shelf: new Shelf<string>(limit, (n) => { log.push(`+${n}`); return n.toUpperCase(); }, (v) => log.push(`-${v.toLowerCase()}`)) };
}

test('builds each thing once while it is kept', () => {
  const s = shelf(3);
  expect(s.shelf.get('a')).toBe('A');
  expect(s.shelf.get('a')).toBe('A');
  expect(s.log).toEqual(['+a']);
});

test('lets go of the one unused for longest', () => {
  const s = shelf(2);
  for (const n of ['a', 'b', 'a', 'c']) s.shelf.get(n);
  expect(s.log).toEqual(['+a', '+b', '-b', '+c']);
  expect([...s.shelf.values()]).toEqual(['A', 'C']);
});

test('never lets go of what is in use, even over the limit', () => {
  const s = shelf(2);
  s.shelf.get('a');
  s.shelf.get('b');
  s.shelf.get('c', ['A', 'B']);
  expect(s.log).toEqual(['+a', '+b', '+c']);
  s.shelf.get('d', ['C']);
  expect(s.log).toEqual(['+a', '+b', '+c', '-a', '-b', '+d']);
});
