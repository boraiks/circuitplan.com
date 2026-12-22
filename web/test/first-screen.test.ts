// What the start page waits for: main.tsx and all it imports, but for what it loads later with
// import(). The circuit code and the parts catalog come after the first screen.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('the first screen waits for none of the circuit code but the formats and the file names', () => {
  const seen = new Set<string>();
  const follow = (url: URL) => {
    const name = relative(root, fileURLToPath(url)).replaceAll('\\', '/');
    if (seen.has(name)) return;
    seen.add(name);
    if (!/\.tsx?$/.test(name)) return;
    for (const [, from] of readFileSync(url, 'utf8').matchAll(/^(?:import|export) (?!type )(?:[^;]*? from )?'(\.[^']+)';/gm)) follow(new URL(from, url));
  };
  follow(new URL('../src/main.tsx', import.meta.url));
  assert.ok(seen.has('web/src/start/StartScreen.tsx'), 'the start page itself');
  assert.deepEqual([...seen].filter((f) => f.startsWith('core/')).sort(), ['core/src/board.ts', 'core/src/circuit.ts', 'core/src/files.ts']);
  assert.ok(![...seen].some((f) => f.startsWith('catalog/')));
});
