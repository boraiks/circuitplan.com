// The numbers for sponsors: the day's counts (usage.ts) and the links, fetched from the D1 database on
// Cloudflare with a token that can only read, kept on this computer, and drawn as one page.
//
//   npm run numbers                fetch, keep it in launch/numbers/, draw launch/numbers/report.html
//   npm run numbers -- --sample    the same page from made-up numbers, which it says in large letters
//   npm run numbers -- --from launch/numbers/latest.json    again from the copy kept last
//
// The account and the token are read from .env.local: CLOUDFLARE_ACCOUNT_ID, and CLOUDFLARE_D1_TOKEN, a
// token that can only read (D1 Read, and Analytics Read for the visitors); docs/numbers.md says how to make
// one. With CLOUDFLARE_ZONE_ID too, it also fetches the site's daily visitors from Cloudflare's analytics,
// which keeps only so many days; every copy keeps them, and the page puts all the copies together. The
// token is never printed, and goes nowhere but api.cloudflare.com.
//
// Numbers from other places, such as GitHub's traffic, go in launch/numbers/before.json, and the page
// shows them apart (Before, below, has its shape):
//   { "title": "On GitHub", "days": [{ "day": "2026-12-07", "Views": 763 }], "tables": [...], "tiles": [...] }

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { PRICE } from './limits.ts';

export interface UsageRow {
  day: string;
  event: string;
  detail: string;
  country: string;
  n: number;
}
export interface Snapshot {
  taken: string;
  sample?: boolean;
  usage: UsageRow[];
  // Circuits shared, by the day each was first shared; posts by the day posted, with how many said
  // each works.
  shares: { day: string; n: number }[];
  posts: { day: string; n: number; built: number }[];
  // The site's visitors a day, from Cloudflare's analytics, put together from every copy kept.
  visitors?: Visitors[];
}
export interface Visitors {
  day: string;
  uniques: number;
  pageViews: number;
  requests: number;
}
export interface Before {
  title?: string;
  note?: string;
  // A line chart for each name.
  days: ({ day: string } & Record<string, number | string>)[];
  // Bars, one a row: a name, a number, and a note for the tooltip and the table.
  tables?: { title: string; note?: string; label: string; unit: string; rows: [string, number, string?][] }[];
  tiles?: [string, number, string?][];
}

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('launch/numbers/', ROOT);

// ---- fetching ----

function settings(): Record<string, string | undefined> {
  try {
    return parseEnv(readFileSync(new URL('.env.local', ROOT), 'utf8').replace(/^﻿/, ''));
  } catch {
    return {};
  }
}

const DAY_SECONDS = 86_400;

async function graphql<T>(token: string, query: string, variables: Record<string, string>): Promise<T> {
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await r.json().catch(() => ({}))) as { data?: T | null; errors?: { message?: string }[] | null };
  if (body.errors?.length || !body.data) throw new Error(`Cloudflare said: ${(body.errors ?? []).map((e) => e.message).join('; ') || `answer ${r.status}`}`);
  return body.data;
}

// The site's visitors a day, as far back as Cloudflare keeps them, up to today so far.
export async function fetchVisitors(token: string, zone: string, today = new Date().toISOString().slice(0, 10)): Promise<Visitors[]> {
  type Settings = { viewer: { zones: { settings: { httpRequests1dGroups: { enabled: boolean; maxDuration: number; notOlderThan: number } } }[] } };
  const limits = (await graphql<Settings>(token, 'query ($zone: string!) { viewer { zones(filter: { zoneTag: $zone }) { settings { httpRequests1dGroups { enabled maxDuration notOlderThan } } } } }', { zone })).viewer.zones[0]
    ?.settings.httpRequests1dGroups;
  if (!limits?.enabled) throw new Error('Cloudflare keeps no daily visitors for this zone.');
  const back = Math.min(Math.floor(limits.notOlderThan / DAY_SECONDS) - 1, 366);
  const span = Math.max(1, Math.floor(limits.maxDuration / DAY_SECONDS));
  const at = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
  type Groups = { viewer: { zones: { httpRequests1dGroups: { dimensions: { date: string }; sum: { requests: number; pageViews: number }; uniq: { uniques: number } }[] }[] } };
  const out: Visitors[] = [];
  for (let from = -back; from <= 0; from += span) {
    const to = Math.min(from + span - 1, 0);
    const data = await graphql<Groups>(
      token,
      'query ($zone: string!, $from: Date!, $to: Date!) { viewer { zones(filter: { zoneTag: $zone }) { httpRequests1dGroups(limit: 400, filter: { date_geq: $from, date_leq: $to }, orderBy: [date_ASC]) { dimensions { date } sum { requests pageViews } uniq { uniques } } } } }',
      { zone, from: at(from), to: at(to) },
    );
    for (const g of data.viewer.zones[0]?.httpRequests1dGroups ?? []) out.push({ day: g.dimensions.date, uniques: g.uniq.uniques, pageViews: g.sum.pageViews, requests: g.sum.requests });
  }
  return out;
}

