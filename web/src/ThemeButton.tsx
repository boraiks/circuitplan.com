// Switches between light and dark: a button in the top bar, and on a phone a line in the menu.

import { switchTheme, useTheme } from './theme.ts';
import type { Theme } from './theme.ts';

const icon = { viewBox: '0 0 18 18', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

// The theme it switches to.
const ThemeIcon = ({ to, size }: { to: Theme; size: number }) =>
  to === 'dark' ? (
    <svg {...icon} width={size} height={size}>
      <path d="M15 10.6A6.4 6.4 0 0 1 7.4 3a6.4 6.4 0 1 0 7.6 7.6z" />
    </svg>
  ) : (
    <svg {...icon} width={size} height={size}>
      <circle cx="9" cy="9" r="3.2" />
      <path d="M9 1.6v1.6M9 14.8v1.6M1.6 9h1.6M14.8 9h1.6M3.8 3.8l1.1 1.1M13.1 13.1l1.1 1.1M3.8 14.2l1.1-1.1M13.1 4.9l1.1-1.1" />
    </svg>
  );

const useOther = (): Theme => (useTheme() === 'dark' ? 'light' : 'dark');

export function ThemeButton() {
  const to = useOther();
  return (
    <button className="theme-button" aria-label={`Switch to ${to} theme`} title={`Switch to ${to} theme`} onClick={switchTheme}>
      <ThemeIcon to={to} size={19} />
    </button>
  );
}

export function ThemeItem() {
  const to = useOther();
  return (
    <button className="menu-item" onClick={switchTheme}>
      <span className="nav-dot">
        <ThemeIcon to={to} size={15} />
      </span>
      <span>{to === 'dark' ? 'Dark theme' : 'Light theme'}</span>
    </button>
  );
}
