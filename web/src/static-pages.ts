// The site's static pages: one for every part, one for every example circuit, and the list of
// parts. The app draws its own part pages with JavaScript, under # addresses that search engines
// and AI assistants never see. These say the same things in plain HTML at addresses of their own,
// and each one opens the app. web/build-pages.ts writes them when the site is built.

import { atPage, canWire } from '../../core/src/catalog.ts';
import { listed } from '../../core/src/naming.ts';
import { sheetName } from '../../core/src/steps.ts';
import type { BuildStep, KitItem } from '../../core/src/steps.ts';
import { countOf, factsOf, MODULE_STATE, noDatasheet, pinsCalled, seenOn, supplyOfKinds, supplySaid } from './parts/library.ts';
import type { LibraryItem } from './parts/library.ts';
import type { ConnectExample } from './connect-examples.ts';
import { SAYS } from './connect/texts.ts';
import { MAIL, SOURCE_URL } from './repo.ts';
import { hashOf } from './route.ts';
import { inOrder, logoSrc, SPONSOR_PAGE, type Sponsor } from './sponsors.ts';

export const SITE = 'https://circuitplan.com';

export interface Page {
  // Where it is served, without the first slash: parts/sn74ls76an is parts/sn74ls76an.html.
  path: string;
  html: string;
}

export interface ExamplePage {
  name: string;
  title: string;
  steps: BuildStep[];
  // The circuit as a share code, to open it in the app.
  share: string;
  // The catalog parts it uses.
  parts: string[];
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string | number): string => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// The sponsors under a page's links, lead sponsors first, or nothing while there are none. The logo is
// one of our own files and the link sends no referrer, as in the app's footer (sponsors.ts).
export const sponsorRow = (list: readonly Sponsor[] = inOrder()): string =>
  list.length === 0
    ? ''
    : `\n        <p class="sponsors">Sponsored by ${list
        .map(
          (s) =>
            `<a href="${esc(s.url)}"${s.lead ? ' class="lead"' : ''} target="_blank" rel="sponsored noopener noreferrer" referrerpolicy="no-referrer"><img src="${esc(logoSrc(s))}" alt="${esc(s.name)}" loading="lazy" /></a>`,
        )
        .join(' ')}</p>`;

export const slugOf = (id: string): string =>
  id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const partPath = (item: Pick<LibraryItem, 'id'>): string => `parts/${slugOf(item.id)}`;
const examplePath = (name: string): string => `examples/${slugOf(name)}`;

// A sentence ends with a full stop, wherever it came from.
const sentence = (s: string): string => (/[.!?:]$/.test(s) ? s : `${s}.`);

