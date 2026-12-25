import { Logo } from './Logo.tsx';
import { MAIL, SOURCE_URL } from './repo.ts';
import { inOrder, logoSrc, SPONSOR_PAGE, TO_SPONSOR } from './sponsors.ts';

export { SOURCE_URL };
const MAKER_URL = 'https://github.com/boraiks';
const LINKEDIN_URL = 'https://www.linkedin.com/company/circuitplan';

// Our own pages on GitHub open in a new tab and are told only that the visit came from
// this site (its name, never the page or a circuit), so the repository's traffic page can
// count visits from circuitplan.com. Links to anyone else's site send nothing.
export const TO_GITHUB = { target: '_blank', rel: 'noopener', referrerPolicy: 'origin' } as const;
const TO_OTHERS = { target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' } as const;

// A link that leaves the site, with a small arrow saying so: to our GitHub pages unless `to` says otherwise.
function Away({ href, to = TO_GITHUB, children }: { href: string; to?: typeof TO_GITHUB | typeof TO_OTHERS; children: string }) {
  return (
    <a href={href} {...to}>
      {children}
      <svg className="foot-away" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M4.5 2.5h5v5M9.5 2.5l-7 7" />
      </svg>
    </a>
  );
}

// Brand and links on top, then the sponsors once there are any, the small print and who made it
// in one line below.
export function Footer({ onExample, onDraw, onHow, onParts }: { onExample: () => void; onDraw: () => void; onHow: () => void; onParts: () => void }) {
  const sponsors = inOrder();
  return (
    <footer className="site-footer">
      <div className="foot-card">
        <div className="foot-top">
          <div className="foot-brand">
            <div className="brand">
              <Logo size={42} />
              <span className="wordmark">CircuitPlan</span>
            </div>
            <p>Breadboard guides that never guess a pin. Snap your lab schematic or pick your modules. Check it, build it step by step. Free and open source.</p>
            <a className="foot-mail" href={`mailto:${MAIL}`}>
              <svg viewBox="0 0 18 14" aria-hidden="true">
                <path d="M2.5 1h13A1.5 1.5 0 0 1 17 2.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 1 11.5v-9A1.5 1.5 0 0 1 2.5 1ZM1.4 2.2 9 8l7.6-5.8" />
              </svg>
              {MAIL}
            </a>
          </div>
          <nav className="foot-cols" aria-label="Footer">
            <div>
              <div className="foot-h">Build</div>
              <button onClick={onExample}>Try the example</button>
              <button onClick={onDraw}>Draw a circuit</button>
              <a href="/schematic-checker">Schematic check</a>
              <button onClick={onHow}>How it works</button>
              <button onClick={onParts}>Parts</button>
            </div>
            <div>
              <div className="foot-h">Project</div>
              <a href="/about">About</a>
              <Away href={SOURCE_URL}>Source code</Away>
              <Away href={`${SOURCE_URL}/issues`}>Report a problem</Away>
              <Away href={`${SOURCE_URL}/blob/main/LICENSE`}>AGPL-3.0 license</Away>
              <a href={SPONSOR_PAGE}>Sponsor</a>
              <Away href={LINKEDIN_URL} to={TO_OTHERS}>LinkedIn</Away>
            </div>
          </nav>
        </div>
        {sponsors.length > 0 && (
          <div className="foot-sponsors">
            <div className="foot-h">Sponsored by</div>
            <div className="foot-logos">
              {sponsors.map((s) => (
                <a key={s.name} href={s.url} className={s.lead ? 'lead' : undefined} {...TO_SPONSOR}>
                  <img src={logoSrc(s)} alt={s.name} loading="lazy" />
                </a>
              ))}
            </div>
          </div>
        )}
        <div className="foot-bottom">
          <div className="foot-legal">
            <p className="foot-copy">© 2026 boraiks · No account needed</p>
            <p>CircuitPlan is an independent project. Part numbers, datasheets and trademarks belong to their manufacturers.</p>
          </div>
          <p className="foot-made">
            Built by{' '}
            <a href={MAKER_URL} {...TO_GITHUB}>
              bora
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
