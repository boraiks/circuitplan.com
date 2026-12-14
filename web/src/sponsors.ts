// Sponsors, shown at the foot of every page with lead sponsors first; the sponsor page says who gets
// what. The list is empty until the first one, and the footers then only link to the sponsor page.
// A logo is a file in web/public/sponsors/, served from circuitplan.com, so showing it tells the
// sponsor nothing about who is looking. A sponsor's link opens in a new tab and sends no referrer.

import { SOURCE_URL } from './repo.ts';

export interface Sponsor {
  name: string;
  // Their site, https only.
  url: string;
  // A file in web/public/sponsors/, such as 'acme.svg'.
  logo: string;
  lead?: boolean;
}

export const SPONSORS: readonly Sponsor[] = [];

// Our own page, web/public/sponsor.html, which says what docs/sponsors.md says.
export const SPONSOR_PAGE = '/sponsor';

// rel="sponsored" tells search engines the link is paid for.
export const TO_SPONSOR = { target: '_blank', rel: 'sponsored noopener noreferrer', referrerPolicy: 'no-referrer' } as const;

export const inOrder = (list: readonly Sponsor[] = SPONSORS): Sponsor[] => [...list.filter((s) => s.lead), ...list.filter((s) => !s.lead)];

export const logoSrc = (s: Sponsor): string => `/sponsors/${s.logo}`;