function layout(page: { path: string; title: string; description: string; crumbs: [string, string?][]; body: string; data?: unknown }): string {
  const url = `${SITE}/${page.path}`;
  const crumbs = page.crumbs.map(([text, href]) => (href ? `<a href="${esc(href)}">${esc(text)}</a>` : `<span>${esc(text)}</span>`)).join(' <span aria-hidden="true">›</span> ');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <script>
      (function () {
        var theme;
        try {
          theme = localStorage.getItem('circuitplan:theme');
        } catch (e) {}
        document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
      })();
    </script>
    <title>${esc(page.title)}</title>
    <meta name="description" content="${esc(page.description)}" />
    <link rel="canonical" href="${esc(url)}" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/pages.css" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="CircuitPlan" />
    <meta property="og:title" content="${esc(page.title)}" />
    <meta property="og:description" content="${esc(page.description)}" />
    <meta property="og:url" content="${esc(url)}" />
    <meta property="og:image" content="${SITE}/og.png" />
    <meta name="twitter:card" content="summary_large_image" />${
      page.data ? `\n    <script type="application/ld+json">${JSON.stringify(page.data).replace(/</g, '\\u003c')}</script>` : ''
    }
  </head>
  <body>
    <main>
      <nav class="crumbs" aria-label="Where you are">${crumbs}</nav>
${page.body}
      <footer>
        <p><a href="/">Open CircuitPlan</a> · <a href="/parts">Parts</a> · <a href="/about">About</a> · <a href="${SOURCE_URL}">Source code</a> · <a href="${SOURCE_URL}/issues">Report a problem</a> · <a href="${SPONSOR_PAGE}">Sponsor</a> · <a href="mailto:${MAIL}">${MAIL}</a></p>${sponsorRow()}
        <p>CircuitPlan is an independent project. Part numbers, datasheets and trademarks belong to their manufacturers.</p>
      </footer>
    </main>
  </body>
</html>
`;
}

// --- Parts ---------------------------------------------------------------------------------------

// As on the app's part page (parts/PartPage.tsx).
const STATE: Record<LibraryItem['state'], string> = {
  basic: "Any maker's part works.",
  person: 'Compared with the datasheet by a person and by AI.',
  ai: 'Only AI has compared it with the datasheet so far.',
};

// What it runs on, as the app's part page says it.
function supplyLine(item: LibraryItem): string | undefined {
  const chip = item.chip;
  const volts = chip?.limits?.supplyVolts;
  if (chip?.family === 'controller') {
    const pin = chip.pins.find((p) => p.type === 'supply' && p.volts === undefined)?.name ?? 'VIN';
    return `<strong>USB</strong>, ${esc(chip.usb ?? '')}${volts ? `, or <strong>${volts.min} to ${volts.max} V</strong> on ${esc(pin)}` : ''}`;
  }
  if (!volts) return supplyOfKinds(chip).map((k) => `<strong>${k.volts}</strong> supply for the board marked ${esc(k.labels)}`).join('. ') || undefined;
  if (!chip) return undefined;
  const below = (chip.outputVolts ?? 0) < 0;
  const range = below ? `-${volts.max} to -${volts.min} V` : supplySaid(volts);
  const where = chip.family === 'regulator' ? ' at its input' : chip.family === 'relay' ? ' on its coil' : chip.pins.some((p) => p.type === 'negative-supply') ? ' between its two power pins' : ' supply';
  return `<strong>${range}</strong>${where}`;
}

// Other names it is sold or printed under: the SN74LS76AN is also the 7476 and the 74LS76.
export function otherNames(item: LibraryItem): string[] {
  const chip = item.chip;
  if (!chip) return [];
  // A module's is a few plain words, and none of them its name.
  const bare = chip.module ? [] : chip.partNumber.replace(/^(?:SN|DM)74(LS|HC)(\d+).*$/, '74$2 74$1$2').split(' ');
  return [...new Set([...(chip.printedAs ?? []), ...bare])].filter((n) => n && n !== chip.partNumber && n !== item.name);
}

function titleOf(item: LibraryItem): string {
  const chip = item.chip;
  if (!chip) return `${item.name}: its legs on a breadboard`;
  if (item.name !== chip.partNumber) return `${chip.partNumber} ${item.name.toLowerCase()} pinout`;
  return `${chip.partNumber} pinout: ${chip.description}`;
}

function legsOf(item: LibraryItem): string {
  if (!item.chip) {
    if (item.legs.every((l) => l.about === item.legs[0].about)) return '<p>No direction. Both legs are the same.</p>';
    return `<ul>${item.legs.map((l) => `<li><strong>${esc(l.name)}</strong>: ${esc(l.about)}</li>`).join('')}</ul>`;
  }
  // A module's pins have labels, and no numbers.
  const numbered = !item.chip.module;
  const rows = [...item.legs]
    .sort((a, b) => a.number - b.number)
    .map((l) => `<tr>${numbered ? `<td>${l.number}</td>` : ''}<td><strong>${esc(l.name)}</strong>${l.alias ? ` <small>${esc(l.alias)}</small>` : ''}</td><td>${esc(l.about)}</td></tr>`)
    .join('\n          ');
  const bar = item.legs.some((l) => l.name.includes("'")) ? `\n      <p class="small">A ' means the datasheet draws a line over the name.</p>` : '';
  return `<table>
        <thead><tr>${numbered ? '<th>Pin</th><th>Name</th>' : '<th>Label</th>'}<th>What it is</th></tr></thead>
        <tbody>
          ${rows}
        </tbody>
      </table>${bar}`;
}

