// The parts page as a catalog: the kinds down the side with how many of each, then every part
// as a card or as a row of a list, grouped by kind. Each shows its package and maker, and who
// compared it with its datasheet: a person (a tick), or only AI so far (amber).

import { useEffect, useMemo, useRef, useState } from 'react';
import { planned } from '../data.ts';
import { find, libraryFindable } from './find.ts';
import { ALL, Icon, KindIcon, NEXT } from './KindIcon.tsx';
import { groups, library } from './list.ts';
import { countOf } from './library.ts';
import type { LibraryItem } from './library.ts';
import { PICTURE, usePictures } from './pictures.ts';

const TABS = [ALL, ...groups.map((g) => g.name), ...(planned.length ? [NEXT] : [])];

const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <circle cx="7.75" cy="7.75" r="4.75" />
    <path d="M11.4 11.4L15.5 15.5" />
  </svg>
);

type View = 'grid' | 'list';
const VIEW_KEY = 'circuitplan:parts-view';
const COUNT: Record<string, number> = { [ALL]: library.length, [NEXT]: planned.length, ...Object.fromEntries(groups.map((g) => [g.name, g.items.length])) };
const BY_STATE = { person: library.filter((i) => i.state === 'person').length, ai: library.filter((i) => i.state === 'ai').length };

// What it comes in, in the words of a parts list: DIP-14, TO-92, or how many legs.
function packageOf(item: LibraryItem): string {
  const p = item.chip?.package;
  if (!p) return `${item.legs.length} legs`;
  if (p.type === 'DIP' || p.type === 'SOIC') return `${p.type}-${p.pins}`;
  return p.type.startsWith('TO-') ? p.type : `${p.pins} pins`;
}
const makerOf = (item: LibraryItem): string => item.chip?.manufacturer ?? 'Any maker';

function State({ item }: { item: LibraryItem }) {
  if (item.state === 'ai')
    return (
      <span className="cat-state ai" title="Checked by AI only so far">
        <i aria-hidden="true" />
        AI only
      </span>
    );
  if (item.state === 'person')
    return (
      <span className="cat-state person" title="Checked by a person against its datasheet">
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.8 6.3l2.1 2.1 4.3-4.6" />
        </svg>
        <span className="sr-only">Checked by a person</span>
      </span>
    );
  return null;
}

type Open = (id: string, picture: HTMLElement | null) => void;

function Card({ item, picture, onPart }: { item: LibraryItem; picture?: string; onPart: Open }) {
  const image = useRef<HTMLImageElement>(null);
  return (
    <button className="cat-card" onClick={() => onPart(item.id, image.current)}>
      <span className="cat-pic">
        {picture ? <img ref={image} src={picture} alt="" width={PICTURE.width} height={PICTURE.height} /> : <span className="cat-pic-wait" />}
        <State item={item} />
      </span>
      <span className="cat-text">
        <span className="cat-name">{item.name}</span>
        <span className="cat-sub">{item.short}</span>
        <span className="cat-meta">
          <span className="cat-pack">{packageOf(item)}</span>
          <span>{makerOf(item)}</span>
        </span>
      </span>
    </button>
  );
}

function Row({ item, picture, onPart }: { item: LibraryItem; picture?: string; onPart: Open }) {
  const image = useRef<HTMLImageElement>(null);
  return (
    <li>
      <button className="cat-row" onClick={() => onPart(item.id, image.current)}>
        <span className="cat-thumb">{picture && <img ref={image} src={picture} alt="" width={PICTURE.width} height={PICTURE.height} />}</span>
        <span className="cat-row-name">
          <span className="cat-name">{item.name}</span>
          <span className="cat-sub">{item.short}</span>
        </span>
        <span className="cat-pack">{packageOf(item)}</span>
        <span className="cat-maker">{makerOf(item)}</span>
        <span className="cat-row-state">
          <State item={item} />
        </span>
        <svg className="cat-go" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5L10.5 8 6 12.5" />
        </svg>
      </button>
    </li>
  );
}

