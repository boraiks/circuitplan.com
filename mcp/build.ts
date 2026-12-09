// Builds the npm package in mcp/dist: the bridge as one plain JavaScript file, and the license. Run
// by `npm run build:mcp` in the repository, and by npm itself before it packs or publishes the
// package. The catalog, the checks and the layout stay on circuitplan.com: a build that would take in
// any file from outside mcp/ stops here.
//
// esbuild comes with Vite, which builds the site.

import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = new URL('./', import.meta.url);
const dist = new URL('dist/', here);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
const { metafile } = await build({
  entryPoints: [fileURLToPath(new URL('cli.ts', here))],
  outfile: fileURLToPath(new URL('circuitplan.js', dist)),
  absWorkingDir: fileURLToPath(new URL('../', here)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
});
const outside = Object.keys(metafile.inputs).filter((file) => !file.startsWith('mcp/'));
if (outside.length) {
  rmSync(dist, { recursive: true, force: true });
  throw new Error(`The bridge must not take in anything from outside mcp/: ${outside.join(', ')}`);
}
copyFileSync(new URL('../LICENSE', here), new URL('LICENSE', dist));
console.log(`mcp/dist: circuitplan.js (from ${Object.keys(metafile.inputs).join(', ')}), LICENSE`);
