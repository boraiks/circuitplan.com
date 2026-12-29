// The site on Cloudflare: the built pages, the reader at /api/read, the photos people choose to
// give at /api/keep, short links at /api/links and /s/, the circuits people posted at /api/community
// (and marked at /api/community/mark), the MCP server for AI clients at /mcp, and the day's
// counts of what is used at /api/usage (usage.ts). The app's own files are answered here too, so
// that only one that was found is kept by browsers (assets.ts).

import { DurableObject } from 'cloudflare:workers';
import { keptIfFound } from './assets.ts';
import { deleteOld, handleKeep, KEEP_CAPS } from './keep.ts';
import type { Bucket } from './keep.ts';
import { capsFrom, giveBack, nameFor, PRICE, READS_A_DAY, spend } from './limits.ts';
import { handleCommunity, handleLink, handleMark, LINK_CAPS, MARK_CAPS, openLink } from './links.ts';
import type { Database } from './links.ts';
import type { Caps } from './limits.ts';
import { handleMcp, MCP_CAPS } from './mcp.ts';
import { fromHere, handleRead } from './read.ts';
import type { ReadEnv } from './read.ts';
import { CATALOG_FILE, libraryFrom } from './tools.ts';
import type { CatalogFiles, Library } from './tools.ts';
import { count, countryOf, eventsOf, handleUsage, USAGE_CAPS } from './usage.ts';
import type { UsageEvent } from './usage.ts';

interface Env extends ReadEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  READS: {
    getByName(name: string): {
      take(network: string, caps: Caps, cents: number): Promise<boolean>;
      giveBack(network: string, cents: number): Promise<boolean>;
      seen(network: string, caps: Caps): Promise<'first' | 'again' | 'no'>;
    };
  };
  // Without it, no photo can be given.
  PHOTOS?: Bucket;
  // Without it, the site shares long links only.
  LINKS?: Database;
}

const DAY = 24 * 60 * 60 * 1000;

// The parts catalog for the MCP server, fetched from the built site once by each copy of the worker.
let library: Promise<Library> | undefined;
function libraryOf(env: Env, url: string): Promise<Library> {
  if (!library) {
    library = env.ASSETS.fetch(new Request(new URL(`/${CATALOG_FILE}`, url))).then(async (r) => {
      if (!r.ok) throw new Error(`The catalog file answered ${r.status}`);
      return libraryFrom((await r.json()) as CatalogFiles);
    });
    // The next request tries again.
    library.catch(() => (library = undefined));
  }
  return library;
}

// What was spent in one day. It is all in one place, so two reads at once can't both take the last of it.
export class Reads extends DurableObject<Env> {
  async take(network: string, caps: Caps, cents: number): Promise<boolean> {
    const { storage } = this.ctx;
    if ((await storage.get('all')) === undefined) await storage.setAlarm(Date.now() + DAY);
    return spend({ get: (k) => storage.get<number>(k), put: (k, n) => storage.put(k, n) }, network, caps, cents);
  }

  // Something taken by mistake, such as a report.
  async giveBack(network: string, cents: number): Promise<boolean> {
    const { storage } = this.ctx;
    return giveBack({ get: (k) => storage.get<number>(k), put: (k, n) => storage.put(k, n) }, network, cents);
  }

  // One more thing a network did today: 'first' if it is its first, 'no' past the limit.
  async seen(network: string, caps: Caps): Promise<'first' | 'again' | 'no'> {
    const { storage } = this.ctx;
    if ((await storage.get('all')) === undefined) await storage.setAlarm(Date.now() + DAY);
    const first = (await storage.get(`n:${network}`)) === undefined;
    if (!(await spend({ get: (k) => storage.get<number>(k), put: (k, n) => storage.put(k, n) }, network, caps, 1))) return 'no';
    return first ? 'first' : 'again';
  }

