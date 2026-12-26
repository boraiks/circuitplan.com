// Draws the pictures the Connect screen opens with (stills.ts) and puts them in src/parts/stills, those no longer
// so taken out: npm run stills -w web. A browser without a window draws them, Edge or Chrome as installed here, or
// the one named in BROWSER; nothing is fetched.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { PICTURE } from './src/parts/pictures.ts';
import { ABOVE_WIDE, SMALL, STILLS, stillsWanted } from './stills.ts';

const QUALITY = 0.86;

const browsers = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];

// Runs in the page: as the app draws them (pictures.ts, connect/above.ts), kept as WebP.
const inPage = `
  import { createPainter } from './src/scene/PartScene.ts';
  let painter;
  const webp = async (url, width, height, quality) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL('image/webp', quality).split(',')[1];
  };
  globalThis.draw = async (s, picture, small, width, quality) => {
    if (s.kind === 'small') return webp((painter ??= createPainter(picture.width, picture.height)).paint(s.model), small.width, small.height, quality);
    const height = Math.round((width * s.high) / s.wide);
    const one = createPainter(width, height);
    const large = one.above(s.model, s.wide);
    one.dispose();
    return webp(large, width, height, quality);
  };`;

async function main() {
  const { stills } = await stillsWanted();
  const { outputFiles } = await build({ stdin: { contents: inPage, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' }, bundle: true, format: 'iife', target: 'es2022', write: false, logLevel: 'error' });
  const program = browsers.find((b) => b && existsSync(b));
  if (!program) throw new Error('No Edge or Chrome here: name one in BROWSER.');
  const profile = mkdtempSync(join(tmpdir(), 'stills-'));
  const browser = spawn(program, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--force-device-scale-factor=2', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const port = await new Promise<string>((ok, no) => {
      let said = '';
      browser.stderr.on('data', (d) => {
        said += String(d);
        const at = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(said);
        if (at) ok(at[1]);
      });
      browser.on('exit', () => no(new Error('The browser did not start.')));
    });
    let page: { type: string; webSocketDebuggerUrl: string } | undefined;
    while (!page) page = ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((t) => t.type === 'page');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok) => (socket.onopen = ok));
    let n = 0;
    const send = (method: string, params: object = {}) =>
      new Promise<string>((ok, no) => {
        const id = ++n;
        const heard = (e: MessageEvent) => {
          const answer = JSON.parse(String(e.data));
          if (answer.id !== id) return;
          socket.removeEventListener('message', heard);
          const wrong = answer.error ?? answer.result.exceptionDetails;
          if (wrong) no(new Error(JSON.stringify(wrong).slice(0, 600)));
          else ok(answer.result.result?.value);
        };
        socket.addEventListener('message', heard);
        socket.send(JSON.stringify({ id, method, params }));
      });
    const run = (expression: string) => send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    await run(outputFiles[0].text);
    mkdirSync(STILLS, { recursive: true });
    let bytes = 0;
    for (const s of stills) {
      const file = Buffer.from(await run(`draw(${JSON.stringify(s)}, ${JSON.stringify(PICTURE)}, ${JSON.stringify(SMALL)}, ${ABOVE_WIDE}, ${QUALITY})`), 'base64');
      bytes += file.length;
      writeFileSync(STILLS + s.file, file);
    }
    const now = new Set(stills.map((s) => s.file));
    for (const f of readdirSync(STILLS)) if (!now.has(f)) rmSync(STILLS + f);
    console.log(`${stills.length} pictures, ${Math.round(bytes / 1000)} kB.`);
    // By its own way out it takes its helpers along.
    const gone = new Promise((ok) => browser.once('exit', ok));
    void send('Browser.close').catch(() => {});
    await Promise.race([gone, new Promise((ok) => setTimeout(ok, 5000))]);
  } finally {
    browser.kill();
    // Windows lets go of its files a moment later.
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // A folder in the temporary files that is left is no harm.
    }
  }
}

await main();
process.exit();
