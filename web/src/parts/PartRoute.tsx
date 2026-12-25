// A part's page, from its address. An address for a part that isn't in the list shows the list.

import { useEffect } from 'react';
import { library } from './list.ts';
import { PartPage } from './PartPage.tsx';

export function PartRoute({ id, onMissing, onBack, onReview, onConnect }: { id: string; onMissing: () => void; onBack: () => void; onReview: () => void; onConnect: (id: string) => void }) {
  const part = library.find((i) => i.id === id);
  useEffect(() => {
    if (part) document.title = `${part.name} · CircuitPlan`;
    else onMissing();
  }, [part, onMissing]);
  return part ? <PartPage item={part} onBack={onBack} onReview={onReview} onConnect={onConnect} /> : null;
}
