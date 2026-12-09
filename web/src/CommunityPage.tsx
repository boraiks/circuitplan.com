// Circuits people posted from the Share button, the newest first. One opens on the Check screen,
// as any shared link does.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import { fromShareCode } from '../../core/src/share.ts';
import { TOPICS } from '../../server/protocol.ts';
import type { Posted, Topic } from '../../server/protocol.ts';
import { MiniSchematic } from './check/MiniSchematic.tsx';
import { communityPage, partsLine } from './community.ts';
import { catalog } from './data.ts';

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

function PostCard({ post, onOpen }: { post: Posted; onOpen: (code: string) => void }) {
  // Drawn here from the circuit itself; undefined while it is being read, null if it can't be.
  const [circuit, setCircuit] = useState<Circuit | null>();
  useEffect(() => {
    let gone = false;
    fromShareCode(post.code, catalog).then(
      (c) => !gone && setCircuit(c),
      () => !gone && setCircuit(null),
    );
    return () => {
      gone = true;
    };
  }, [post.code]);
  // The short link opens it anywhere; a plain click opens it here without loading the page again.
  const open = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onOpen(post.code);
  };
  return (
    <a className="cat-card post-card" href={`/s/${post.name}`} onClick={open}>
      <span className="cat-pic post-pic">{circuit ? <MiniSchematic circuit={circuit} least={LEAST} /> : <span className="cat-pic-wait" />}</span>
      <span className="cat-text">
        <span className="cat-name">{post.title}</span>
        <span className="cat-sub">{circuit ? partsLine(circuit, catalog) : circuit === null ? 'This circuit can’t be opened.' : ''}</span>
        <span className="cat-meta">
          {post.topics.map((t) => (
            <span key={t} className="post-topic">
              {t}
            </span>
          ))}
          <span className="post-day">{dayOf(post.posted)}</span>
        </span>
      </span>
    </a>
  );
}

export function CommunityPage({ onOpen }: { onOpen: (code: string) => void }) {
  const [topic, setTopic] = useState<Topic | ''>('');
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
      const answer = await communityPage(topic, q, from);
      if (n !== asked.current) return;
      if ('error' in answer) return setState('off');
      setPosts((now) => (from ? [...now, ...answer.circuits] : answer.circuits));
      setMore(answer.more);
      setState('ready');
    },
    [topic, q],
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
          <div className="cat-bar">
            <span className="cat-count">{count}</span>
          </div>
          {state === 'off' ? (
            <p className="post-empty">The community can’t be reached right now. Try again in a moment.</p>
          ) : state === 'ready' && !posts.length ? (
            <p className="post-empty">{topic || q ? 'Nothing found. Try another topic or word.' : 'Nothing here yet. Build a circuit, press Share and post it: it will be the first.'}</p>
          ) : (
            <ul className="cat-grid">
              {posts.map((p) => (
                <li key={p.name}>
                  <PostCard post={p} onOpen={onOpen} />
                </li>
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
