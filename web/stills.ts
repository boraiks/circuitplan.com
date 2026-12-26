// The pictures the Connect screen opens with, drawn ahead by the very code that draws them in the browser
// (src/scene/PartScene.ts), so that a visitor's own browser has no 3D to load and forty of them to draw before the
// shelf looks right. draw-stills.ts makes them, and they are kept in src/parts/stills.
//
// Each file's name ends with a key of what it was drawn from: that code, and the part. One whose key is no longer so
// is left out of the site (plugins.ts), and the browser draws that picture itself, as it does those of all other parts: late, but never
// wrong. After a change to a model: npm run stills -w web (test/connect-load.test.ts says so).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createCatalog } from '../core/src/catalog.ts';
import { readCatalogFiles } from '../server/catalog-files.ts';
import { connectEntries } from './connect-parts.ts';
import { batteryOf, BATTERIES } from './src/connect/battery.ts';
import { faceOf } from './src/connect/face.ts';
import { boardsIn, modulesIn } from './src/connect/have.ts';
import { libraryOf } from './src/parts/library.ts';
import type { Pictured } from './src/parts/pictures.ts';

export const STILLS = fileURLToPath(new URL('./src/parts/stills/', import.meta.url));
// In pixels: a part is 118 wide on the bench at most, and less on the shelf; a board seen from above some 500, or 700
// for a long one. Sharp also on a screen of twice the density, and of three times on a phone, where all are smaller.
export const SMALL = { width: 240, height: 168 };
export const ABOVE_WIDE = 1440;

export interface Still extends Pictured {
  kind: 'small' | 'above';
  // A board from above: what it is wide and high, in hole pitches.
  wide?: number;
  high?: number;
  file: string;
}

// The code that draws them, without its comments and what else is in its files, and the files it is in.
async function drawnBy(): Promise<{ key: string; inputs: string[] }> {
  const { outputFiles, metafile } = await build({
    stdin: { contents: "export { createPainter } from './src/scene/PartScene.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
    bundle: true, minify: true, format: 'esm', target: 'es2022', external: ['three', 'three/*'], write: false, metafile: true, logLevel: 'silent', absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  });
  const { version } = JSON.parse(readFileSync(new URL('../node_modules/three/package.json', import.meta.url), 'utf8')) as { version: string };
  return { key: `${version} ${outputFiles[0].text}`, inputs: Object.keys(metafile.inputs).map((f) => resolve(STILLS, '../../..', f)) };
}

export async function stillsWanted(): Promise<{ stills: Still[]; inputs: string[] }> {
  const { key, inputs } = await drawnBy();
  const library = libraryOf([], createCatalog(connectEntries(readCatalogFiles().parts), { minReviews: 2, checked: true }).entries());
  const boards = boardsIn(library);
  const named = (s: Omit<Still, 'file'>): Still => {
    const hash = createHash('sha256').update(JSON.stringify([key, SMALL, ABOVE_WIDE, s.kind, s.model, s.wide, s.high])).digest('hex').slice(0, 10);
    return { ...s, file: `${s.id.replaceAll(' ', '-')}${s.kind === 'above' ? '.above' : ''}.${hash}.webp` };
  };
  return {
    stills: [
      ...[...boards, ...modulesIn(library), ...BATTERIES.map(batteryOf)].map(({ id, model }) => named({ id, model, kind: 'small' })),
      ...boards.map(({ id, model, chip }) => {
        const { wide, high } = faceOf(chip!.package, chip!.pins);
        return named({ id, model, kind: 'above', wide: wide * 2, high: high * 2 });
      }),
    ],
    inputs,
  };
}