// Visitors from every copy, a later copy's day over an earlier one's.
export function mergeVisitors(copies: Snapshot[]): Visitors[] {
  const days = new Map<string, Visitors>();
  for (const c of [...copies].sort((a, b) => a.taken.localeCompare(b.taken))) for (const v of c.visitors ?? []) days.set(v.day, v);
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export async function fetchSnapshot(env = settings(), wrangler = readFileSync(new URL('wrangler.jsonc', ROOT), 'utf8'), say = console.log): Promise<Snapshot> {
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_D1_TOKEN?.trim();
  if (!account || !token) throw new Error('Put CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_D1_TOKEN in .env.local (see docs/numbers.md).');
  const database = /"database_id":\s*"([^"]+)"/.exec(wrangler)?.[1];
  if (!database) throw new Error('No database_id in wrangler.jsonc.');
  const query = async <T>(sql: string): Promise<T[]> => {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sql }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await r.json().catch(() => ({}))) as { success?: boolean; errors?: { message?: string }[]; result?: { results?: T[] }[] };
    if (!body.success) {
      const why = (body.errors ?? []).map((e) => e.message).join('; ') || `answer ${r.status}`;
      if (/no such table/.test(why)) return [];
      throw new Error(`Cloudflare said: ${why}`);
    }
    return body.result?.[0]?.results ?? [];
  };
  const snapshot: Snapshot = {
    taken: new Date().toISOString(),
    usage: await query<UsageRow>('SELECT day, event, detail, country, n FROM usage ORDER BY day'),
    shares: await query('SELECT made AS day, COUNT(*) AS n FROM links GROUP BY made ORDER BY made'),
    posts: await query("SELECT substr(posted, 1, 10) AS day, COUNT(*) AS n, SUM(built) AS built FROM links WHERE listed >= 1 AND posted != '' GROUP BY day ORDER BY day"),
  };
  const zone = env.CLOUDFLARE_ZONE_ID?.trim();
  if (!zone) say('No CLOUDFLARE_ZONE_ID in .env.local, so no visitors from Cloudflare this time.');
  else {
    try {
      snapshot.visitors = await fetchVisitors(token, zone, snapshot.taken.slice(0, 10));
    } catch (e) {
      say(`No visitors from Cloudflare this time. ${e instanceof Error ? e.message : e}`);
    }
  }
  return snapshot;
}

// Made-up numbers in the shape of real ones, the same every time.
export function sampleSnapshot(): Snapshot {
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const days = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 11, 11 + i)).toISOString().slice(0, 10));
  const countries: [string, number][] = [['KR', 0.24], ['US', 0.22], ['TR', 0.12], ['JP', 0.09], ['DE', 0.06], ['IN', 0.06], ['GB', 0.05], ['BR', 0.04], ['FR', 0.03], ['CA', 0.03], ['ES', 0.02], ['XX', 0.04]];
  const usage: UsageRow[] = [];
  const add = (day: string, event: string, country: string, n: number, detail = '') => n > 0 && usage.push({ day, event, detail, country, n: Math.round(n) });
  days.forEach((day, i) => {
    const weekend = [0, 6].includes(new Date(day).getUTCDay()) ? 0.7 : 1;
    const people = (140 + i * 6) * weekend * (0.85 + random() * 0.3);
    for (const [country, share] of countries) {
      const p = people * share;
      add(day, 'networks', country, p);
      add(day, 'visit', country, p * 1.7);
      add(day, 'read', country, p * 0.32);
      add(day, 'closer', country, p * 0.05);
      add(day, 'file', country, p * 0.05, 'ltspice');
      add(day, 'file', country, p * 0.03, 'kicad');
      add(day, 'file', country, p * 0.01, 'spice');
      add(day, 'build', country, p * 0.22, 'photo');
      add(day, 'build', country, p * 0.07, 'file');
      add(day, 'build', country, p * 0.05, 'example');
      add(day, 'build', country, p * 0.04, 'link');
      add(day, 'build', country, p * 0.02, 'draw');
      add(day, 'built', country, p * 0.18);
      add(day, 'share', country, p * 0.04);
      add(day, 'works', country, p * 0.01);
      add(day, 'mcp', country, p * 0.08);
    }
  });
  const shares = days.map((day, i) => ({ day, n: Math.round(6 + i * 0.4 + random() * 5) }));
  const posts = days.filter((_, i) => i % 3 === 0).map((day) => ({ day, n: 1 + Math.floor(random() * 3), built: Math.floor(random() * 4) }));
  const visitors = Array.from({ length: 35 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 11, 4 + i)).toISOString().slice(0, 10);
    const uniques = Math.round(i < 7 ? [60, 3400, 2100, 1300, 900, 760, 640][i] : 380 + i * 9 + random() * 120);
    return { day, uniques, pageViews: Math.round(uniques * 1.8), requests: uniques * 31 };
  });
  return { taken: `${new Date(Date.UTC(2026, 11, 11 + days.length)).toISOString().slice(0, 10)}T09:00:00.000Z`, sample: true, usage, shares, posts, visitors };
}

export function sampleBefore(): Before {
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 11, 4 + i)).toISOString().slice(0, 10));
  const visitors = [40, 2900, 1650, 980, 720, 610, 540];
  return {
    title: 'On GitHub',
    note: 'Sample: made up like the rest of this page. Real ones come from GitHub traffic.',
    tiles: [['Different visitors in 14 days', 900, 'to the repository'], ['Clones in 14 days', 400]],
    days: days.map((day, i) => ({ day, 'Views on GitHub': Math.round(visitors[i] * 0.4) })),
    tables: [{ title: 'Where GitHub visitors came from', label: 'Site', unit: 'Visitors', rows: [['reddit.com', 300, '420 views'], ['news.ycombinator.com', 120], ['google.com', 40]] }],
  };
}

// ---- what the page says ----

