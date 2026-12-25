// What the boards beside the breadboard are all drawn with, so that they look alike: the Uno (uno.ts),
// the ESP32 boards (esp32.ts) and the modules (module.ts).

import * as THREE from 'three';
import type { ModelKit } from './kit.ts';

// Lit as matte: with nothing shiny around to reflect, metal looks dark.
export const TIN = { color: 0xc9cdd2, metalness: 0.35, roughness: 0.4 };
// The black of an ESP32 board: charcoal, so that the black plastic and chips on it stand out.
export const BLACK_BOARD = '#2a2d33';
// The gold and the tin of its pads, and the white of its print.
export const GOLD = '#d2b265';
export const TINNED = '#d5d8dc';
export const PRINT = '#f2f3f4';
export const CHIP = 0x232427;
export const CHIP_PRINT = '#c9ccd0';
// Small parts: the black of a resistor, the tan of a ceramic capacitor, and a lamp.
export const SMALL = { dark: 0x2b2c2a, tan: 0xb59a6c, lamp: 0xf2c14e };

// How thick a board is.
export const BOARD_THICK = 0.63;
// A male header: pins 6 mm long and a plastic strip 2.5 mm high.
export const LEGS = 6 / 2.54;
export const STRIP = 2.5 / 2.54;

// A board that lies flat, its outline in u and v, with what `draw` prints on its top.
export function printedBoard(
  kit: ModelKit,
  outline: THREE.Shape,
  { length, width, thick, px, segments }: { length: number; width: number; thick: number; px: number; segments: number },
  draw: (ctx: CanvasRenderingContext2D, ink: (css: string) => string) => void,
  face: THREE.MeshStandardMaterial,
  side: THREE.Material,
): THREE.Mesh {
  const print = kit.canvasTexture(Math.round(length * px), Math.round(width * px), draw, { linear: true });
  face.map = print;
  const board = new THREE.Mesh(kit.track(new THREE.ExtrudeGeometry(outline, { depth: thick, bevelEnabled: false, curveSegments: segments })), [face, side]);
  // The shape is drawn in u and v: lying flat, its y has to point along +z, so it is turned
  // a quarter about x and its depth then rises from the underside.
  board.rotation.x = Math.PI / 2;
  // ExtrudeGeometry maps the texture by u and v in units: scale it to the board.
  print.repeat.set(1 / length, -1 / width);
  print.offset.set(0, 1);
  return board;
}

// The can of a crystal: a flat oval, `length` by `width` and `high`, its edges a little round.
export function crystalCan(kit: ModelKit, length: number, width: number, high: number): THREE.BufferGeometry {
  const bevel = 0.12;
  const r = width / 2 - bevel;
  const half = length / 2 - width / 2;
  const oval = new THREE.Shape();
  oval.absarc(-half, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  oval.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false);
  return kit.track(new THREE.ExtrudeGeometry(oval, { depth: high - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 24 }));
}

// The top of a bare metal capacitor: its vent, and the dark mark on its minus side.
export const canTop = (kit: ModelKit): THREE.CanvasTexture =>
  kit.canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#d6d9dd';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#25272a';
    ctx.beginPath();
    ctx.arc(128, 128, 128, Math.PI * 0.62, Math.PI * 1.38);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#9aa0a6';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 64);
    ctx.lineTo(128, 192);
    ctx.moveTo(64, 128);
    ctx.lineTo(192, 128);
    ctx.stroke();
  });

// The antenna of a small radio board, in the colour and the width of line it is given: a track that winds away
// from its near left corner, `turns` times to and fro across.
export function windingAntenna(ctx: CanvasRenderingContext2D, { x, y, wide, deep, turns }: { x: number; y: number; wide: number; deep: number; turns: number }): void {
  const step = wide / (2 * turns);
  ctx.beginPath();
  ctx.moveTo(x, y + deep);
  for (let i = 0; i < 2 * turns; i++) {
    const to = i % 2 ? y + deep : y;
    ctx.lineTo(x + i * step, to);
    ctx.lineTo(x + (i + 1) * step, to);
  }
  ctx.lineTo(x + wide, y + deep);
  ctx.stroke();
}
