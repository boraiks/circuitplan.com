// The site on Cloudflare: the built pages, and the reader at /api/read.

import { DurableObject } from 'cloudflare:workers';
import { capsFrom, nameFor, takeRead } from './limits.ts';
import type { Caps } from './limits.ts';
import { handleRead } from './read.ts';
import type { ReadEnv } from './read.ts';

interface Env extends ReadEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  READS: { getByName(name: string): { take(network: string, caps: Caps): Promise<boolean> } };
}

const DAY = 24 * 60 * 60 * 1000;

// One day's counts. They are all in one place, so two reads at once can't both take the last one.
export class Reads extends DurableObject<Env> {
  async take(network: string, caps: Caps): Promise<boolean> {
    const { storage } = this.ctx;
    if ((await storage.get('all')) === undefined) await storage.setAlarm(Date.now() + DAY);
    return takeRead({ get: (k) => storage.get<number>(k), put: (k, n) => storage.put(k, n) }, network, caps);
  }

  // The day is over.
  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== '/api/read') return env.ASSETS.fetch(request);
    const day = new Date().toISOString().slice(0, 10);
    return handleRead(request, env, {
      // No count, no read: when the counts can't be reached, nothing is spent.
      take: async () => {
        const address = request.headers.get('cf-connecting-ip');
        if (!address) return false;
        const network = await nameFor(address, day, env.ANTHROPIC_API_KEY ?? '');
        return env.READS.getByName(day).take(network, capsFrom(env));
      },
      log: (line) => console.log(line),
    });
  },
};
