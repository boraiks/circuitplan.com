import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { catalogInBuild } from '../server/catalog-files.ts';
import { linksInDev, mcpInDev, readerInDev } from '../server/dev.ts';
import { REPO } from './src/repo.ts';

// How many stars the repository has, read once when the site is built or the dev server starts,
// so that a visitor's browser never asks GitHub. Offline, or past GitHub's limit of 60 unsigned
// requests an hour (a GITHUB_TOKEN in the build's environment lifts it), there is no number and
// the button shows none.
async function stars(): Promise<number | null> {
  try {
    const token = process.env.GITHUB_TOKEN;
    const res = await fetch(`https://api.github.com/repos/${REPO}`, {
      headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const count = ((await res.json()) as { stargazers_count?: unknown }).stargazers_count;
    return typeof count === 'number' ? count : null;
  } catch {
    return null;
  }
}

export default defineConfig(async () => ({
  plugins: [react(), readerInDev(), mcpInDev(), linksInDev(), catalogInBuild()],
  define: { __GITHUB_STARS__: JSON.stringify(await stars()) },
  server: {
    port: 5173,
    // The app imports the core, the catalog and the fixtures from the repository root.
    fs: { allow: ['..'] },
  },
  build: {
    rollupOptions: {
      output: {
        // Apart from the app's own code, which changes with nearly every release, each in a file of
        // its own that a returning visitor's browser still has: React, the 3D engine (loaded with the
        // first board shown) and the parts catalog.
        manualChunks(id: string) {
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/\/node_modules\/three\//.test(id)) return 'three';
          if (/\/catalog\/parts\//.test(id)) return 'catalog';
          return undefined;
        },
      },
    },
  },
}));