const DAY = 86_400_000;
const WIDE = 1000;
const HALF = 470;
const daysBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const sum = (rows: { n: number }[]) => rows.reduce((s, r) => s + r.n, 0);
const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code: string) => (code === 'XX' ? 'Unknown' : (regions.of(code) ?? code));
const BUILD_FROM: Record<string, string> = { photo: 'A photo', file: 'A file', example: 'An example', link: 'A shared link', draw: 'Drawn in the app' };
const FILE_KIND: Record<string, string> = { ltspice: 'LTspice', kicad: 'KiCad', spice: 'SPICE netlist' };
const whole = (n: number) => Math.round(n).toLocaleString('en-US');
const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Clean ticks from 0 to at least max.
function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const out = [];
  for (let v = 0; v < max + step * 0.999; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
const tickText = (v: number) => (v >= 10_000 ? `${Math.round(v / 1000)}K` : v.toLocaleString('en-US'));

// A line over days, one series: hairline grid, 2px line, a wash under it, the last value at its end.
// Drawn at the width it is shown at (1000 across the page, 470 in half of it), so its text keeps its size.
// A last day that is `today` is not over: it is labelled Today, and its value is so far.
function lineChart(id: string, days: string[], values: number[], what: string, height = 240, W = WIDE, today = ''): string {
  const H = height;
  const left = 44;
  const right = 56;
  const top = 12;
  const bottom = 28;
  const ts = ticks(Math.max(...values, 1));
  const max = ts[ts.length - 1];
  const x = (i: number) => left + (days.length === 1 ? 0 : (i * (W - left - right)) / (days.length - 1));
  const y = (v: number) => top + (1 - v / max) * (H - top - bottom);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const last = values.length - 1;
  const xLabels = days.length <= (W >= 800 ? 10 : 5) ? days.map((_, i) => i) : (W >= 800 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]).map((f) => Math.round(f * last)).filter((v, i, a) => a.indexOf(v) === i);
  const dayLabel = (i: number) => (days[i] === today ? 'Today' : shortDay(days[i]));
  const data = JSON.stringify({ what, points: values.map((v, i) => [days[i] === today ? 'today so far' : shortDay(days[i]), v, x(i), y(v)]) });
  return `<svg class="chart line" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(what)}" data-line='${esc(data)}'>
  ${ts.map((t) => `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${tickText(t)}</text>`).join('')}
  <line class="axis" x1="${left}" x2="${W - right}" y1="${y(0)}" y2="${y(0)}"/>
  ${xLabels.map((i) => `<text class="tick" x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === last ? 'end' : 'middle'}">${dayLabel(i)}</text>`).join('')}
  <path class="wash" d="M${points.join(' L')} L${x(last)},${y(0)} L${x(0)},${y(0)} Z"/>
  <path class="stroke" d="M${points.join(' L')}"/>
  <circle class="dot" cx="${x(last)}" cy="${y(values[last])}" r="4"/>
  <text class="value" x="${x(last) + 8}" y="${y(values[last]) + 4}">${whole(values[last])}</text>
  <line class="cross" x1="0" x2="0" y1="${top}" y2="${y(0)}" visibility="hidden"/>
  <rect class="hit" id="${id}" x="${left}" y="${top}" width="${W - left - right}" height="${H - top - bottom}"/>
</svg>`;
}

// Every source on one row of its own, on the same days: each row has its own scale (never two on one
// axis), and starts on the day its source began counting. One crosshair reads every row at once.
interface Strip {
  name: string;
  // Days it counted, with nothing missing in between.
  values: Map<string, number>;
}
function stripChart(id: string, domain: string[], strips: Strip[], today: string, W = WIDE): string {
  const left = 52;
  const right = 64;
  const row = 106;
  const axis = 26;
  const H = strips.length * row + axis;
  const x = (i: number) => left + (domain.length === 1 ? 0 : (i * (W - left - right)) / (domain.length - 1));
  const rows = strips.map((st, k) => {
    const plotTop = k * row + 32;
    const base = k * row + row - 12;
    const max = ticks(Math.max(...st.values.values(), 1)).at(-1)!;
    const y = (v: number) => base - (v / max) * (base - plotTop);
    const at = domain.map((d, i) => (st.values.has(d) ? ([x(i), y(st.values.get(d)!)] as const) : undefined));
    const runs: (readonly [number, number])[][] = [];
    for (const p of at) {
      if (!p) runs.push([]);
      else (runs.at(-1) ?? runs[runs.push([]) - 1]).push(p);
    }
    const lines = runs.filter((r) => r.length);
    const end = [...at].reverse().find(Boolean);
    const last = [...domain].reverse().find((d) => st.values.has(d));
    return `<text class="label" x="${left}" y="${k * row + 18}">${esc(st.name)}</text>
  <line class="grid" x1="${left}" x2="${W - right}" y1="${y(max)}" y2="${y(max)}"/><text class="tick" x="${left - 8}" y="${y(max) + 4}" text-anchor="end">${tickText(max)}</text>
  <line class="axis" x1="${left}" x2="${W - right}" y1="${base}" y2="${base}"/><text class="tick" x="${left - 8}" y="${base + 4}" text-anchor="end">0</text>
  ${lines.map((r) => (r.length > 1 ? `<path class="wash" d="M${r.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' L')} L${r.at(-1)![0]},${base} L${r[0][0]},${base} Z"/><path class="stroke" d="M${r.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' L')}"/>` : '')).join('')}
  ${end && last ? `<circle class="dot" cx="${end[0]}" cy="${end[1]}" r="4"/><text class="value" x="${end[0] + 8}" y="${end[1] + 4}">${whole(st.values.get(last)!)}</text>` : ''}`;
  });
  const lastI = domain.length - 1;
  const labels = domain.length <= 10 ? domain.map((_, i) => i) : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * lastI)).filter((v, i, a) => a.indexOf(v) === i);
  const data = JSON.stringify({ days: domain.map((d) => (d === today ? 'Today so far' : shortDay(d))), xs: domain.map((_, i) => x(i)), rows: strips.map((st) => [st.name, domain.map((d) => st.values.get(d) ?? null)]) });
  return `<svg class="chart strips" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(strips.map((st) => st.name).join(', '))}" data-strips='${esc(data)}'>
  ${rows.join('')}
  ${labels.map((i) => `<text class="tick" x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === lastI ? 'end' : 'middle'}">${domain[i] === today ? 'Today' : shortDay(domain[i])}</text>`).join('')}
  <line class="cross" x1="0" x2="0" y1="0" y2="${H - axis}" visibility="hidden"/>
  <rect class="hit" id="${id}" x="${left}" y="0" width="${W - left - right}" height="${H - axis}"/>
