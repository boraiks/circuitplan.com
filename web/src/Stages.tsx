// The three stages of a build in the top bar: what is done, where you are, what is next.

const NAMES = ['Snap', 'Check', 'Build'];

interface Props {
  // The stage on screen.
  at: number;
  // The ones that can be opened.
  open: boolean[];
  onOpen: (stage: number) => void;
}

export function Stages({ at, open, onOpen }: Props) {
  return (
    <nav className="stages" aria-label="Stage">
      <ol>
        {NAMES.map((name, i) => (
          <li key={name} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
            <button aria-current={i === at ? 'step' : undefined} aria-disabled={!open[i]} onClick={() => open[i] && onOpen(i)}>
              <span className="stage-dot">
                {i < at ? (
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-label="Done">
                    <path d="M2.2 6.4l2.6 2.6 5-5.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              {name}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
