// Every read costs money, so there are only so many in a day: for one network, and for everyone
// together. A network is not a person. A whole lab can be behind one address, so its share is
// large; what really guards the credit is the limit for everyone.

export interface Caps {
  network: number;
  everyone: number;
}

export const CAPS: Caps = { network: 60, everyone: 300 };

// A number from the settings. Anything that isn't one leaves the limit as it is.
export function capsFrom(env: { READS_PER_NETWORK?: string; READS_PER_DAY?: string }): Caps {
  const number = (text: string | undefined, or: number) => (text !== undefined && /^\d{1,6}$/.test(text.trim()) ? Number(text) : or);
  return { network: number(env.READS_PER_NETWORK, CAPS.network), everyone: number(env.READS_PER_DAY, CAPS.everyone) };
}

// Where one day's counts are kept.
export interface Counts {
  get(key: string): Promise<number | undefined> | number | undefined;
  put(key: string, n: number): Promise<void> | void;
}

// Takes one read, if there is one left.
export async function takeRead(counts: Counts, network: string, caps: Caps): Promise<boolean> {
  const all = (await counts.get('all')) ?? 0;
  const own = (await counts.get(`n:${network}`)) ?? 0;
  if (all >= caps.everyone || own >= caps.network) return false;
  await counts.put('all', all + 1);
  await counts.put(`n:${network}`, own + 1);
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
