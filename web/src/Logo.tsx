// The mark: a firefly with an LED for a body and circuit traces for antennae. One half is drawn,
// the other is its mirror image.
const INK = 'var(--text)';
const GREEN = 'var(--accent)';

const half = (
  <>
    <path d="M538 236L584 174H642" fill="none" stroke={INK} strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="680" cy="174" r="30" fill="none" stroke={INK} strokeWidth="24" />
    <path d="M612 344C762 346 851 452 874 594C810 651 711 664 636 622C626 529 623 436 612 344ZM664 444L766 514L746 542L650 474Z" fill={INK} fillRule="evenodd" />
  </>
);

export function Logo({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="113 84 800 800" aria-hidden="true">
      <g transform="rotate(34 500 514)">
        {half}
        <g transform="matrix(-1 0 0 1 1000 0)">{half}</g>
        <path d="M426 278C426 226 456 206 500 206C544 206 574 226 574 278C574 320 548 346 500 346C452 346 426 320 426 278Z" fill={INK} />
        <rect x="408" y="376" width="184" height="46" rx="15" fill={INK} />
        <path d="M418 446H582V650A82 82 0 0 1 418 650Z" fill={GREEN} />
        <path d="M454 490V646A48 48 0 0 0 494 692" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="22" strokeLinecap="round" />
        <path d="M500 788V872M386 758L336 822M614 758L664 822" fill="none" stroke={GREEN} strokeWidth="34" strokeLinecap="round" />
      </g>
    </svg>
  );
}
