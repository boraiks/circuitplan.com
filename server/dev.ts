// The reader on your own computer, while developing: /api/read on the Vite server. The key is read
// from .env.local in the repository root, each time, so a change there needs no restart.

import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseEnv } from 'node:util';
import type { Plugin } from 'vite';
import { capsFrom, PRICE, spend } from './limits.ts';
import { handleRead } from './read.ts';
import type { ReadEnv } from './read.ts';

// Only this file, never what the machine has set: it must be plain whose credit is spent.
function settings(): ReadEnv {
  try {
    return parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').replace(/^﻿/, '')) as ReadEnv;
  } catch {
    return {};
  }
}

async function asRequest(req: IncomingMessage, signal: AbortSignal): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string' && !name.startsWith(':')) headers.set(name, value);
  const withBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(`http://${req.headers.host}/api/read`, { method: req.method, headers, body: withBody ? Buffer.concat(chunks) : undefined, signal });
}

export function readerInDev(): Plugin {
  const counts = new Map<string, number>();
  const serve = async (req: IncomingMessage, res: ServerResponse) => {
    const gone = new AbortController();
    res.on('close', () => !res.writableEnded && gone.abort());
    const env = settings();
    const day = new Date().toISOString().slice(0, 10);
    const answer = await handleRead(await asRequest(req, gone.signal), env, {
      take: (look) => spend({ get: (k) => counts.get(day + k), put: (k, n) => void counts.set(day + k, n) }, 'here', { ...capsFrom(env), network: Infinity }, PRICE[look]),
      log: (line) => console.log(line),
    });
    res.statusCode = answer.status;
    answer.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(await answer.text());
  };
  // Nothing is returned: Vite would take a returned function for one to call later.
  const use = (middlewares: { use: (path: string, f: (req: IncomingMessage, res: ServerResponse) => void) => unknown }): void => {
    middlewares.use('/api/read', (req, res) => {
      serve(req, res).catch(() => {
        res.statusCode = 500;
        res.end();
      });
    });
  };
  return {
    name: 'circuitplan-reader',
    configureServer: (server) => use(server.middlewares),
    configurePreviewServer: (server) => use(server.middlewares),
  };
}
