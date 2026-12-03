// The same two kinds of small screen as in the styles: a phone held upright (or a narrow window),
// and one held sideways, which is wide but very low.

import { useEffect, useState } from 'react';

export const UPRIGHT = '(max-width: 559px), (max-width: 820px) and (min-height: 501px)';
export const SIDEWAYS = '(min-width: 560px) and (max-height: 500px)';

const matches = (query: string) => typeof window !== 'undefined' && window.matchMedia(query).matches;

export const isUpright = () => matches(UPRIGHT);
// Where a keyboard would cover what is being looked at.
export const isPhone = () => matches(UPRIGHT) || matches(SIDEWAYS);

// The same, for a screen that looks different when the phone is turned.
export function useUpright(): boolean {
  const [upright, setUpright] = useState(isUpright);
  useEffect(() => {
    const query = window.matchMedia(UPRIGHT);
    const turned = () => setUpright(query.matches);
    query.addEventListener('change', turned);
    return () => query.removeEventListener('change', turned);
  }, []);
  return upright;
}