function sourceOf(item: LibraryItem): string {
  const chip = item.chip;
  const basic = item.basic?.source;
  const link = (url: string, page: number | undefined, text: string) => `<a href="${esc(page === undefined ? url : `${url}#page=${page}`)}">${esc(text)}</a>`;
  if (chip) {
    const s = chip.source;
    if (chip.module) {
      const boards = seenOn(chip).map((x) => `<a href="${esc(x.url)}">${esc(x.by)}</a>`);
      const facts = factsOf(chip);
      return [
        esc(noDatasheet(chip)),
        `The labels were seen on boards from ${listed(boards)}.`,
        `${esc(facts.said)}: <a href="${esc(facts.url)}">${esc(facts.document)}</a>.`,
      ].map((t) => `<p>${t}</p>`).join('\n      ');
    }
    const limits = s.limitsPage !== undefined ? `, ${link(s.url, s.limitsPage, `voltages, page ${s.limitsPage}`)}` : '';
    return `<p>${esc(chip.manufacturer)} ${esc(s.document)}, ${esc(s.revision)}. ${link(s.url, s.pinoutPage, `Pins${atPage(s.pinoutPage)}`)}${limits}.</p>`;
  }
  if (basic) return `<p>${esc(basic.maker)} ${esc(basic.part)}, ${esc(basic.revision)}. ${link(basic.url, basic.page, `Page ${basic.page}`)}: ${esc(basic.reference)}.</p>`;
  return '';
}

export function partPage(item: LibraryItem, usedIn: { name: string }[] = []): Page {
  const chip = item.chip;
  const also = otherNames(item);
  const supply = supplyLine(item);
  const dip = chip?.package.type === 'DIP';
  const source = sourceOf(item);
  const connects = chip?.module ? canWire(chip) : !!chip?.connect;
  const body = [
    `      <h1>${esc(item.name)}${chip && item.name !== chip.partNumber ? ` <span class="sub">${esc(chip.partNumber)}</span>` : ''}</h1>`,
    `      <p class="lead">${esc(item.about)}</p>`,
    also.length ? `      <p>Also known as ${also.map(esc).join(', ')}.</p>` : '',
    supply ? `      <p>${supply}</p>` : '',
    item.note ? `      <p class="note">${esc(item.note)}</p>` : '',
    `      <a class="open" href="/#/parts/${encodeURIComponent(item.id)}">See it in 3D in CircuitPlan</a>`,
    connects ? `      <p><a href="/${CONNECT_PATH}">${chip?.module ? 'See how it connects to an Arduino or another board' : 'See which wire goes where with your modules'}</a></p>` : '',
    `      <h2>${chip ? `All ${item.legs.length} ${pinsCalled(chip)}` : 'Its legs'}</h2>`,
    `      ${legsOf(item)}`,
    dip
      ? `      <h2>On a breadboard</h2>
      <p>It sits across the center channel, one row of pins on each side. Pin 1 is beside the notch or the dot, and the pins count up counterclockwise from there.</p>`
      : '',
    usedIn.length ? `      <h2>Built step by step</h2>\n      <ul>${usedIn.map((e) => `<li><a href="/${examplePath(e.name)}">${esc(e.name)}</a></li>`).join('')}</ul>` : '',
    `      <h2>Where this comes from</h2>`,
    source ? `      ${source}` : '',
    `      <p>${esc((chip?.module ? MODULE_STATE : STATE)[item.state])} Something wrong? <a href="${SOURCE_URL}/issues">Report it</a>.</p>`,
  ]
    .filter(Boolean)
    .join('\n');
  const description = chip?.module ? `${item.about} How it goes with a breadboard.` : chip ? `${item.about} Every pin from the maker's datasheet, and how it sits on a breadboard.` : `${item.about} How it sits on a breadboard.`;
  return {
    path: partPath(item),
    html: layout({ path: partPath(item), title: `${titleOf(item)} | CircuitPlan`, description, crumbs: [['CircuitPlan', '/'], ['Parts', '/parts'], [item.name]], body }),
  };
}

