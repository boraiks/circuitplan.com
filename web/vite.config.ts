import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { catalogInBuild } from '../server/catalog-files.ts';
import { linksInDev, mcpInDev, readerInDev } from '../server/dev.ts';
import { connectParts, preloadConnect, stills } from './plugins.ts';
import { REPO } from './src/repo.ts';

// How many stars the repository has, read once when the site is built or the dev server starts,
// so that a visitor's browser never asks GitHub. Offline, or past GitHub's limit of 60 unsigned
// requests an hour (a GITHUB_TOKEN in the build's environment lifts it), there is no number and
// the button shows none. A build machine shares its address with many others, so there the limit
// is often gone before the build asks: the log then says why the number is missing.
async function stars(): Promise<number | null> {
  const token = process.env.GITHUB_TOKEN;
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 1000));
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}`, {
        headers: {
          accept: 'application/vnd.github+json',
          'user-agent': 'circuitplan-build',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const count = ((await res.json()) as { stargazers_count?: unknown }).stargazers_count;
        if (typeof count === 'number') return count;
        why = 'the answer had no star count';
        break;
      }
      const limited = res.headers.get('x-ratelimit-remaining') === '0';
      why = `GitHub answered ${res.status}${limited ? ', past the hourly limit' : ''}${token ? '' : ' (no GITHUB_TOKEN set)'}`;
      if (limited || res.status < 500) break;
    } catch (error) {
      why = error instanceof Error ? error.message : String(error);
    }
  }
  console.warn(`No GitHub star count on the Star button: ${why}.`);
  return null;
}

export default defineConfig(async () => ({
  plugins: [react(), readerInDev(), mcpInDev(), linksInDev(), catalogInBuild(), connectParts(), stills(), preloadConnect()],
  define: { __GITHUB_STARS__: JSON.stringify(await stars()) },
  server: {
    port: 5173,
    // The app imports the core, the catalog and the fixtures from the repository root.
    fs: { allow: ['..'] },
  },
  // JSON goes in whole, as text for JSON.parse(): smaller packed and quicker to read than the same
  // thing as code. The parts catalog is most of it.
  json: { namedExports: false, stringify: true },
  build: {
    rollupOptions: {
      output: {
        // Apart from the app's own code, which changes with nearly every release, each in a file of
        // its own that a returning visitor's browser still has: React, the 3D engine (loaded with the
        // first board shown), the parts catalog, and the small piece of it Connect opens with.
        manualChunks(id: string) {
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/\/node_modules\/three\//.test(id)) return 'three';
          if (/\/catalog\/parts\//.test(id)) return 'catalog';
          if (id === '\0virtual:connect-parts') return 'connect-parts';
          return undefined;
        },
      },
    },
  },
}));
