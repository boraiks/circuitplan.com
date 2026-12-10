// Circuits people posted from the Share button, the newest first or the most built. One opens on
// the Check screen, as any shared link does. A post this browser reported is not shown to it again,
// only a note with a way to take the report back. A card shows the schematic or the finished
// breadboard, whichever is picked, and the other one while the mouse is on it.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import { fromShareCode } from '../../core/src/share.ts';
import { TOPICS } from '../../server/protocol.ts';
import type { Posted, Sort, Topic } from '../../server/protocol.ts';
import { boardPicture, letGo } from './boardPicture.ts';
import { MiniSchematic } from './check/MiniSchematic.tsx';
import { communityPage, isMarked, markCircuit, partsLine, unmarkCircuit } from './community.ts';
import { catalog } from './data.ts';
import { has3D } from './scene/has3d.ts';

type Look = 'schematic' | 'board';
const LOOK = 'circuitplan:look';
const keptLook = (): Look => {
  try {
    return has3D && localStorage.getItem(LOOK) === 'board' ? 'board' : 'schematic';
  } catch {
    return 'schematic';
  }
};

const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <circle cx="8" cy="8" r="5.5" />
    <path d="M12.2 12.2L16 16" />
  </svg>
);

// In schematic units: the smallest circuit is drawn as big as a 555 blinker, no bigger.
const LEAST = { w: 420, h: 294 };

const dayOf = (posted: string): string => {
  const at = new Date(posted);
  return at.toLocaleDateString('en', { day: 'numeric', month: 'short', ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

const BuiltIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 6.3l2.3 2.3 4.7-5" />
  </svg>
);

const FlagIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12.5V2m0 .6h7.2l-1.6 2.7 1.6 2.7H3" />
  </svg>
);

function PostCard({ post, look, onOpen }: { post: Posted; look: Look; onOpen: (code: string) => void }) {
  // Drawn here from the circuit itself; undefined while it is being read, null if it can't be.
  const [circuit, setCircuit] = useState<Circuit | null>();
  // The finished board, once drawn: null where it can't be.
  const [board, setBoard] = useState<string | null>();
  const [hovering, setHovering] = useState(false);
  const wanted = !!circuit && board === undefined && (look === 'board' || hovering);
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    void boardPicture(post.name, circuit!).then((url) => !gone && setBoard(url));
    return () => {
      gone = true;
    };
    // circuit is there whenever wanted is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, post.name]);
  const showBoard = !!board && (look === 'board') !== hovering;
  const [report, setReport] = useState<'' | 'sure' | 'sending' | 'reported' | 'undoing'>('');
  // Reported on an earlier visit; and taking it back found no server.
  const [earlier, setEarlier] = useState(false);
  const [off, setOff] = useState(false);
  useEffect(() => {
    let gone = false;
    fromShareCode(post.code, catalog).then(
      (c) => !gone && setCircuit(c),
      () => !gone && setCircuit(null),
    );
    void isMarked(post.code, 'report').then((yes) => {
      if (gone || !yes) return;
      setEarlier(true);
      setReport('reported');
    });
    return () => {
      gone = true;
    };
  }, [post.code]);
  // Asked twice, so a slip of the finger reports nothing.
  useEffect(() => {
    if (report !== 'sure') return;
    const t = setTimeout(() => setReport(''), 4000);
    return () => clearTimeout(t);
  }, [report]);
  const send = async () => {
    setReport('sending');
    await markCircuit(post.code, 'report');
    setReport('reported');
  };
  const undo = async () => {
    setReport('undoing');
    const answer = await unmarkCircuit(post.code, 'report');
    const failed = 'error' in answer && answer.error === 'off';
    setOff(failed);
    setReport(failed ? 'reported' : '');
    if (!failed) setEarlier(false);
  };
  // The short link opens it anywhere; a plain click opens it here without loading the page again.
  const open = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onOpen(post.code);
  };
  if (report === 'reported' || report === 'undoing') {
    return (
      <li className="post post-gone" role="status">
        <span>{off ? 'CircuitPlan can’t be reached. Try again in a moment.' : earlier ? 'You reported this post.' : 'Reported, thank you. We look at every report.'}</span>
        <button className="btn small" onClick={undo} disabled={report === 'undoing'}>
          Undo
        </button>
      </li>
    );
  }
  return (
    <li className="post" onPointerEnter={(e) => e.pointerType === 'mouse' && setHovering(true)} onPointerLeave={() => setHovering(false)}>
      <a className="cat-card post-card" href={`/s/${post.name}`} onClick={open}>
        <span className="cat-pic post-pic" data-board={showBoard || undefined}>
          {circuit ? <MiniSchematic circuit={circuit} least={LEAST} /> : <span className="cat-pic-wait" />}
          {board && <img className="post-board" src={board} alt="" />}
        </span>
        <span className="cat-text">
          <span className="cat-name">{post.title}</span>
          <span className="cat-sub">{circuit ? partsLine(circuit, catalog) : circuit === null ? 'This circuit can’t be opened.' : ''}</span>
          {/* At the foot of every card alike, whatever it has to say. */}
          <span className="post-bottom">
            {post.topics.length > 0 && (
              <span className="post-topics">
                {post.topics.map((t) => (
                  <span key={t} className="post-topic">
                    {t}
                  </span>
                ))}
              </span>
            )}
            <span className="post-foot">
              {post.built > 0 ? (
                <span className="post-built" title="Said it works once they built it">
                  <BuiltIcon />
                  {post.built} built it
                </span>
              ) : (
                <span>Be the first to build it</span>
              )}
              <span className="post-day">{dayOf(post.posted)}</span>
            </span>
          </span>
        </span>
      </a>
      <button className="post-report" data-sure={report === 'sure' || undefined} disabled={report === 'sending'} aria-label={report === 'sure' ? 'Press again to report this post' : 'Report this post'} title="Report this post" onClick={() => (report === 'sure' ? send() : setReport('sure'))}>
        <FlagIcon />
        {report === 'sure' && <span>Report it?</span>}
      </button>
    </li>
  );
}

