// Prints the names of all scenes as JSON, for the jobs on GitHub.
import { readFileSync } from 'node:fs';

const list = readFileSync(new URL('../src/scenes/index.ts', import.meta.url), 'utf8');
console.log(JSON.stringify([...list.matchAll(/\{ name: '(\w+)'/g)].map(([, name]) => name)));