export function partsIndex(groups: { name: string; items: LibraryItem[] }[]): Page {
  const items = groups.flatMap((g) => g.items);
  const count = countOf(items);
  const modules = items.some((i) => i.chip?.module);
  const body = [
    `      <h1>Parts</h1>`,
    `      <p class="lead">Everything CircuitPlan knows: ${count}. The pins of a part come from the maker's datasheet.${modules ? ' Those of a module are the labels on its board.' : ''}</p>`,
    ...(modules ? [`      <p>Have a board and modules? <a href="/${CONNECT_PATH}">See which wire goes where</a>.</p>`] : []),
    ...groups.map((g) => `      <h2>${esc(g.name)}</h2>\n      <ul class="parts">\n${g.items.map((i) => `        <li><a href="/${partPath(i)}">${esc(i.name)}</a> <span>${esc(i.short)}</span></li>`).join('\n')}\n      </ul>`),
  ].join('\n');
  return {
    path: 'parts',
    html: layout({
      path: 'parts',
      title: 'Parts: pinouts from the datasheet | CircuitPlan',
      description: `The ${count.split(' and ')[0]} CircuitPlan knows, from resistors and 555s to logic chips, op-amps and MOSFETs, each with its pins from the maker's datasheet.`,
      crumbs: [['CircuitPlan', '/'], ['Parts']],
      body,
    }),
  };
}

// --- Examples ------------------------------------------------------------------------------------

// A line of the parts list in words: the app shows a picture beside the label.
const VALUE_KINDS: Partial<Record<KitItem['kind'], string>> = { resistor: 'resistor', capacitor: 'capacitor', 'capacitor-polarized': 'electrolytic capacitor', inductor: 'inductor' };
export function kitWords(k: KitItem): string {
  const words =
    k.kind === 'wire'
      ? `${k.label.startsWith('Flat') ? 'Flat wire' : k.label}, ${k.colour === 'other' ? 'any other colour' : k.colour}`
      : k.kind === 'board'
        ? `Breadboard, ${k.label.charAt(0).toLowerCase()}${k.label.slice(1)}`
        : VALUE_KINDS[k.kind]
          ? `${k.label} ${VALUE_KINDS[k.kind]}`
          : k.label;
  return k.count > 1 ? `${k.count} × ${words}` : words;
}

function stepOf(s: BuildStep, n: number): string {
  const lines = [`<h3>${n}. ${esc(s.title)}</h3>`, `<p>${esc(sentence(s.detail))}</p>`];
  if (s.at.length) lines.push(`<p class="at">Where: ${s.at.map(esc).join(', ')}</p>`);
  const list = [...s.notes, ...(s.checklist ?? [])];
  const sheets = (t: string) => (t === s.compare?.line ? s.compare.sheets.map((d) => ` <a href="${esc(d.url)}">${esc(sheetName(d))}</a>`).join(',') : '');
  if (list.length) lines.push(`<ul>${list.map((t) => `<li>${esc(t)}${sheets(t)}</li>`).join('')}</ul>`);
  if (s.finish?.see.length) lines.push(`<p><strong>What you should see:</strong> ${s.finish.see.map(esc).join(' ')}</p>`);
  if (s.finish?.look.length) lines.push(`<p><strong>If it doesn't work:</strong></p><ul>${s.finish.look.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`);
  return `        <li>${lines.join('')}</li>`;
}

