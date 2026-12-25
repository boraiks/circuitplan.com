// On a phone the pages are behind one button in the top bar, on every screen. What is needed all
// the time while checking or building stays where it is used, not in here.

import { Suspense, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import { ConnectIcon } from './connect/ConnectIcon.tsx';
import { SOURCE_URL, TO_GITHUB } from './Footer.tsx';
import { GitHubMark } from './GitHubStar.tsx';
import { Logo } from './Logo.tsx';
import { lazily } from './lazily.ts';
import { ThemeItem } from './ThemeButton.tsx';

// Sharing is offered while a circuit is checked or built, and loads with it.
const ShareItem = lazily(() => import('./ShareButton.tsx').then((m) => m.ShareItem));

const icon = { width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const HowIcon = () => (
  <svg {...icon} strokeWidth="1.8">
    <path d="M4.3 4.6a2.7 2.7 0 1 1 4.1 2.3C7.5 7.5 7 7.9 7 8.7M7 11.6v.01" />
  </svg>
);

export const PartsIcon = () => (
  <svg {...icon} strokeWidth="1.5">
    <rect x="3.4" y="2.2" width="7.2" height="9.6" rx="1.4" />
    <path d="M1.2 4.8h2.2M1.2 9.2h2.2M10.6 4.8h2.2M10.6 9.2h2.2" />
  </svg>
);

export const CommunityIcon = () => (
  <svg {...icon} strokeWidth="1.5">
    <circle cx="5" cy="4.6" r="2" />
    <path d="M1.6 11.6a3.4 3.4 0 0 1 6.8 0" />
    <circle cx="10.1" cy="5.2" r="1.6" />
    <path d="M9.6 8.4a2.9 2.9 0 0 1 3 3.2" />
  </svg>
);

const NewIcon = () => (
  <svg {...icon} strokeWidth="1.8">
    <path d="M7 2.2v9.6M2.2 7h9.6" />
  </svg>
);

export const DrawIcon = () => (
  <svg {...icon} strokeWidth="1.6">
    <path d="M2.2 11.8l.6-2.7 6.5-6.5a1.4 1.4 0 0 1 2 2L4.9 11.2z" />
  </svg>
);

const BackIcon = () => (
  <svg {...icon} strokeWidth="1.8">
    <path d="M11.5 7h-9m3.7-3.7L2.5 7l3.7 3.7" />
  </svg>
);

interface Props {
  // The page on screen, if it is one of these.
  at?: 'start' | 'draw' | 'connect' | 'parts' | 'community';
  // The circuit being worked on, while another page is open.
  circuit?: string;
  // The circuit on screen, while it is checked or built and can be shared; and whether it can be posted
  // to the community from there.
  sharing?: { circuit: Circuit; community: boolean };
  onCircuit: () => void;
  onNew: () => void;
  onDraw: () => void;
  onConnect: () => void;
  onHow: () => void;
  onParts: () => void;
  onCommunity: () => void;
}

export function Menu({ at, circuit, sharing, onCircuit, onNew, onDraw, onConnect, onHow, onParts, onCommunity }: Props) {
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();
  const item = (mark: ReactNode, text: ReactNode, open: () => void, current = false) => (
    <button
      className="menu-item"
      aria-current={current ? 'page' : undefined}
      onClick={() => {
        close();
        open();
      }}
    >
      <span className="nav-dot">{mark}</span>
      <span>{text}</span>
    </button>
  );
  return (
    <>
      <button className="menu-button" aria-label="Menu" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}>
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M3 5.5h16M3 11h16M3 16.5h16" />
        </svg>
      </button>
      {/* A tap beside it closes it, and so do Escape and a phone's own back button. */}
      <dialog className="menu" ref={drawer} aria-label="Menu" onClick={(e) => e.target === e.currentTarget && close()}>
        <div className="menu-inside">
          <div className="menu-head">
            <Logo />
            <span className="wordmark">CircuitPlan</span>
            <button className="menu-close" aria-label="Close the menu" onClick={close}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
          <nav className="menu-list" aria-label="Pages">
            {circuit !== undefined &&
              item(
                <BackIcon />,
                <>
                  Back to your circuit
                  <small>{circuit}</small>
                </>,
                onCircuit,
              )}
            {sharing && (
              <Suspense fallback={null}>
                <ShareItem circuit={sharing.circuit} community={sharing.community} />
              </Suspense>
            )}
            {item(<NewIcon />, 'New schematic', onNew, at === 'start')}
            {item(<ConnectIcon />, 'Connect', onConnect, at === 'connect')}
            {item(<DrawIcon />, 'Draw a circuit', onDraw, at === 'draw')}
            {item(<HowIcon />, 'How it works', onHow)}
            {item(<PartsIcon />, 'Parts', onParts, at === 'parts')}
            {item(<CommunityIcon />, 'Community', onCommunity, at === 'community')}
          </nav>
          <div className="menu-list menu-end">
            <ThemeItem />
            <a className="menu-item" href={SOURCE_URL} {...TO_GITHUB} onClick={close}>
              <span className="nav-dot">
                <GitHubMark size={15} />
              </span>
              <span>Star on GitHub</span>
            </a>
          </div>
        </div>
      </dialog>
    </>
  );
}
