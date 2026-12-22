// What the start page says when a file, a picture or a link does not open: on the sheet, right above
// the button just used, and said by a screen reader.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareImage } from '../src/read/image.ts';

// The sheet as it is first shown, made by the tools the site is built with.
async function load(): Promise<(error: string) => string> {
  const { build } = await import('vite');
  const src = (path: string) => fileURLToPath(new URL(`../src/${path}`, import.meta.url)).replaceAll('\\', '/');
  const entry = 'virtual:sheet';
  const made = await build({
    configFile: false,
    logLevel: 'silent',
    root: fileURLToPath(new URL('..', import.meta.url)),
    publicDir: false,
    ssr: { noExternal: true },
    build: { ssr: true, write: false, rollupOptions: { input: entry, external: [/PaperToBoardLive/] } },
    esbuild: { jsx: 'automatic' },
    plugins: [
      {
        name: 'sheet',
        resolveId: (id) => (id === entry ? `\0${entry}` : undefined),
        load: (id) =>
          id === `\0${entry}`
            ? `import { createElement } from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { Stage } from '${src('start/PaperToBoard.tsx')}'; export const render = (error) => renderToStaticMarkup(createElement(Stage, { error, onFiles() {}, onDraw() {} }));`
            : undefined,
      },
    ],
  });
  const out = (Array.isArray(made) ? made[0] : made) as { output: { code?: string }[] };
  const { render } = await import(`data:text/javascript;base64,${Buffer.from(out.output[0].code!).toString('base64')}`);
  return render;
}
const sheet = await load();

test('the message is an alert on the sheet, right above the main button', () => {
  const html = sheet('This link is broken. Ask for it again.');
  assert.match(html, /<div class="sheet-error" role="alert"><p>This link is broken\. Ask for it again\.<\/p><\/div><div class="sheet-actions"><button class="sheet-go">/);
});

test('with nothing to say the alert is there, empty, so that what comes into it is said', () => {
  assert.match(sheet(''), /<div class="sheet-error" role="alert"><\/div>/);
});

test('the start page hands every message to the sheet and shows none of its own', () => {
  const page = readFileSync(new URL('../src/start/StartScreen.tsx', import.meta.url), 'utf8');
  assert.match(page, /<PaperToBoard [^>]*error=\{imageError\}/);
  assert.ok(!page.includes('role="alert"'));
  assert.match(readFileSync(new URL('../src/start/PaperToBoardLive.tsx', import.meta.url), 'utf8'), /error=\{error\}/);
});

test('a file that is no picture says so in one short line', async () => {
  await assert.rejects(prepareImage(new Blob(['hello'], { type: 'text/plain' })), { message: 'That file is not a picture or a schematic. Try a photo or a screenshot.' });
});

test('the messages for files that do not open are short', () => {
  const said = ['web/src/read/image.ts', 'core/src/import.ts', 'core/src/kicad.ts', 'core/src/ltspice.ts', 'core/src/spice.ts'].flatMap((path) =>
    [...readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').matchAll(/(?:(?:ImageError|ImportError)\(\s*|[?:] |KICAD5 = )(?:'([A-Z][^']+\.)'|"([A-Z][^"]+\.)")/g)].map((m) => m[1] ?? m[2]),
  );
  assert.ok(said.length > 12, String(said.length));
  for (const line of said) assert.ok(line.length <= 85, `${line.length}: ${line}`);
});
