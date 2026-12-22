import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { findReaders } from './read/reader.ts';
import { Rescue } from './Rescue.tsx';
import './styles.css';
import { counted } from './usage.ts';
import { storedWork } from './work.ts';
import type { Work } from './work.ts';

void findReaders();
counted('visit');

// A circuit kept in the tab is checked against the catalog before it opens again. Without one,
// the app starts at once, and the catalog comes after the first screen.
async function savedWork(): Promise<Work | null> {
  if (!storedWork()) return null;
  try {
    const [{ catalog }, { keptWork }] = await Promise.all([import('./data.ts'), import('./reopen.ts')]);
    return keptWork(catalog);
  } catch {
    return null;
  }
}

void savedWork().then((saved) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Rescue>
        <App saved={saved} />
      </Rescue>
    </StrictMode>,
  ),
);
