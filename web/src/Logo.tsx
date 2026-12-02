// The mark: a jumper wire arching between two breadboard holes.
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      <rect width="30" height="30" rx="8" fill="var(--accent)" />
      <path d="M9 21V15a6 6 0 0 1 12 0v6" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <rect x="6.5" y="20" width="5" height="5" rx="1" fill="#fff" />
      <rect x="18.5" y="20" width="5" height="5" rx="1" fill="#fff" />
    </svg>
  );
}
