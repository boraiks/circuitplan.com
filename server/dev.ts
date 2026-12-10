// The reader on your own computer, while developing: /api/read on the Vite server. The key is read
// from .env.local in the repository root, each time, so a change there needs no restart. The MCP
// server at /mcp, with the catalog read from its files. And short links, the community and the
// usage counts, kept in memory until the dev server stops.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseEnv } from 'node:util';
import type { Plugin } from 'vite';
import { readCatalogFiles } from './catalog-files.ts';
import { capsFrom, PRICE, spend } from './limits.ts';
import { handleCommunity, handleLink, handleMark, openLink } from './links.ts';
import { handleMcp, MCP_CAPS } from './mcp.ts';
import { handleRead } from './read.ts';
import { d1On } from './sqlite.ts';
import { handleUsage } from './usage.ts';
import type { ReadEnv } from './read.ts';
import { libraryFrom } from './tools.ts';
import type { Library } from './tools.ts';

// Only this file, never what the machine has set: it must be plain whose credit is spent.
function settings(): ReadEnv {
  try {
    return parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').replace(/^﻿/, '')) as ReadEnv;
  } catch {
    return {};
  }
}

async function asRequest(req: IncomingMessage, path: string, signal: AbortSignal): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string' && !name.startsWith(':')) headers.set(name, value);
  const withBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(`http://${req.headers.host}${path}`, { method: req.method, headers, body: withBody ? Buffer.concat(chunks) : undefined, signal });
}

async function answer(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(await response.text());
}

type Middlewares = { use: (path: string, f: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => unknown };

// Nothing is returned: Vite would take a returned function for one to call later. Only the path
// itself is served, as on Cloudflare: /mcp, and not /mcp/anything.
function mount(middlewares: Middlewares, path: string, serve: (req: IncomingMessage, res: ServerResponse) => Promise<void>): void {
  middlewares.use(path, (req, res, next) => {
    if (!/^\/?(\?.*)?$/.test(req.url ?? '')) return next();
    serve(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });
}

export function readerInDev(): Plugin {
  const counts = new Map<string, number>();
  const serve = async (req: IncomingMessage, res: ServerResponse) => {
    const gone = new AbortController();
    res.on('close', () => !res.writableEnded && gone.abort());
    const env = settings();
    const day = new Date().toISOString().slice(0, 10);
    const response = await handleRead(await asRequest(req, '/api/read', gone.signal), env, {
      take: (look) => spend({ get: (k) => counts.get(day + k), put: (k, n) => void counts.set(day + k, n) }, 'here', { ...capsFrom(env), network: Infinity }, PRICE[look]),
      log: (line) => console.log(line),
    });
    await answer(res, response);
  };
  return {
    name: 'circuitplan-reader',
    configureServer: (server) => mount(server.middlewares, '/api/read', serve),
    configurePreviewServer: (server) => mount(server.middlewares, '/api/read', serve),
  };
}

export function mcpInDev(): Plugin {
  const counts = new Map<string, number>();
  // Read once: a change to a part's file needs a restart of the dev server.
  let library: Library | undefined;
  const serve = async (req: IncomingMessage, res: ServerResponse) => {
    const gone = new AbortController();
    res.on('close', () => !res.writableEnded && gone.abort());
    const day = new Date().toISOString().slice(0, 10);
    const response = await handleMcp(await asRequest(req, '/mcp', gone.signal), {
      library: async () => (library ??= libraryFrom(readCatalogFiles())),
      take: () => spend({ get: (k) => counts.get(day + k), put: (k, n) => void counts.set(day + k, n) }, 'here', { ...MCP_CAPS, network: Infinity }, 1),
      log: (line) => console.log(line),
    });
    await answer(res, response);
  };
  return {
    name: 'circuitplan-mcp',
    configureServer: (server) => mount(server.middlewares, '/mcp', serve),
    configurePreviewServer: (server) => mount(server.middlewares, '/mcp', serve),
  };
}

export function linksInDev(): Plugin {
  const db = d1On(new DatabaseSync(':memory:'));
  let library: Library | undefined;
  const catalog = async () => (library ??= libraryFrom(readCatalogFiles())).catalog;
  const use = (middlewares: Middlewares) => {
    mount(middlewares, '/api/links', async (req, res) => {
      const gone = new AbortController();
      await answer(res, await handleLink(await asRequest(req, '/api/links', gone.signal), { db, catalog, take: async () => true }));
    });
    mount(middlewares, '/api/community/mark', async (req, res) => {
      const gone = new AbortController();
      await answer(res, await handleMark(await asRequest(req, '/api/community/mark', gone.signal), { db, catalog, take: async () => true, giveBack: async () => true }));
    });
    mount(middlewares, '/api/usage', async (req, res) => {
      const gone = new AbortController();
      const day = new Date().toISOString().slice(0, 10);
      await answer(res, await handleUsage(await asRequest(req, '/api/usage', gone.signal), { db, day, country: 'XX', take: async () => 'again' }));
    });
    mount(middlewares, '/api/community', async (req, res) => answer(res, await handleCommunity(new URL(`http://${req.headers.host}/api/community${req.url ?? ''}`), db)));
    middlewares.use('/s', (req, res, next) => {
      const name = /^\/([^/?]*)$/.exec(req.url ?? '')?.[1];
      if (name === undefined) return next();
      openLink(name, db).then((r) => answer(res, r), next);
    });
  };
  return {
    name: 'circuitplan-links',
    configureServer: (server) => use(server.middlewares),
    configurePreviewServer: (server) => use(server.middlewares),
  };
}