  // The day is over.
  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const day = new Date().toISOString().slice(0, 10);
    const country = countryOf(request);
    // Counted once the answer has gone: a count that fails is lost, and nothing else is.
    const used = (...events: UsageEvent[]) => ctx.waitUntil(Promise.all(events.map((e) => count(env.LINKS, day, e, country))).catch(() => {}));
    const usedBy = (response: Response): Response => {
      if (response.ok) ctx.waitUntil(response.clone().json().then((a) => Promise.all(eventsOf(a).map((e) => count(env.LINKS, day, e, country)))).catch(() => {}));
      return response;
    };
    if (pathname.startsWith('/assets/')) return keptIfFound(await env.ASSETS.fetch(request));
    if (pathname.startsWith('/s/')) {
      const opened = await openLink(pathname.slice(3), env.LINKS);
      if (opened.headers.get('location') !== '/#/c/') used('open');
      return opened;
    }
    if (pathname === '/api/community') return handleCommunity(url, env.LINKS);
    if (!['/api/read', '/api/keep', '/api/links', '/api/community/mark', '/api/usage', '/mcp'].includes(pathname)) return env.ASSETS.fetch(request);
    // No count, no read: when the counts can't be reached, nothing is spent. `about` counts one
    // thing for the network apart, such as one post it marked.
    const networkName = async () => {
      const address = request.headers.get('cf-connecting-ip');
      return address ? nameFor(address, day, env.ANTHROPIC_API_KEY ?? '') : undefined;
    };
    const take = async (counts: string, caps: Caps, amount: number, about = '') => {
      const network = await networkName();
      if (!network) return false;
      return env.READS.getByName(counts).take(`${network}${about}`, caps, amount);
    };
    // Takes as `take` does, and counts `event` when it could.
    const takeAndCount = async (event: UsageEvent, counts: string, caps: Caps, amount: number) => {
      const taken = await take(counts, caps, amount);
      if (taken) used(event);
      return taken;
    };
    if (pathname === '/api/usage') {
      if (!fromHere(request)) return new Response(null, { status: 403 });
      return handleUsage(request, {
        db: env.LINKS,
        day,
        country,
        take: async () => {
          const network = await networkName();
          return network ? env.READS.getByName(`usage ${day}`).seen(network, USAGE_CAPS) : 'no';
        },
      });
    }
    if (pathname === '/mcp') {
      return handleMcp(request, { library: () => libraryOf(env, request.url), take: () => takeAndCount('mcp', `mcp ${day}`, MCP_CAPS, 1), log: (line) => console.log(line) });
    }
    if (pathname === '/api/links') {
      if (!fromHere(request)) return Response.json({ error: 'bad-request' }, { status: 403 });
      return usedBy(
        await handleLink(request, {
          db: env.LINKS,
          catalog: async () => (await libraryOf(env, request.url)).catalog,
          take: () => take(`links ${day}`, LINK_CAPS, 1),
        }),
      );
    }
    if (pathname === '/api/community/mark') {
      if (!fromHere(request)) return Response.json({ error: 'bad-request' }, { status: 403 });
      return usedBy(
        await handleMark(request, {
          db: env.LINKS,
          catalog: async () => (await libraryOf(env, request.url)).catalog,
          // Once a day for each post and network, and only so many a day for each network.
          take: async (name, mark) => (await take(`marked ${day}`, { network: 1, everyone: Infinity }, 1, ` ${mark} ${name}`)) && take(`marks ${day}`, MARK_CAPS, 1),
          // What it may mark today is not given back, so marking and taking back again and again stops.
          giveBack: async (name, mark) => {
            const network = await networkName();
            return !!network && env.READS.getByName(`marked ${day}`).giveBack(`${network} ${mark} ${name}`, 1);
          },
        }),
      );
    }
    if (pathname === '/api/keep') {
      if (!fromHere(request)) return Response.json({ kept: false }, { status: 403 });
      return handleKeep(request, { bucket: env.PHOTOS, take: () => takeAndCount('keep', `keep ${day}`, KEEP_CAPS, 1) });
    }
    return handleRead(request, env, {
      // The first look is one photo read; the closer look is the costly one.
      take: async (look) => {
        // A photo is counted at its first look, and given back when there is no money left for it.
        const counted = look === 1;
        if (counted && !(await take(`reads ${day}`, { network: READS_A_DAY, everyone: Infinity }, 1))) return false;
        const taken = await take(day, capsFrom(env), PRICE[look]);
        if (counted && !taken) {
          const network = await networkName();
          if (network) await env.READS.getByName(`reads ${day}`).giveBack(network, 1);
        }
        if (taken && look === 1) used('read');
        if (taken && look === 3) used('closer');
        return taken;
      },
      keep: !!env.PHOTOS,
      log: (line) => console.log(line),
    });
  },

  // Once a day.
  async scheduled(_event: unknown, env: Env): Promise<void> {
    if (env.PHOTOS) await deleteOld(env.PHOTOS);
  },
};
