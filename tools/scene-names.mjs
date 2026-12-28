// Prints the names of scenes as JSON, for the workflows that measure each one on a machine of its own.
//   node tools/scene-names.mjs [--changed COMMIT]
// With --changed, only those whose own file is not the same as it was in that commit.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { changed: { type: 'string' } } });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const list = readFileSync(new URL('../src/scenes/index.ts', import.meta.url), 'utf8');
let names = [...list.matchAll(/\{ name: '(\w+)'/g)].map((m) => m[1]);
if (o.changed) {
  // A new branch has no commit before, so it is compared with where it left main.
  const before = /^0+$/.test(o.changed) ? git('merge-base', 'origin/main', 'HEAD') : o.changed;
  const files = git('diff', '--name-only', before, 'HEAD', '--', 'src/scenes').split('\n');
  names = names.filter((name) => files.includes(`src/scenes/${name}.ts`));
}
console.log(JSON.stringify(names));
