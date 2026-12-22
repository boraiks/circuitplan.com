// Photos people chose to give, to make reading better: only with their tick, each with the circuit
// that was read from it and the one they built after checking it. Nothing says who they are, and
// after a year they are deleted.

import type { KeepAnswer } from './protocol.ts';

// The little of a Cloudflare R2 bucket that is used here.
export interface Bucket {
  head(key: string): Promise<unknown>;
  put(key: string, value: ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  list(options?: { limit?: number }): Promise<{ objects: { key: string }[] }>;
  delete(keys: string[]): Promise<void>;
}

export interface KeepOptions {
  bucket: Bucket | undefined;
  // Takes one photo from what may be kept today. False when that is used up.
  take: () => Promise<boolean>;
  now?: Date;
}

// Photos a day. Storage is free up to 10 GB, and a whole year of the largest ones stays below that:
// a test makes sure of it.
export const KEEP_CAPS = { network: 5, everyone: 20 };
export const KEEP_DAYS = 365;

// In bytes. The site's own photos are at most 1600 pixels a side, mostly half of this.
export const MAX_PHOTO = 1_200_000;
export const MAX_CIRCUIT = 50_000;
const NAME = /^\d{4}-\d\d-\d\d\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const day = (at: Date) => at.toISOString().slice(0, 10);
const answer = (body: KeepAnswer, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const no = (status: number) => answer({ kept: false }, status);

async function photo(request: Request, bucket: Bucket, { take, now = new Date() }: KeepOptions): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_PHOTO) return no(413);
  const bytes = await request.arrayBuffer();
  const start = new Uint8Array(bytes.slice(0, 3));
  if (bytes.byteLength > MAX_PHOTO || start[0] !== 0xff || start[1] !== 0xd8 || start[2] !== 0xff) return no(400);
  if (!(await take())) return no(429);
  const name = `${day(now)}/${crypto.randomUUID()}`;
  await bucket.put(`${name}.jpg`, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  return answer({ kept: true, name });
}

async function circuit(request: Request, bucket: Bucket): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_CIRCUIT) return no(413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_CIRCUIT) return no(413);
  let body: { name?: unknown; at?: unknown; circuit?: { parts?: unknown } | null };
  try {
    body = JSON.parse(text);
  } catch {
    return no(400);
  }
  const { name, at } = body ?? {};
  if (typeof name !== 'string' || !NAME.test(name) || (at !== 'read' && at !== 'built') || !Array.isArray(body.circuit?.parts)) return no(400);
  // It goes with a photo, and only once.
  const key = `${name}-${at}.json`;
  if (!(await bucket.head(`${name}.jpg`)) || (await bucket.head(key))) return no(409);
  await bucket.put(key, JSON.stringify(body.circuit), { httpMetadata: { contentType: 'application/json' } });
  return answer({ kept: true, name });
}

// The caller has made sure that it is the site itself that asks.
export async function handleKeep(request: Request, options: KeepOptions): Promise<Response> {
  if (request.method !== 'POST') return no(405);
  if (!options.bucket) return no(503);
  const type = request.headers.get('content-type') ?? '';
  if (type === 'image/jpeg') return photo(request, options.bucket, options);
  if (type.startsWith('application/json')) return circuit(request, options.bucket);
  return no(400);
}

// Run once a day. The names begin with their day, and the oldest are listed first.
export async function deleteOld(bucket: Bucket, now = new Date()): Promise<number> {
  const limit = day(new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000));
  const { objects } = await bucket.list({ limit: 1000 });
  const old = objects.map((o) => o.key).filter((key) => key.slice(0, 10) < limit);
  if (old.length) await bucket.delete(old);
  return old.length;
}