export function PartsCatalog({ tab, onTab, onPart }: { tab: string; onTab: (tab: string) => void; onPart: Open }) {
  const [text, setText] = useState('');
  // A list unless cards were chosen: there are hundreds of parts.
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'));
  const search = useRef<HTMLInputElement>(null);
  const searching = text.trim() !== '';

  const shown = useMemo(
    () => (searching ? find(library, text, libraryFindable) : tab === ALL ? library : library.filter((i) => i.group === tab)),
    [text, tab, searching],
  );
  // All of them come in their kinds, one after the other; a search or a kind is one list.
  const sections = useMemo(
    () => (!searching && tab === ALL ? groups.map((g) => ({ name: g.name, items: g.items })) : [{ name: '', items: shown }]),
    [searching, tab, shown],
  );
  const pictures = usePictures(shown);

  const choose = (v: View) => {
    setView(v);
    if (v === 'grid') localStorage.setItem(VIEW_KEY, v);
    else localStorage.removeItem(VIEW_KEY);
  };
  const pick = (t: string) => {
    setText('');
    onTab(t);
  };

  // "/" goes to the search, as on most catalogs.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]');
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const kinds = TABS.map((t) => (
    <button key={t} className="cat-kind" aria-pressed={!searching && t === tab} onClick={() => pick(t)}>
      <span className="cat-kind-icon">
        <KindIcon kind={t} />
      </span>
      <span className="cat-kind-name">{t}</span>
      <span className="cat-kind-n">{COUNT[t]}</span>
    </button>
  ));

  return (
    <main className="gallery catalog">
      <header className="cat-head">
        <div>
          <h1>Parts</h1>
          <p>
            {countOf(library)} you can build with. A part's pins are from its datasheet{library.some((i) => i.chip?.module) && ", a module's from its labels"}. <span className="nowrap">More are added all the time.</span>
          </p>
        </div>
        <div className="search cat-search">
          <SearchIcon />
          <input ref={search} type="search" value={text} placeholder="Search, like 555 or op-amp" aria-label="Search parts" autoComplete="off" onChange={(e) => setText(e.target.value)} />
          {!text && <kbd aria-hidden="true">/</kbd>}
        </div>
      </header>

      <div className="cat-body">
        <aside className="cat-side">
          <nav className="cat-kinds" role="group" aria-label="Kind of part">
            {kinds}
          </nav>
          <div className="cat-key">
            <span>
              <span className="cat-state person" aria-hidden="true">
                <svg viewBox="0 0 12 12">
                  <path d="M2.8 6.3l2.1 2.1 4.3-4.6" />
                </svg>
              </span>
              Checked by a person <b>{BY_STATE.person}</b>
            </span>
            <span>
              <span className="cat-state ai" aria-hidden="true">
                <i />
              </span>
              Checked by AI only <b>{BY_STATE.ai}</b>
            </span>
          </div>
        </aside>

        <section className="cat-main" aria-label="Parts">
          <div className="cat-bar">
            <span className="cat-count">
              {tab === NEXT && !searching ? `${planned.length} parts coming next` : searching ? `${shown.length} found` : `${countOf(shown)}${tab === ALL || tab === 'Modules' ? '' : ` in ${tab}`}`}
            </span>
            <div className="cat-view" role="group" aria-label="Show as">
              <button aria-pressed={view === 'list'} onClick={() => choose('list')} aria-label="List">
                <Icon d="M2 3.5h10M2 7h10M2 10.5h10" />
              </button>
              <button aria-pressed={view === 'grid'} onClick={() => choose('grid')} aria-label="Cards">
                <KindIcon kind={ALL} />
              </button>
            </div>
          </div>

          {tab === NEXT && !searching ? (
            <ul className="cat-grid">
              {planned.map((p) => (
                <li key={p.id} className="cat-planned">
                  <span className="cat-name">{p.name}</span>
                  <span className="cat-sub">{p.why}</span>
                  <span className="cat-meta">Needs {p.needs}</span>
                </li>
              ))}
            </ul>
          ) : (
            sections.map((s) => (
              <section key={s.name || 'all'} className="cat-section">
                {s.name && (
                  <h2>
                    {s.name} <span>{s.items.length}</span>
                  </h2>
                )}
                {view === 'grid' ? (
                  <ul className="cat-grid">
                    {s.items.map((item) => (
                      <li key={item.id}>
                        <Card item={item} picture={pictures.get(item.id)} onPart={onPart} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul className="cat-list">
                    {s.items.map((item) => (
                      <Row key={item.id} item={item} picture={pictures.get(item.id)} onPart={onPart} />
                    ))}
                  </ul>
                )}
              </section>
            ))
          )}
          {searching && shown.length === 0 && <p className="part-legend">Nothing found for "{text.trim()}". Try a shorter word.</p>}
        </section>
      </div>
    </main>
  );
}
