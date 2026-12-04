import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { findReaders } from './read/reader.ts';
import { Rescue } from './Rescue.tsx';
import './styles.css';

void findReaders();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Rescue>
      <App />
    </Rescue>
  </StrictMode>,
);
