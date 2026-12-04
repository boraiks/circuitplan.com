// A ring that fills and turns into a tick: everything is done. `still` shows it without moving,
// when it has been seen before.
export function FinishTick({ still = false }: { still?: boolean }) {
  return (
    <svg className="finish-tick" data-still={still ? '' : undefined} width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
      <circle className="finish-wave" cx="32" cy="32" r="30" fill="none" stroke="var(--accent)" strokeWidth="3" />
      <circle className="finish-track" cx="32" cy="32" r="28" fill="none" stroke="var(--accent-soft)" strokeWidth="4" />
      <circle className="finish-ring" cx="32" cy="32" r="28" pathLength={1} transform="rotate(-90 32 32)" fill="none" stroke="var(--accent)" strokeWidth="4" />
      <circle className="finish-disc" cx="32" cy="32" r="30" fill="var(--accent)" />
      <path className="finish-mark" d="M19 33l9 9 18-20" pathLength={1} fill="none" stroke="var(--on-accent)" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
