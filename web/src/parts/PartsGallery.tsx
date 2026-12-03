// Every part as a picture. A dot marks parts no person has checked yet, only AI.

import { planned } from '../data.ts';
import { groups, library } from './library.ts';
import type { LibraryItem } from './library.ts';
import { useRef } from 'react';
import { PICTURE, usePictures } from './pictures.ts';

export const ALL = 'All';
const NEXT = 'Coming next';
const TABS = [ALL, ...groups.map((g) => g.name), ...(planned.length ? [NEXT] : [])];

// How each kind is drawn in a schematic, or what it looks like.
const ICONS: Record<string, string> = {
  [ALL]: 'M2 2h4v4H2zM8 2h4v4H8zM2 8h4v4H2zM8 8h4v4H8z',
  Basics: 'M1 7h1.6l1.2-3 2.1 6 2.2-6 2.1 6 1.2-3H13',
  Transistors: 'M1.5 7H5M5 3v8M5 5.6l5.5-3.2M5 8.4l5.5 3.2',
  Displays: 'M4 1.5h6V7H4zM4 7h6v5.5H4z',
  Timers: 'M7 1.6a5.4 5.4 0 1 0 0 10.8a5.4 5.4 0 1 0 0-10.8M7 4.2V7.2l2.1 1.3',
  'Op-amps': 'M2.8 1.8L12 7l-9.2 5.2z',
  'Logic chips': 'M3.2 2.5h3.3a4.5 4.5 0 0 1 0 9H3.2zM1 5h2.2M1 9h2.2M11 7h2',
  [NEXT]: 'M7 2.5v9M2.5 7h9',
};

interface Props {
  tab: string;
  onTab: (tab: string) => void;
  // The picture is handed over too, so it can fly to the part's own page.
  onPart: (id: string, picture: HTMLElement | null) => void;
}

function Card({ item, picture, onPart }: { item: LibraryItem; picture?: string; onPart: Props['onPart'] }) {
  const image = useRef<HTMLImageElement>(null);
  return (
    <button className="part-card" onClick={() => onPart(item.id, image.current)}>
      <span className="part-picture">{picture && <img ref={image} src={picture} alt="" width={PICTURE.width} height={PICTURE.height} />}</span>
      <span className="part-name">{item.name}</span>
      <span className="part-sub">{item.short}</span>
      {item.state === 'ai' && (
        <span className="part-dot">
          <span className="sr-only">Checked by AI only so far</span>
        </span>
      )}
    </button>
  );
}

export function PartsGallery({ tab, onTab, onPart }: Props) {
  const pictures = usePictures(library);
  const shown = tab === ALL ? library : library.filter((i) => i.group === tab);
  return (
    <main className="gallery">
      <h1>Parts</h1>
      <div className="tabs" role="group" aria-label="Kind of part">
        {TABS.map((t) => (
          <button key={t} className="nav-link" aria-pressed={t === tab} onClick={() => onTab(t)}>
            <span className="nav-dot">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d={ICONS[t]} />
              </svg>
            </span>
            {t}
          </button>
        ))}
      </div>
      <ul className="part-grid">
        {tab === NEXT
          ? planned.map((p) => (
              <li key={p.id} className="part-card part-planned">
                <span className="part-name">{p.name}</span>
                <span className="part-sub">{p.needs}</span>
              </li>
            ))
          : shown.map((item) => (
              <li key={item.id}>
                <Card item={item} picture={pictures.get(item.id)} onPart={onPart} />
              </li>
            ))}
      </ul>
      {shown.some((i) => i.state === 'ai') && tab !== NEXT && (
        <p className="part-legend">
          <span className="part-dot" aria-hidden="true" /> Checked by AI only so far
        </p>
      )}
    </main>
  );
}
