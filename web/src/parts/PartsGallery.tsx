// Every part as a picture. A dot marks chips that still wait for their second check.

import { planned } from '../data.ts';
import { groups, library } from './library.ts';
import type { LibraryItem } from './library.ts';
import { useRef } from 'react';
import { PICTURE, usePictures } from './pictures.ts';

export const ALL = 'All';
const NEXT = 'Coming next';
const TABS = [ALL, ...groups.map((g) => g.name), ...(planned.length ? [NEXT] : [])];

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
      {item.state === 'waiting' && (
        <span className="part-dot">
          <span className="sr-only">Waiting for a second check</span>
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
          <button key={t} aria-pressed={t === tab} onClick={() => onTab(t)}>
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
      {shown.some((i) => i.state === 'waiting') && tab !== NEXT && (
        <p className="part-legend">
          <span className="part-dot" aria-hidden="true" /> Waiting for a second check
        </p>
      )}
    </main>
  );
}
