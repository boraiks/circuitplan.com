// The kinds of part, each drawn small as in a schematic or as it looks: for the parts page
// and for the list of parts to draw with.

export const ALL = 'All';
export const NEXT = 'Coming next';

const KINDS: Record<string, string> = {
  [ALL]: 'M2 2h4v4H2zM8 2h4v4H8zM2 8h4v4H2zM8 8h4v4H8z',
  Basics: 'M1 7h1.6l1.2-3 2.1 6 2.2-6 2.1 6 1.2-3H13',
  Boards: 'M1.5 3.5h11v7h-11zM3.5 5.5v.01M5.5 5.5v.01M7.5 5.5v.01M9.5 5.5v.01M3.5 8.5v.01M5.5 8.5v.01M7.5 8.5v.01M9.5 8.5v.01M12.5 5.8h1v2.4h-1',
  Modules: 'M1.5 2.5h11v6.5h-11zM5.6 5.7a1.3 1.3 0 1 0-2.6 0a1.3 1.3 0 1 0 2.6 0M11 5.7a1.3 1.3 0 1 0-2.6 0a1.3 1.3 0 1 0 2.6 0M4.5 9v3M6.2 9v3M7.8 9v3M9.5 9v3',
  Transistors: 'M1.5 7H5M5 3v8M5 5.6l5.5-3.2M5 8.4l5.5 3.2',
  Displays: 'M4 1.5h6V7H4zM4 7h6v5.5H4z',
  Timers: 'M7 1.6a5.4 5.4 0 1 0 0 10.8a5.4 5.4 0 1 0 0-10.8M7 4.2V7.2l2.1 1.3',
  'Op-amps': 'M2.8 1.8L12 7l-9.2 5.2z',
  'Logic gates': 'M3.2 2.5h3.3a4.5 4.5 0 0 1 0 9H3.2zM1 5h2.2M1 9h2.2M11 7h2',
  'More logic': 'M3.5 3h7v8h-7zM1.2 5.2h2.3M1.2 8.8h2.3M10.5 5.2h2.3M10.5 8.8h2.3',
  Regulators: 'M3 4h8v5H3zM1 6.5h2M11 6.5h2M7 9v3.5',
  Others: 'M2.5 7a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0M5.8 7a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0M9.1 7a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0',
  [NEXT]: 'M7 2.5v9M2.5 7h9',
};

export const Icon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export const KindIcon = ({ kind }: { kind: string }) => <Icon d={KINDS[kind] ?? KINDS.Others} />;
