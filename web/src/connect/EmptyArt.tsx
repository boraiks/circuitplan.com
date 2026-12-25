// The bench with nothing on it yet: a board and two modules in outline, and wires on their way between them.
export const EmptyArt = () => (
  <svg className="cn-art" viewBox="0 0 420 170" aria-hidden="true">
    <path className="cn-art-wire" pathLength={1} d="M92 58H116Q124 58 124 50V30Q124 22 132 22H186Q194 22 194 30V46" style={{ stroke: '#1d9e75' }} />
    <path className="cn-art-wire" pathLength={1} d="M92 74H134Q142 74 142 66V42Q142 34 150 34H172Q180 34 180 42V46" style={{ stroke: '#e8743b', animationDelay: '0.25s' }} />
    <path className="cn-art-wire" pathLength={1} d="M328 104H302Q294 104 294 112V140Q294 148 286 148H238Q230 148 230 140V126" style={{ stroke: 'var(--rail-plus)', animationDelay: '0.5s' }} />
    <path className="cn-art-wire" pathLength={1} d="M328 88H292Q284 88 284 96V130Q284 138 276 138H252Q244 138 244 130V126" style={{ stroke: 'var(--text)', animationDelay: '0.75s' }} />
    <g className="cn-art-part">
      <rect x="150" y="46" width="120" height="80" rx="7" />
      <path d="M166 54h40M214 54h40M178 118h34M220 118h34" strokeDasharray="1.5 5" />
      <rect x="140" y="62" width="24" height="20" rx="2" />
      <rect x="196" y="84" width="52" height="15" rx="2" />
      <rect x="22" y="40" width="70" height="46" rx="6" />
      <circle cx="42" cy="59" r="11" />
      <circle cx="71" cy="59" r="11" />
      <rect x="328" y="74" width="64" height="44" rx="6" />
      <rect x="337" y="82" width="46" height="21" rx="2" />
    </g>
  </svg>
);
