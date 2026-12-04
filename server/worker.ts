// The site on Cloudflare: the built pages, the reader at /api/read, and the photos people choose to
// give at /api/keep.

import { DurableObject } from 'cloudflare:workers';
import { deleteOld, handleKeep, KEEP_CAPS } from './keep.ts';
import type { Bucket } from './keep.ts';
import { capsFrom, nameFor, PRICE, spend } from './limits.ts';
import type { Caps } from './limits.ts';
import { fromHere, handleRead } from './read.ts';
import type { ReadEnv } from './read.ts';

interface Env extends ReadEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  READS: { getByName(name: string): { take(network: string, caps: Caps, cents: number): Promise<boolean> } };
  // Without it, no photo can be given.
  PHOTOS?: Bucket;
}

const DAY = 24 * 60 * 60 * 1000;

// What was spent in one day. It is all in one place, so two reads at once can't both take the last of it.
export class Reads extends DurableObject<Env> {
  async take(network: string, caps: Caps, cents: number): Promise<boolean> {
    const { storage } = this.ctx;
    if ((await storage.get('all')) === undefined) await storage.setAlarm(Date.now() + DAY);
    return spend({ get: (k) => storage.get<number>(k), put: (k, n) => storage.put(k, n) }, network, caps, cents);
  }

  // The day is over.
  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api/read' && pathname !== '/api/keep') return env.ASSETS.fetch(request);
    const day = new Date().toISOString().slice(0, 10);
    // No count, no read: when the counts can't be reached, nothing is spent.
    const take = async (counts: string, caps: Caps, amount: number) => {
      const address = request.headers.get('cf-connecting-ip');
      if (!address) return false;
      const network = await nameFor(address, day, env.ANTHROPIC_API_KEY ?? '');
      return env.READS.getByName(counts).take(network, caps, amount);
    };
    if (pathname === '/api/keep') {
      if (!fromHere(request)) return Response.json({ kept: false }, { status: 403 });
      return handleKeep(request, { bucket: env.PHOTOS, take: () => take(`keep ${day}`, KEEP_CAPS, 1) });
    }
    return handleRead(request, env, {
      take: (look) => take(day, capsFrom(env), PRICE[look]),
      keep: !!env.PHOTOS,
      log: (line) => console.log(line),
    });
  },

  // Once a day.
  async scheduled(_event: unknown, env: Env): Promise<void> {
    if (env.PHOTOS) await deleteOld(env.PHOTOS);
  },
};
