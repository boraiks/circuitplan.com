import { Component } from 'react';
import type { ReactNode } from 'react';
import { SOURCE_URL } from './Footer.tsx';
import { forgetWork } from './work.ts';

// If a screen breaks, say so and offer a way on instead of leaving an empty page.
export class Rescue extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="rescue" role="alert">
        <h1 className="title">Something went wrong</h1>
        <p className="detail">Load the page again: your circuit is still here. If it happens again, start over.</p>
        <div className="rescue-actions">
          <button className="btn next" onClick={() => window.location.reload()}>
            Load again
          </button>
          <button
            className="btn"
            onClick={() => {
              forgetWork();
              window.location.assign(window.location.pathname);
            }}
          >
            Start over
          </button>
        </div>
        <a href={`${SOURCE_URL}/issues`} target="_blank" rel="noreferrer">
          Report the problem
        </a>
      </main>
    );
  }
}