</svg>`;
}

// Horizontal bars on one baseline, largest first unless the order means something; the value at
// each tip. `shades` gives each bar its own step of the ordinal ramp.
function barChart(rows: { label: string; value: number; tip?: string }[], what: string, shades = false, W = HALF): string {
  const label = W >= 800 ? 160 : 130;
  const right = 64;
  const row = 34;
  const thick = 18;
  const H = rows.length * row + 4;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const bars = rows.map((r, i) => {
    const y0 = 2 + i * row + (row - thick) / 2;
    const len = Math.max(0, (r.value / max) * (W - label - right));
    const x0 = label;
    const x1 = x0 + len;
    const k = Math.min(4, len);
    const d = len > 0 ? `M${x0},${y0} H${x1 - k} Q${x1},${y0} ${x1},${y0 + k} V${y0 + thick - k} Q${x1},${y0 + thick} ${x1 - k},${y0 + thick} H${x0} Z` : '';
    const tip = `${whole(r.value)} · ${r.label}${r.tip ? ` · ${r.tip}` : ''}`;
    return `<g class="mark" tabindex="0" data-tip="${esc(tip)}">
    <rect class="hit" x="0" y="${2 + i * row}" width="${W}" height="${row}"/>
    <text class="label" x="${label - 10}" y="${y0 + thick / 2 + 5}" text-anchor="end">${esc(r.label)}</text>
    <path class="${shades ? `step${i}` : 'bar'}" d="${d}"/>
    <text class="value" x="${x1 + 8}" y="${y0 + thick / 2 + 5}">${whole(r.value)}</text>
  </g>`;
  });
  return `<svg class="chart bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(what)}">
  <line class="axis" x1="${label}" x2="${label}" y1="0" y2="${H}"/>
  ${bars.join('')}
</svg>`;
}

// Columns, one a week: a 4px round top, square at the baseline.
function columnChart(weeks: Week[], what: string, W = WIDE): string {
  const H = 220;
  const left = 44;
  const top = 18;
  const bottom = 28;
  const ts = ticks(Math.max(...weeks.map((w) => w.value), 1));
  const max = ts[ts.length - 1];
  const band = (W - left - 8) / Math.max(weeks.length, 1);
  const thick = Math.min(24, band * 0.6);
  const y = (v: number) => top + (1 - v / max) * (H - top - bottom);
  const cols = weeks.map((w, i) => {
    const cx = left + band * (i + 0.5);
    const x0 = cx - thick / 2;
    const x1 = cx + thick / 2;
    const y0 = y(w.value);
    const base = y(0);
    const k = Math.min(4, base - y0);
    const d = w.value > 0 ? `M${x0},${base} V${y0 + k} Q${x0},${y0} ${x0 + k},${y0} H${x1 - k} Q${x1},${y0} ${x1},${y0 + k} V${base} Z` : '';
    return `<g class="mark" tabindex="0" data-tip="${esc(`${whole(w.value)} · week of ${w.label}${w.days < 7 ? ` · ${w.days} of its days counted` : ''}`)}">
    <rect class="hit" x="${cx - band / 2}" y="${top}" width="${band}" height="${base - top}"/>
    <path class="bar" d="${d}"/>
    ${weeks.length <= 10 || i === weeks.length - 1 || i === 0 ? `<text class="tick" x="${cx}" y="${H - 8}" text-anchor="middle">${w.label}</text>` : ''}
  </g>`;
  });
  const lastWeek = weeks[weeks.length - 1];
  return `<svg class="chart columns" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(what)}">
  ${ts.map((t) => `<line class="grid" x1="${left}" x2="${W - 8}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${tickText(t)}</text>`).join('')}
  <line class="axis" x1="${left}" x2="${W - 8}" y1="${y(0)}" y2="${y(0)}"/>
  ${cols.join('')}
  ${lastWeek ? `<text class="value" x="${left + band * (weeks.length - 0.5)}" y="${y(lastWeek.value) - 6}" text-anchor="middle">${whole(lastWeek.value)}</text>` : ''}