// The steps here name the holes of a board with row a at the top; the app asks.
export const LETTERED =
  'The holes are named for a board with row a at the top. If yours has row j there, build it in CircuitPlan.';

export function examplePage(e: ExamplePage): Page {
  const kit = e.steps[0]?.kit ?? [];
  const see = e.steps.at(-1)?.finish?.see ?? [];
  const path = examplePath(e.name);
  const lead = `${e.title}, built on a breadboard in ${e.steps.length} steps.${see.length ? ` ${see.join(' ')}` : ''}`;
  const body = [
    `      <h1>${esc(e.name)}</h1>`,
    `      <p class="lead">${esc(lead)}</p>`,
    `      <a class="open" href="/#/c/${esc(e.share)}">Build it in 3D in CircuitPlan</a>`,
    `      <h2>What you need</h2>`,
    `      <ul>${kit.map((k) => `<li>${esc(kitWords(k))}</li>`).join('')}</ul>`,
    `      <h2>Step by step</h2>`,
    `      <p>${esc(LETTERED)}</p>`,
    `      <ol class="steps">\n${e.steps.map((s, i) => stepOf(s, i + 1)).join('\n')}\n      </ol>`,
  ].join('\n');
  const data = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: `${e.title} on a breadboard`,
    description: lead,
    supply: kit.map((k) => ({ '@type': 'HowToSupply', name: kitWords(k) })),
    step: e.steps.map((s) => ({ '@type': 'HowToStep', name: s.title, text: [sentence(s.detail), ...s.at.length ? [`Where: ${s.at.join(', ')}.`] : [], ...s.notes].join(' ') })),
  };
  return {
    path,
    html: layout({ path, title: `${e.name}: a breadboard build, step by step | CircuitPlan`, description: lead, crumbs: [['CircuitPlan', '/'], [e.name]], body, data }),
  };
}

// --- The schematic checker -----------------------------------------------------------------------

const CHECKER_PATH = 'schematic-checker';
export const CHECKER_TITLE = 'Schematic checker: find common mistakes before you build | CircuitPlan';
export const CHECKER_DESCRIPTION =
  'Give a schematic as a photo, a KiCad or LTspice file, or a drawing. CircuitPlan finds mistakes that burn parts or leave a circuit dead, and shows each one on the drawing.';

// What the checker looks for is the app's own list of rules (core/src/findings.ts), so that the
// page never claims one the app does not have. The examples open in the app by a link, as a circuit
// someone shared does: straight to what was found.
export function checkerPage(rules: { title: string }[], mistakes: { name: string; share: string }[]): Page {
  const body = [
    `      <h1>Check a schematic for mistakes</h1>`,
    `      <p class="lead">${esc(CHECKER_DESCRIPTION)}</p>`,
    `      <p>Open your schematic and the Check screen lists what we find.</p>`,
    `      <a class="open" href="/">Check yours</a>`,
    `      <h2>Try an example</h2>`,
    `      <ul>${mistakes.map((m) => `<li><a href="/#/c/${esc(m.share)}">${esc(m.name)}</a></li>`).join('')}</ul>`,
    `      <h2>What we check</h2>`,
    `      <ul>${rules.map((r) => `<li>${esc(r.title)}</li>`).join('')}</ul>`,
    `      <h2>What we don't do</h2>`,
    `      <ul><li>We don't simulate the circuit.</li><li>We don't know what the circuit is meant to do.</li><li>Parts that are not in <a href="/parts">our parts list</a> are not checked.</li></ul>`,
  ].join('\n');
  return {
    path: CHECKER_PATH,
    html: layout({ path: CHECKER_PATH, title: CHECKER_TITLE, description: CHECKER_DESCRIPTION, crumbs: [['CircuitPlan', '/'], ['Schematic check']], body }),
  };
}

// --- Connect -------------------------------------------------------------------------------------

