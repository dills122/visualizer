// Prints the names of scenes as JSON, for the workflows that measure each one on a machine of its own.
//   node tools/scene-names.mjs [--changed]
// With --changed, only those whose own file is not the same as on main, where everything has been measured. Not just what
// the last push changed: the next push cancels a run, and what that one had yet to measure would never be measured.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { changed: { type: 'boolean' } } });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const list = readFileSync(new URL('../src/scenes/index.ts', import.meta.url), 'utf8');
let names = [...list.matchAll(/\{ name: '(\w+)'/g)].map((m) => m[1]);
if (o.changed) {
  const before = git('merge-base', 'origin/main', 'HEAD');
  const files = git('diff', '--name-only', before, 'HEAD', '--', 'src/scenes').split('\n');
  names = names.filter((name) => files.includes(`src/scenes/${name}.ts`));
}
console.log(JSON.stringify(names));