export function CommunityPage({ onOpen }: { onOpen: (code: string) => void }) {
  const [topic, setTopic] = useState<Topic | ''>('');
  const [sort, setSort] = useState<Sort>('new');
  const [look, setLook] = useState<Look>(keptLook);
  const chooseLook = (l: Look) => {
    setLook(l);
    try {
      localStorage.setItem(LOOK, l);
    } catch {
      // Then it is picked again next time.
    }
  };
  // The scene that draws the boards goes with the page.
  useEffect(() => letGo, []);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [posts, setPosts] = useState<Posted[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'off'>('loading');
  // Only the answer to the last question asked is shown.
  const asked = useRef(0);

  // A search starts when the typing stops.
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const load = useCallback(
    async (from: number) => {
      const n = ++asked.current;
      setState('loading');
      const answer = await communityPage(topic, q, sort, from);
      if (n !== asked.current) return;
      if ('error' in answer) return setState('off');
      setPosts((now) => (from ? [...now, ...answer.circuits] : answer.circuits));
      setMore(answer.more);
      setState('ready');
    },
    [topic, q, sort],
  );
  // From the top again when the topic or the search changes.
  useEffect(() => {
    void load(0);
  }, [load]);

  const count = state === 'off' ? '' : state === 'loading' && !posts.length ? 'Loading…' : `${posts.length}${more ? '+' : ''} circuit${posts.length === 1 ? '' : 's'}${topic ? ` about ${topic}` : ''}${q ? ` with “${q}”` : ''}`;

  return (
    <main className="gallery catalog community">
      <header className="cat-head">
        <div>
          <h1>Community</h1>
          <p>
            Circuits people shared. Open one to check it against your schematic and build it. <span className="nowrap">To post yours, press Share on its Build screen.</span>
          </p>
        </div>
        <div className="search cat-search">
          <SearchIcon />
          <input type="search" value={text} placeholder="Search, like 555 or traffic light" aria-label="Search circuits" autoComplete="off" onChange={(e) => setText(e.target.value)} />
        </div>
      </header>

      <div className="cat-body">
        <aside className="cat-side">
          <nav className="cat-kinds" role="group" aria-label="Topic">
            {(['', ...TOPICS] as const).map((t) => (
              <button key={t || 'all'} className="cat-kind" aria-pressed={t === topic} onClick={() => setTopic(t)}>
                <span className="cat-kind-name">{t || 'All'}</span>
              </button>
            ))}
          </nav>
        </aside>

        <section className="cat-main" aria-label="Circuits" aria-busy={state === 'loading'}>
          <div className="cat-bar post-bar">
            <span className="cat-count">{count}</span>
            <div className="post-tools">
              {has3D && (
                <div className="post-sort" role="group" aria-label="Picture">
                  <button aria-pressed={look === 'schematic'} onClick={() => chooseLook('schematic')}>
                    Schematic
                  </button>
                  <button aria-pressed={look === 'board'} onClick={() => chooseLook('board')}>
                    Breadboard
                  </button>
                </div>
              )}
              <div className="post-sort" role="group" aria-label="Show first">
                <button aria-pressed={sort === 'new'} onClick={() => setSort('new')}>
                  Newest
                </button>
                <button aria-pressed={sort === 'built'} onClick={() => setSort('built')}>
                  Most built
                </button>
              </div>
            </div>
          </div>
          {state === 'off' ? (
            <p className="post-empty">The community can’t be reached right now. Try again in a moment.</p>
          ) : state === 'ready' && !posts.length ? (
            <p className="post-empty">{topic || q ? 'Nothing found. Try another topic or word.' : 'Nothing here yet. Build a circuit, press Share and post it: it will be the first.'}</p>
          ) : (
            <ul className="cat-grid">
              {posts.map((p) => (
                <PostCard key={p.name} post={p} look={look} onOpen={onOpen} />
              ))}
            </ul>
          )}
          {more && state !== 'off' && (
            <button className="btn post-more" disabled={state === 'loading'} onClick={() => load(posts.length)}>
              Show more
            </button>
          )}
        </section>
      </div>
    </main>
  );
}
