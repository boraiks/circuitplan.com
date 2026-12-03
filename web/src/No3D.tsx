import type { ReactNode } from 'react';

// Where a 3D picture would be, in a browser that can't draw one.
export function No3D({ children }: { children?: ReactNode }) {
  return (
    <div className="no-3d" role="status">
      <strong>This browser can't show 3D</strong>
      {children && <span>{children}</span>}
      <span>Another browser or your phone may.</span>
    </div>
  );
}
