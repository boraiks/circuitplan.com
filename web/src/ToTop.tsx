// The way back up a long page, such as the parts: a round button in the corner once the page has
// been scrolled down a little.

import { useEffect, useState } from 'react';

// Whether the page has been scrolled further down than px.
export function useScrolledPast(px: number): boolean {
  const [past, setPast] = useState(() => window.scrollY > px);
  useEffect(() => {
    const on = () => setPast(window.scrollY > px);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [px]);
  return past;
}

export function ToTop() {
  const shown = useScrolledPast(400);
  if (!shown) return null;
  const up = () => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return (
    <button className="to-top" onClick={up} aria-label="Back to the top" title="Back to the top">
      <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 14.5V3.5M4 8.5l5-5 5 5" />
      </svg>
    </button>
  );
}
