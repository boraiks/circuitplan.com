import { useEffect, useState } from 'react';
import type { DragEvent } from 'react';
import { SCHEMATIC_FILES } from '../../../core/src/import.ts';

const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files');

// What the file pickers take: a picture, or a schematic file (LTspice, with its symbol files, KiCad,
// or a SPICE netlist with its model files).
export const OPEN_ACCEPT = ['image/*', ...SCHEMATIC_FILES].join(',');

// Dropping a picture, or schematic files, on an area.
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length) onFiles(files);
      },
    },
  };
}

// Pasting an image anywhere on the page (a screenshot straight from the clipboard).
export function useImagePaste(enabled: boolean, onImage: (file: File) => void) {
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      onImage(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [enabled, onImage]);
}
