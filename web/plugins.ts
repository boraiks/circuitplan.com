// What the build and the dev server do so that the Connect screen opens fast: its own small piece of the catalog,
// its pictures drawn ahead, and a link right to it fetched with the page.

import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, Rollup, ViteDevServer } from 'vite';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const CATALOG = resolve(here('../catalog/')) + sep;
const PICTURES = resolve(here('./src/parts/stills/')) + sep;
// Loaded only when asked for, and past Vite, which would start the dev server anew at every change to one of the app's
// files these read.
const connectPiece = async () => ((await import(new URL('./connect-parts.ts', import.meta.url).href)) as typeof import('./connect-parts.ts')).connectPiece();
const stillsWanted = async () => ((await import(new URL('./stills.ts', import.meta.url).href)) as typeof import('./stills.ts')).stillsWanted();

const own = (id: string) => `\0${id}`;
// Made again at the next load of the page.
const forget = (id: string, server: ViteDevServer) => {
  const module = server.moduleGraph.getModuleById(own(id));
  if (module) server.moduleGraph.invalidateModule(module);
};

const PARTS = 'virtual:connect-parts';
export const connectParts = (): Plugin => ({
  name: 'circuitplan-connect-parts',
  resolveId: (id) => (id === PARTS ? own(PARTS) : undefined),
  // As text for JSON.parse(), like the catalog itself (vite.config.ts).
  load: async (id) => (id === own(PARTS) ? `export default JSON.parse(${JSON.stringify(JSON.stringify(await connectPiece()))});` : undefined),
  handleHotUpdate({ file, server }) {
    if (resolve(file).startsWith(CATALOG)) forget(PARTS, server);
  },
});

const STILLS = 'virtual:stills';
export function stills(): Plugin {
  let from: string[] = [];
  return {
    name: 'circuitplan-stills',
    resolveId: (id) => (id === STILLS ? own(STILLS) : undefined),
    async load(id) {
      if (id !== own(STILLS)) return undefined;
      const { stills: wanted, inputs } = await stillsWanted();
      from = inputs;
      const there = wanted.filter((s) => existsSync(PICTURES + s.file));
      if (there.length < wanted.length) this.warn(`${wanted.length - there.length} pictures of the Connect screen are not drawn ahead: npm run stills -w web`);
      const list = (kind: string) => `{${there.map((s, i) => (s.kind === kind ? `${JSON.stringify(s.id)}: s${i},` : '')).join('')}}`;
      return `${there.map((s, i) => `import s${i} from ${JSON.stringify(`${PICTURES.replaceAll('\\', '/')}${s.file}?url&no-inline`)};`).join('\n')}\nexport default { small: ${list('small')}, above: ${list('above')} };`;
    },
    // On the dev server a model that is changed is drawn by the browser again.
    handleHotUpdate({ file, server }) {
      const f = resolve(file);
      if (from.includes(f) || f.startsWith(CATALOG) || f.startsWith(PICTURES)) forget(STILLS, server);
    },
  };
}

// A link right to the Connect screen (#/connect, or one with parts in it) starts to fetch that screen with the page
// itself. Otherwise a browser hears of its files only once the app has come and started: one more trip over the
// network for each, on a phone a third of a second. The part after the # is known only in the browser, so a line of
// the page's own script asks for them, after the page's own files. For every other address the page is as it was.

const SCREEN = '/src/connect/ConnectScreen.tsx';

// The files of a chunk and of all it can't start without.
export function filesOf(bundle: Rollup.OutputBundle, first: Rollup.OutputChunk): string[] {
  const files = new Set<string>();
  const take = (name: string) => {
    if (files.has(name)) return;
    files.add(name);
    const c = bundle[name];
    if (c?.type === 'chunk') c.imports.forEach(take);
  };
  take(first.fileName);
  return [...files];
}
export const chunkOf = (bundle: Rollup.OutputBundle, module: string): Rollup.OutputChunk | undefined =>
  Object.values(bundle).find((c): c is Rollup.OutputChunk => c.type === 'chunk' && c.moduleIds.some((m) => m.replaceAll('\\', '/').endsWith(module)));

export function preloadConnect(): Plugin {
  return {
    name: 'circuitplan-preload-connect',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, chunk }) {
        const screen = bundle && chunkOf(bundle, SCREEN);
        if (!bundle || !screen || !chunk) throw new Error('The Connect screen is in no chunk.');
        // The page asks for the app's own files already.
        const own = new Set(filesOf(bundle, chunk));
        const files = filesOf(bundle, screen).filter((f) => !own.has(f));
        // The picture of the board a link names.
        const boards = Object.fromEntries(Object.values(bundle).flatMap((a) => {
          const id = a.type === 'asset' ? /([^/]+)\.above\.[^/]+\.webp$/.exec(a.originalFileNames[0] ?? '')?.[1] : undefined;
          return id ? [[id, a.fileName]] : [];
        }));
        const script = `(function(){var h=location.hash;if(!/^#\\/connect(\\?|$)/.test(h))return;function get(f,rel,as){var l=document.createElement('link');l.rel=rel;l.fetchPriority='low';if(as)l.as=as;else l.crossOrigin='';l.href='/'+f;document.head.appendChild(l)}${JSON.stringify(files)}.forEach(function(f){get(f,'modulepreload')});var b=${JSON.stringify(boards)};for(var i in b)if(h.split(/[=,]/).indexOf(i)>0)get(b[i],'preload','image')})()`;
        // Before the page's own files: after the styles, the script would wait for them.
        return html.replace('<script type="module"', () => `<script>${script}</script>\n    <script type="module"`);
      },
    },
  };
}
