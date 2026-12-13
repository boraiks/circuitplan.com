import type { Editor } from './useEditor.ts';

const icon = { width: 18, height: 18, viewBox: '0 0 18 18', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const UndoRedo = ({ ed }: { ed: Editor }) => (
  <div className="undo">
    <button onClick={ed.undo} disabled={!ed.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
      <svg {...icon}>
        <path d="M6.5 4L3 7.5 6.5 11M3.4 7.5H10a4 4 0 0 1 0 8H7.5" />
      </svg>
    </button>
    <button onClick={ed.redo} disabled={!ed.canRedo} aria-label="Redo" title="Redo (Ctrl+Y)">
      <svg {...icon}>
        <path d="M11.5 4L15 7.5 11.5 11M14.6 7.5H8a4 4 0 0 0 0 8h2.5" />
      </svg>
    </button>
  </div>
);