const CONNECT_PATH = 'connect';
export const CONNECT_TITLE = 'Arduino wiring diagram maker | CircuitPlan';
export const CONNECT_DESCRIPTION =
  'Pick an Arduino, ESP32 or Pico and your modules. See which wire goes where, then build it on the breadboard step by step. No account, no AI.';

function connectExampleOf(e: ConnectExample, library: LibraryItem[]): string {
  const items = e.have.map((id) => library.find((i) => i.id === id)!);
  const rows = e.groups.map(
    (g) => `        <tbody>
          <tr><th colspan="3" scope="rowgroup">${esc(g.name)}</th></tr>
${g.rows.map((r) => `          <tr><td><strong>${esc(r.label)}</strong></td><td><strong>${esc(r.at)}</strong>${r.through ? ` <small>${esc(r.through)}</small>` : ''}</td><td>${r.why.map(esc).join(' ')}</td></tr>`).join('\n')}
        </tbody>`,
  );
  return [
    `      <h3>${esc(e.name)}</h3>`,
    ...e.asked.map((a) => `      <p>The ${esc(a.name)} here has ${a.colours ? 'the wire colours' : 'the labels'} <strong>${esc(a.labels)}</strong>. Connect asks about yours.</p>`),
    `      <table class="wires">
        <thead><tr><th>Label</th><th>Goes to</th><th>Why</th></tr></thead>
${rows.join('\n')}
      </table>`,
    e.jumpers ? `      <p>${esc(e.jumpers)}</p>` : '',
    `      <p><a href="/${esc(hashOf({ screen: 'connect', have: e.have }))}">Open this in Connect</a></p>`,
    `      <p class="small">Parts: ${items.map((i) => `<a href="/${partPath(i)}">${esc(i.name)}</a>`).join(', ')}</p>`,
  ]
    .filter(Boolean)
    .join('\n');
}

// The wires of the examples come from the same code as the Connect screen (connect-examples.ts), so the page can't say
// others than the app does.
export function connectPage(examples: ConnectExample[], library: LibraryItem[]): Page {
  const wired = library.filter((i) => i.chip && canWire(i.chip));
  const boards = library.filter((i) => i.chip?.connect);
  const onlyAi = wired.every((i) => i.state === 'ai');
  const body = [
    `      <h1>Arduino wiring diagram maker</h1>`,
    `      <p class="lead">Pick your board and modules. See which wire goes where. Then build it on the breadboard.</p>`,
    `      <p>No account. No AI in Connect.</p>`,
    `      <a class="open" href="/${hashOf({ screen: 'connect' })}">Open Connect</a>`,
    `      <h2>How it works</h2>`,
    `      <ol><li>Pick your board. Connect knows the ${listed(boards.map((i) => esc(i.name)))}.</li><li>Pick your modules. It knows <a href="/parts">${wired.length} of them</a>.</li><li>See the wires, by the labels printed on your parts.</li><li>Build it on the breadboard, one step at a time.</li></ol>`,
    `      <h2>Examples</h2>`,
    ...examples.map((e) => connectExampleOf(e, library)),
    `      <h2>Where the wires come from</h2>`,
    `      <p>The page of each module says where its labels were seen and where its voltages come from.${onlyAi ? ' Only AI has compared the labels with photos so far.' : ''}</p>`,
    `      <p>${esc(SAYS.finish)} Something wrong? <a href="${SOURCE_URL}/issues">Report it</a>.</p>`,
  ].join('\n');
  return {
    path: CONNECT_PATH,
    html: layout({ path: CONNECT_PATH, title: CONNECT_TITLE, description: CONNECT_DESCRIPTION, crumbs: [['CircuitPlan', '/'], ['Connect']], body }),
  };
}

// --- The list for search engines -----------------------------------------------------------------

export function sitemap(paths: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${esc(`${SITE}/${p}`)}</loc></url>`).join('\n')}
</urlset>
`;
}
