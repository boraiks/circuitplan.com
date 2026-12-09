// Every look at a picture costs money, so there is only so much to spend in a day: for one network,
// and for everyone together. A network is not a person. A whole lab can be behind one address, so
// its share is large; what really guards the credit is the limit for everyone.

import type { Look } from './protocol.ts';

// In cents.
export interface Caps {
  network: number;
  everyone: number;
}

export const CAPS: Caps = { network: 40, everyone: 200 };

// What a look costs, on the safe side of what was measured on hand-drawn photos: 0.4 to 0.5 cents
// for a look by Haiku, 5 to 10 for one by Sonnet.
// The quick look at which way the page lies thinks little and says one number.
export const PRICE: Record<Look, number> = { 0: 0.1, 1: 0.6, 2: 0.6, 3: 10 };

// A number from the settings. Anything that isn't one leaves the limit as it is.
export function capsFrom(env: { CENTS_PER_NETWORK?: string; CENTS_PER_DAY?: string }): Caps {
  const number = (text: string | undefined, or: number) => (text !== undefined && /^\d{1,6}$/.test(text.trim()) ? Number(text) : or);
  return { network: number(env.CENTS_PER_NETWORK, CAPS.network), everyone: number(env.CENTS_PER_DAY, CAPS.everyone) };
}

// Where what was spent in a day is kept.
export interface Counts {
  get(key: string): Promise<number | undefined> | number | undefined;
  put(key: string, n: number): Promise<void> | void;
}

// Takes what a look costs, if that much is left.
export async function spend(counts: Counts, network: string, caps: Caps, cents: number): Promise<boolean> {
  const all = (await counts.get('all')) ?? 0;
  const own = (await counts.get(`n:${network}`)) ?? 0;
  if (all + cents > caps.everyone || own + cents > caps.network) return false;
  await counts.put('all', all + cents);
  await counts.put(`n:${network}`, own + cents);
  return true;
}

// Gives back what was taken, if the network has that much on the day's count.
export async function giveBack(counts: Counts, network: string, cents: number): Promise<boolean> {
  const own = (await counts.get(`n:${network}`)) ?? 0;
  if (own < cents) return false;
  const all = (await counts.get('all')) ?? 0;
  await counts.put('all', Math.max(0, all - cents));
  await counts.put(`n:${network}`, own - cents);
  return true;
}

// The part of an address that stands for one network: an IPv6 connection has a whole block of
// addresses to itself.
export function networkOf(address: string): string {
  if (!address.includes(':')) return address;
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':');
}

// Addresses are not kept. This stands in for one, and is another one tomorrow.
export async function nameFor(address: string, day: string, secret: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sum = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(`${day} ${networkOf(address)}`)));
  return [...sum.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