</svg>`;
}

const table = (head: string[], rows: (string | number)[][]) =>
  `<details><summary>Table</summary><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(typeof c === 'number' ? whole(c) : c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></details>`;

const card = (title: string, subtitle: string, body: string, wide = false) =>
  `<section class="card${wide ? ' wide' : ''}"><h2>${esc(title)}</h2>${subtitle ? `<p class="sub">${esc(subtitle)}</p>` : ''}${body}</section>`;

const tile = (label: string, value: string, note = '') => `<div class="tile"><div class="tile-label">${esc(label)}</div><div class="tile-value">${esc(value)}</div>${note ? `<div class="tile-note">${esc(note)}</div>` : ''}</div>`;

// Monday of the week a day is in.
const weekOf = (day: string) => {
  const t = Date.parse(`${day}T00:00:00Z`);
  const back = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - back * DAY).toISOString().slice(0, 10);
};
interface Week {
  label: string;
  value: number;
  // How many of its 7 days fall between the first count and the day the numbers were taken.
  days: number;
}
export function byWeek(rows: { day: string; n: number }[], until: string): Week[] {
  if (!rows.length) return [];
  const first = rows[0].day;
  const all = daysBetween(weekOf(first), until).filter((d) => weekOf(d) === d);
  const counts = new Map(all.map((w) => [w, 0]));
  for (const r of rows) counts.set(weekOf(r.day), (counts.get(weekOf(r.day)) ?? 0) + r.n);
  return [...counts].map(([w, value]) => ({ label: shortDay(w), value, days: daysBetween(w, new Date(Date.parse(w) + 6 * DAY).toISOString().slice(0, 10)).filter((d) => d >= first && d <= until).length }));
}

export function report(s: Snapshot, before?: Before): string {
  // Today is not over: it is drawn, as so far, and left out of averages.
  const today = s.taken.slice(0, 10);
  const usage = s.usage;
  const dayName = (d: string) => (d === today ? `${longDay(d)}, so far` : longDay(d));
  const days = usage.length ? daysBetween(usage[0].day, usage[usage.length - 1].day) : [];
  const of = (event: string) => usage.filter((r) => r.event === event);
  const daily = (event: string) => {
    const m = new Map<string, number>();
    for (const r of of(event)) m.set(r.day, (m.get(r.day) ?? 0) + r.n);
    return days.map((d) => m.get(d) ?? 0);
  };
  const total = (event: string) => sum(of(event));
  const grouped = (rows: UsageRow[], key: (r: UsageRow) => string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + r.n);
    return [...m].sort((a, b) => b[1] - a[1]);
  };

  const networks = daily('networks');
  const over = days[days.length - 1] === today ? networks.slice(0, -1) : networks;
  const last7 = over.slice(-7);
  const prev7 = over.slice(-14, -7);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const change = prev7.length === 7 && avg(prev7) > 0 ? Math.round(((avg(last7) - avg(prev7)) / avg(prev7)) * 100) : undefined;
  const reads = total('read');
  const closer = total('closer');
  const cents = reads * (PRICE[0] + PRICE[1] + PRICE[2]) + closer * PRICE[3];
  const builds = total('build');
  const built = total('built');
  const countries = grouped(of('networks'), (r) => r.country);
  const shares = s.shares.reduce((a, r) => a + r.n, 0);
  const posts = s.posts.reduce((a, r) => a + r.n, 0);
  const works = s.posts.reduce((a, r) => a + (r.built ?? 0), 0);
  const visitors = s.visitors ?? [];
  let visitorsCard = '';
  if (visitors.length > 1) {
    const vdays = daysBetween(visitors[0].day, visitors[visitors.length - 1].day);
    const byDay = new Map(visitors.map((v) => [v.day, v]));
    const uniques = vdays.map((d) => byDay.get(d)?.uniques ?? 0);
    visitorsCard = card(
      'Visitors to circuitplan.com',
      'Different addresses a day, as Cloudflare counts them, bots included.',
      lineChart('visitors', vdays, uniques, 'Visitors to circuitplan.com', 240, WIDE, today) +
        table(['Day', 'Visitors', 'Page views', 'Requests'], vdays.map((d, i) => [dayName(d), uniques[i], byDay.get(d)?.pageViews ?? 0, byDay.get(d)?.requests ?? 0])),
      true,
    );
  }
  const shown = [...days, ...visitors.map((v) => v.day), ...(before?.days ?? []).map((d) => d.day)].sort();
  const lastShown = shown[shown.length - 1];
  const period = shown.length ? `${longDay(shown[0])} to ${lastShown === today ? 'today, so far' : longDay(lastShown)}` : 'No counts yet';
  const started = days.length && visitors.length && days[0] > visitors[0].day ? ` · the app's own counts began ${longDay(days[0])}` : '';

  const sections: string[] = [];

  // Since the start: every source on the same days, from the first day any of them counted.
  const span = (byDay: Map<string, number>, until: string): Map<string, number> => {
    const known = [...byDay.keys()].sort();
    if (!known.length) return byDay;
    return new Map(daysBetween(known[0], until < known[0] ? known[0] : until).map((d) => [d, byDay.get(d) ?? 0]));
  };
  const strips: Strip[] = [];
  const lastVisit = visitors.at(-1)?.day ?? today;
  if (visitors.length) strips.push({ name: 'Visitors to circuitplan.com (Cloudflare)', values: span(new Map(visitors.map((v) => [v.day, v.uniques])), lastVisit) });
  if (days.length) strips.push({ name: 'Daily users in the app', values: new Map(days.map((d, i) => [d, networks[i]])) });
  if (s.shares.length) strips.push({ name: 'Circuits shared', values: span(new Map(s.shares.map((r) => [r.day, r.n])), today) });
  for (const k of [...new Set((before?.days ?? []).flatMap((d) => Object.keys(d).filter((key) => key !== 'day')))]) {
    strips.push({ name: k, values: new Map((before?.days ?? []).map((d) => [d.day, Number(d[k]) || 0])) });
  }
  if (strips.length > 1) {
    const all = strips.flatMap((st) => [...st.values.keys()]).sort();
    const domain = daysBetween(all[0], all.at(-1)! > today ? all.at(-1)! : today);
    sections.push(
      card(
        'Since the start',
        `Every source on the same days, each on its own scale, from the day it began counting.${visitors.length ? ` Cloudflare keeps about a week of visitors, so its line starts on ${shortDay(visitors[0].day)}.` : ''}`,
        stripChart('since', domain, strips, today) +
          table(['Day', ...strips.map((st) => st.name)], domain.map((d) => [dayName(d), ...strips.map((st) => (st.values.has(d) ? whole(st.values.get(d)!) : ''))])),
        true,
      ),
    );
  }
  if (days.length) {
    sections.push(`<div class="tiles">
      ${
        last7.length
          ? tile(`Daily users, last ${last7.length === 1 ? 'day' : `${last7.length} days`}`, whole(avg(last7)), change === undefined ? 'networks a day, on average' : `${change >= 0 ? '+' : ''}${change}% on the 7 days before`)
          : tile('Users today, so far', whole(networks[networks.length - 1] ?? 0))
      }
      ${tile('Photos read', whole(reads), days.length === 1 ? 'today' : `${days.length} days`)}
      ${tile('Builds finished', whole(built), builds ? `${Math.round((built / builds) * 100)}% of builds started` : '')}
      ${tile('Countries', whole(countries.filter(([c]) => c !== 'XX').length), countries[0] ? `most from ${countryName(countries[0][0])}` : '')}
    </div>`);
    // A line needs two days; until then the tiles say it.
    if (days.length > 1)
      sections.push(
        card(
          'Daily users',
          'Networks that used the app each day, each counted once a day. A network is not always one person: a whole school can be one.',
          lineChart('users', days, networks, 'Daily users', 240, WIDE, today) + table(['Day', 'Users'], days.map((d, i) => [dayName(d), networks[i]])),
          true,
        ),
      );
    if (visitorsCard) sections.push(visitorsCard);
    const steps = [
      { label: 'Opened the app', value: total('visit') },
      { label: 'Started a build', value: builds },
      { label: 'Finished a build', value: built },
    ];
    sections.push(
      card(
        'From opening the app to a finished build',
        'How many times each was done, not how many people.',
        barChart(steps.map((r, i) => ({ ...r, tip: i ? `${Math.round((r.value / Math.max(steps[i - 1].value, 1)) * 100)}% of the step before` : undefined })), 'From opening the app to a finished build', true, WIDE) +
          table(['Step', 'Times'], steps.map((r) => [r.label, r.value])),
        true,
      ),
    );
    const top = countries.slice(0, 7).map(([c, n]) => ({ label: countryName(c), value: n }));
    const rest = countries.slice(7).reduce((a, [, n]) => a + n, 0);
    if (rest) top.push({ label: 'Other', value: rest });
    const from = grouped(of('build'), (r) => r.detail).map(([d, n]) => ({ label: BUILD_FROM[d] ?? 'Not known', value: n }));
    const files = grouped(of('file'), (r) => r.detail).map(([d, n]) => ({ label: FILE_KIND[d] ?? 'Not known', value: n }));
    sections.push(
      card('Where users are', 'Daily users added up over the period, by country.', barChart(top, 'Where users are') + table(['Country', 'User-days'], countries.map(([c, n]) => [countryName(c), n]))) +
        `<div class="stack">${from.length ? card('Where builds start', 'What each build was made from.', barChart(from, 'Where builds start') + table(['From', 'Builds'], from.map((r) => [r.label, r.value]))) : ''}${
          files.length ? card('Files opened', 'Read in the browser, without AI.', barChart(files, 'Files opened') + table(['Kind', 'Files'], files.map((r) => [r.label, r.value]))) : ''
        }</div>`,
    );
    sections.push(`<div class="tiles">
      ${tile('Reading cost, estimated', `$${(cents / 100).toFixed(2)}`, reads ? `about ${(cents / reads).toFixed(1)} cents a photo` : '')}
      ${tile('Photos that needed a closer look', reads ? `${Math.round((closer / reads) * 100)}%` : '0%', `${whole(closer)} of ${whole(reads)}`)}
      ${tile('Calls from AI chats (MCP)', whole(total('mcp')))}
      ${tile('Shared links opened', whole(total('open')), 'by people the circuit was sent to')}
    </div>`);
    const perDay = [
      ['Photos read a day', daily('read')],
      ['Builds finished a day', daily('built')],
    ] as const;
    if (days.length > 1)
      sections.push(
        `<div class="pair">${perDay.map(([title, values], i) => card(title, '', lineChart(`small${i}`, days, [...values], title, 200, HALF, today) + table(['Day', title], days.map((d, k) => [dayName(d), values[k]])))).join('')}</div>`,
      );
  }
  if (!days.length && visitorsCard) sections.push(visitorsCard);
  if (s.shares.length) {
    const weeks = byWeek(s.shares, today);
    const part = weeks.filter((w) => w.days < 7).length;
    sections.push(`<div class="tiles">
      ${tile('Circuits shared', whole(shares), `since ${longDay(s.shares[0].day)}`)}
      ${tile('Posted to the community', whole(posts))}
      ${tile('Builds said to work', whole(works), 'on community posts')}
    </div>`);
    sections.push(card('Circuits shared each week', `Each circuit counted once, in the week it was first shared.${part ? ` Weeks that began before the first share, or have not ended, are short.` : ''}`, columnChart(weeks, 'Circuits shared each week') + table(['Week of', 'Shared'], weeks.map((w) => [w.label, w.value])), true));
  }
  if (before && (before.days.length || before.tables?.length || before.tiles?.length)) {
    sections.push(`<div class="part"><h2>${esc(before.title ?? 'Before the counts began')}</h2><p class="sub">${esc(before.note ?? '')}</p></div>`);
    if (before.tiles?.length) sections.push(`<div class="tiles">${before.tiles.map(([label, value, note]) => tile(label, whole(value), note)).join('')}</div>`);
    const bdays = before.days.map((d) => d.day);
    const keys = [...new Set(before.days.flatMap((d) => Object.keys(d).filter((k) => k !== 'day')))];
    const cards = keys.map((k, i) => {
      const values = before.days.map((d) => Number(d[k]) || 0);
      return card(k, '', lineChart(`before${i}`, bdays, values, k, 200, HALF) + table(['Day', k], bdays.map((d, j) => [longDay(d), values[j]])));
    });
    for (const t of before.tables ?? []) {
      const notes = t.rows.some((r) => r[2]);
      cards.push(
        card(
          t.title,
          t.note ?? '',
          barChart(t.rows.map(([label, value, tip]) => ({ label, value, tip })), t.title) +
            table(notes ? [t.label, t.unit, ''] : [t.label, t.unit], t.rows.map(([label, value, tip]) => (notes ? [label, value, tip ?? ''] : [label, value]))),
        ),
      );
    }
    if (cards.length) sections.push(`<div class="pair">${cards.join('')}</div>`);
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CircuitPlan in numbers${s.sample ? ' (sample)' : ''}</title>
<style>
.viz-root {
  color-scheme: light;
  --page: #f4f5f3; --surface: #ffffff; --text: #16191d; --text-2: #5c6168;
  --grid: #e7e7e7; --axis: #c2c2c2; --series: #008a63; --ring: #ffffff;
  --step0: #74c1a5; --step1: #3fa684; --step2: #008a63; --step3: #00644a;
  --border: rgba(11, 11, 11, 0.1);
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) .viz-root {
    color-scheme: dark;
    --page: #0b0d0e; --surface: #121517; --text: #eceeec; --text-2: #a7adb2;
    --grid: #2a2f33; --axis: #474b4f; --series: #1fb388; --ring: #121517;
    --step0: #13755a; --step1: #17946f; --step2: #1fb388; --step3: #72d4b2;
    --border: rgba(255, 255, 255, 0.1);
  }
}
* { box-sizing: border-box; }
body { margin: 0; }
.viz-root { background: var(--page); color: var(--text); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; min-height: 100vh; padding: 32px 20px 48px; }
main { max-width: 1040px; margin: 0 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
header, .tiles, .wide, .pair, .part, footer, .sample { grid-column: 1 / -1; }
header h1 { margin: 0; font-size: 28px; letter-spacing: -0.02em; }
header p { margin: 4px 0 0; color: var(--text-2); }
.sample { background: #fbb315; color: #0b0b0b; font-weight: 700; padding: 10px 16px; border-radius: 10px; }
.stack { display: grid; gap: 16px; align-content: start; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
.tile, .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; }
.tile-label { color: var(--text-2); font-size: 13px; }
.tile-value { font-size: 30px; font-weight: 650; letter-spacing: -0.01em; margin-top: 2px; }
.tile-note { color: var(--text-2); font-size: 13px; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.card h2 { margin: 0; font-size: 16px; }
.sub { margin: 2px 0 10px; color: var(--text-2); font-size: 13px; }
.part { margin-top: 20px; }
.part h2 { margin: 0; font-size: 18px; }
.chart { display: block; width: 100%; height: auto; overflow: visible; }
.chart text { font: 12px system-ui, -apple-system, "Segoe UI", sans-serif; fill: var(--text-2); font-variant-numeric: tabular-nums; }
.chart text.value { fill: var(--text); font-weight: 600; }
.chart text.label { fill: var(--text); font-size: 13px; font-variant-numeric: normal; }
.grid { stroke: var(--grid); stroke-width: 1; }
.axis { stroke: var(--axis); stroke-width: 1; }
.stroke { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.wash { fill: var(--series); opacity: 0.1; }
.dot { fill: var(--series); stroke: var(--ring); stroke-width: 2; }
.bar { fill: var(--series); }
.step0 { fill: var(--step0); } .step1 { fill: var(--step1); } .step2 { fill: var(--step2); } .step3 { fill: var(--step3); }
.hit { fill: transparent; }
.cross { stroke: var(--axis); stroke-width: 1; }
.mark:hover path, .mark:focus path { opacity: 0.8; }
.mark:focus { outline: none; }
.mark:focus .hit { stroke: var(--axis); }
details { margin-top: 8px; font-size: 13px; color: var(--text-2); }
summary { cursor: pointer; }
table { border-collapse: collapse; margin-top: 6px; width: 100%; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 3px 8px 3px 0; border-bottom: 1px solid var(--grid); color: var(--text); }
th { color: var(--text-2); font-weight: 500; }
.tip { position: fixed; pointer-events: none; background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12); display: none; }
.tip b { font-size: 15px; }
footer { color: var(--text-2); font-size: 13px; margin-top: 8px; }
@media (max-width: 720px) { main, .pair { grid-template-columns: 1fr; } }
@media print { .viz-root { background: #fff; padding: 0; } details { display: none; } .card, .tile { break-inside: avoid; } }
</style>
</head>
<body>
<div class="viz-root">
<main>
<header><h1>CircuitPlan in numbers</h1><p>${esc(period + started)} · taken ${esc(longDay(s.taken.slice(0, 10)))}</p></header>
${s.sample ? '<div class="sample">Sample data: made-up numbers to show the page, not real ones.</div>' : ''}
${sections.join('\n')}
<footer>Counted per day and country, never who: no accounts, no addresses, no circuits. circuitplan.com</footer>
</main>
<div class="tip" role="status"></div>
</div>
<script>
const tip = document.querySelector('.tip');
const put = (x, y, value, label) => {
  tip.replaceChildren();
  const b = document.createElement('b');
  b.textContent = value;
  tip.append(b, document.createTextNode(' ' + label));
  tip.style.display = 'block';
  tip.style.left = Math.min(x + 14, innerWidth - tip.offsetWidth - 8) + 'px';
  tip.style.top = y + 14 + 'px';
};
const hide = () => (tip.style.display = 'none');
for (const m of document.querySelectorAll('.mark')) {
  const [value, ...rest] = m.dataset.tip.split(' · ');
  const show = (x, y) => put(x, y, value, rest.join(' · '));
  m.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
  m.addEventListener('pointerleave', hide);
  m.addEventListener('focus', () => { const r = m.getBoundingClientRect(); show(r.left + r.width / 2, r.top); });
  m.addEventListener('blur', hide);
}
for (const svg of document.querySelectorAll('svg.strips')) {
  const { days, xs, rows } = JSON.parse(svg.dataset.strips);
  const hit = svg.querySelector('.hit');
  const cross = svg.querySelector('.cross');
  hit.addEventListener('pointermove', (e) => {
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const at = p.matrixTransform(svg.getScreenCTM().inverse());
    let i = 0;
    for (let k = 1; k < xs.length; k++) if (Math.abs(xs[k] - at.x) < Math.abs(xs[i] - at.x)) i = k;
    cross.setAttribute('x1', xs[i]); cross.setAttribute('x2', xs[i]);
    cross.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const head = document.createElement('div');
    head.textContent = days[i];
    tip.append(head);
    for (const [name, values] of rows) {
      if (values[i] === null) continue;
      const line = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = values[i].toLocaleString('en-US');
      line.append(b, document.createTextNode(' ' + name));
      tip.append(line);
    }
    tip.style.display = 'block';
    tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = e.clientY + 14 + 'px';
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hide(); });
}
for (const svg of document.querySelectorAll('svg.line')) {
  const { what, points } = JSON.parse(svg.dataset.line);
  const hit = svg.querySelector('.hit');
  const cross = svg.querySelector('.cross');
  hit.addEventListener('pointermove', (e) => {
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const at = p.matrixTransform(svg.getScreenCTM().inverse());
    let best = points[0];
    for (const q of points) if (Math.abs(q[2] - at.x) < Math.abs(best[2] - at.x)) best = q;
    cross.setAttribute('x1', best[2]); cross.setAttribute('x2', best[2]);
    cross.setAttribute('visibility', 'visible');
    put(e.clientX, e.clientY, best[1].toLocaleString('en-US'), what + ', ' + best[0]);
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hide(); });
}
</script>
</body>
</html>
`;
}

// ---- running it ----

async function main(args: string[]): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  let snapshot: Snapshot;
  const from = args.indexOf('--from');
  if (args.includes('--sample')) snapshot = sampleSnapshot();
  else if (from >= 0) snapshot = JSON.parse(readFileSync(args[from + 1], 'utf8')) as Snapshot;
  else {
    snapshot = await fetchSnapshot();
    // The counts stay in D1, so one copy of them is enough. Cloudflare forgets visitors after a few days,
    // so visitors.json keeps every day it has ever given (and older copies named by day, if any).
    const kept = new URL('visitors.json', OUT);
    const copies = readdirSync(OUT)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) || f === 'visitors.json')
      .map((f) => JSON.parse(readFileSync(new URL(f, OUT), 'utf8')) as Snapshot);
    snapshot.visitors = mergeVisitors([...copies, snapshot]);
    writeFileSync(kept, `${JSON.stringify({ taken: snapshot.taken, visitors: snapshot.visitors })}\n`);
    writeFileSync(new URL('latest.json', OUT), `${JSON.stringify(snapshot)}\n`);
    console.log(`${new Date().toLocaleString('en-GB')}: kept the counts in latest.json and the visitors in visitors.json.`);
  }
  const beforeFile = new URL('before.json', OUT);
  const before = snapshot.sample ? sampleBefore() : existsSync(beforeFile) ? (JSON.parse(readFileSync(beforeFile, 'utf8')) as Before) : undefined;
  const page = new URL(snapshot.sample ? 'sample.html' : 'report.html', OUT);
  writeFileSync(page, report(snapshot, before));
  const days = new Set(snapshot.usage.map((r) => r.day)).size;
  console.log(`${days} days of counts, ${snapshot.visitors?.length ?? 0} days of visitors, ${snapshot.shares.reduce((a, r) => a + r.n, 0)} circuits shared.`);
  console.log(`The page: ${decodeURIComponent(page.pathname).replace(/^\/(\w:)/, '$1')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
