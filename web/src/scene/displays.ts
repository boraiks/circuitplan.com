// The faces of the small displays on modules, and the coin cell of a clock (module.ts): pictures drawn
// as big as the face they go on, in hole pitches. A face that is longer away from you than across is
// read along that side, away from the pins.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ModelKit } from './kit.ts';

// Sharp close by, and no bigger than it has to be.
const px = (long: number) => Math.min(120, 2048 / long);

// Draws a face lying the way it is read, `long` by `short`, and turns it a quarter where that side goes
// away from you.
function read(kit: ModelKit, w: number, d: number, draw: (ctx: CanvasRenderingContext2D, long: number, short: number) => void): THREE.CanvasTexture {
  const [long, short] = [Math.max(w, d), Math.min(w, d)];
  const k = px(long);
  return kit.canvasTexture(Math.round(w * k), Math.round(d * k), (ctx) => {
    if (d > w) {
      ctx.translate(0, d * k);
      ctx.rotate(-Math.PI / 2);
    }
    ctx.scale(k, k);
    draw(ctx, long, short);
  });
}

// A character display that is lit and shows nothing: deep blue, with a cell for each character.
export function lcdFace(kit: ModelKit, w: number, d: number, [inLine, lines]: readonly [number, number]): THREE.CanvasTexture {
  return read(kit, w, d, (ctx, long, short) => {
    ctx.fillStyle = '#1a3f9e';
    ctx.fillRect(0, 0, long, short);
    const shade = ctx.createLinearGradient(0, 0, 0, short);
    shade.addColorStop(0, 'rgba(0,0,20,0.4)');
    shade.addColorStop(0.18, 'rgba(0,0,20,0)');
    shade.addColorStop(1, 'rgba(255,255,255,0.07)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, long, short);
    // Each cell is 5 dots by 8, so it is higher than it is wide, with a gap to the next.
    const pitch = (long * 0.93) / inLine;
    const wide = pitch * 0.82;
    const high = Math.min(wide * 1.75, ((short * 0.86) / lines) * 0.88);
    const row = high * 1.14;
    ctx.fillStyle = '#3c69cf';
    for (let i = 0; i < inLine; i++) {
      for (let j = 0; j < lines; j++) ctx.fillRect(long / 2 + (i - (inLine - 1) / 2) * pitch - wide / 2, short / 2 + (j - (lines - 1) / 2) * row - high / 2, wide, high);
    }
  });
}

// A block of round lamps that are off, pale on its dark face.
export function dotsFace(kit: ModelKit, w: number, d: number, count: number): THREE.CanvasTexture {
  const k = px(Math.max(w, d));
  return kit.canvasTexture(Math.round(w * k), Math.round(d * k), (ctx) => {
    ctx.scale(k, k);
    ctx.fillStyle = '#1b1c1f';
    ctx.fillRect(0, 0, w, d);
    const [dx, dy] = [w / count, d / count];
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < count; j++) {
        const [x, y, r] = [(i + 0.5) * dx, (j + 0.5) * dy, Math.min(dx, dy) * 0.39];
        const shine = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
        shine.addColorStop(0, '#f0ece6');
        shine.addColorStop(1, '#c9c2bb');
        ctx.fillStyle = shine;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

// The top of a flat lamp of three colours that is off: a round window in white, the three small lamps on
// their metal seen through it.
export function pixelFace(kit: ModelKit): THREE.CanvasTexture {
  const n = 128;
  return kit.canvasTexture(n, n, (ctx) => {
    ctx.fillStyle = '#f3f3ee';
    ctx.fillRect(0, 0, n, n);
    ctx.fillStyle = '#d9d6c4';
    ctx.beginPath();
    ctx.arc(n / 2, n / 2, n * 0.41, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#bdbab0';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#b9b7ab';
    for (const [x, y, w, h] of [[0.26, 0.3, 0.2, 0.4], [0.52, 0.24, 0.2, 0.22], [0.52, 0.52, 0.2, 0.22]]) ctx.fillRect(x * n, y * n, w * n, h * n);
    ctx.fillStyle = '#4b4a46';
    for (const [x, y] of [[0.35, 0.42], [0.61, 0.34], [0.61, 0.62], [0.35, 0.58]]) ctx.fillRect(x * n - 4, y * n - 4, 8, 8);
  });
}

// The glass of an OLED that is off: black, its area of dots a little lighter, and at the far end the
// strip its cable goes under.
export function glassFace(kit: ModelKit, w: number, d: number, turned: boolean): THREE.CanvasTexture {
  const k = px(Math.max(w, d));
  return kit.canvasTexture(Math.round(w * k), Math.round(d * k), (ctx) => {
    ctx.scale(k, k);
    ctx.fillStyle = '#0b0c0f';
    ctx.fillRect(0, 0, w, d);
    const strip = d * 0.2;
    ctx.fillStyle = '#1b1d21';
    ctx.fillRect(0, 0, w, strip);
    ctx.fillStyle = '#33363c';
    ctx.fillRect(w * 0.34, strip * 0.22, w * 0.32, strip * 0.5);
    // The dots: 128 by 64, too small to see one by one.
    const [aw, ad] = [w * 0.84, w * 0.42];
    const [ax, ay] = [(w - aw) / 2, strip + (d - strip - ad) * 0.4];
    ctx.fillStyle = '#161a26';
    ctx.fillRect(ax, ay, aw, ad);
    ctx.strokeStyle = '#2b3247';
    ctx.lineWidth = 0.04;
    ctx.strokeRect(ax, ay, aw, ad);
    // The light of the room on it, from the same side however it lies.
    const shine = turned ? ctx.createLinearGradient(w, d, 0, 0) : ctx.createLinearGradient(0, 0, w, d);
    for (const [at, a] of [[0, 0], [0.24, 0], [0.25, 0.13], [0.42, 0.06], [0.43, 0], [1, 0]]) shine.addColorStop(at, `rgba(200,215,255,${a})`);
    ctx.fillStyle = shine;
    ctx.fillRect(0, 0, w, d);
  });
}

// Seven-segment digits in a row, every segment to be seen, as on the display that goes in the
// breadboard (device.ts), and a colon in the middle.
export function digitsFace(kit: ModelKit, w: number, d: number, count: number): THREE.CanvasTexture {
  return read(kit, w, d, (ctx, long, short) => {
    ctx.fillStyle = '#1d1f22';
    ctx.fillRect(0, 0, long, short);
    const pitch = (long * 0.95) / count;
    const high = Math.min(short * 0.74, pitch * 1.35);
    const wide = high * 0.52;
    const line = high * 0.115;
    ctx.fillStyle = '#e8473d';
    const bar = (x: number, y: number, bw: number, bh: number) => {
      ctx.beginPath();
      ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, line * 0.4);
      ctx.fill();
    };
    const dot = (x: number, y: number) => {
      ctx.beginPath();
      ctx.arc(x, y, line * 0.62, 0, Math.PI * 2);
      ctx.fill();
    };
    // They lean a little, like the real ones.
    const lean = 0.12;
    const place = (x: number, draw: () => void) => {
      ctx.save();
      ctx.translate(long / 2 + x, short / 2);
      ctx.transform(1, 0, -lean, 1, 0, 0);
      draw();
      ctx.restore();
    };
    for (let i = 0; i < count; i++) {
      place((i - (count - 1) / 2) * pitch, () => {
        const [half, side] = [(high - line) / 2, (wide - line) / 2];
        for (const y of [-half, 0, half]) bar(0, y, wide - line * 1.5, line);
        for (const x of [-side, side]) for (const y of [-half / 2, half / 2]) bar(x, y, line, half - line * 0.5);
      });
    }
    if (count % 2 === 0) place(0, () => [-high * 0.2, high * 0.2].forEach((y) => dot(0, y)));
  });
}

// A coin cell in its holder, `r` wide to each side and `high`: a low ring of plastic open at two sides,
// the cell in it with its plus on top, and the metal clip that holds it.
export function coinCell(kit: ModelKit, r: number, high: number, { plastic, steel, clip, print }: { plastic: THREE.Material; steel: THREE.Material; clip: THREE.Material; print: string }, materials: THREE.MeshStandardMaterial[]): THREE.Mesh[] {
  const lathe = (line: [number, number][]) => kit.track(toCreasedNormals(new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), 72), 0.5));
  const inner = r * 0.9;
  const ring = new THREE.Mesh(lathe([[r, 0], [r, high * 0.66], [r - 0.05, high * 0.72], [inner, high * 0.72], [inner, 0.05], [0, 0.05]]), plastic);
  const [cell, top] = [inner - 0.08, high * 0.84];
  const body = new THREE.Mesh(lathe([[cell, 0.05], [cell, top - 0.1], [cell - 0.05, top - 0.03], [cell - 0.14, top], [0, top]]), steel);
  // Its plus sign.
  const map = kit.canvasTexture(256, 256, (ctx) => {
    ctx.strokeStyle = print;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(128, 88);
    ctx.lineTo(128, 168);
    ctx.moveTo(88, 128);
    ctx.lineTo(168, 128);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 104, 0, Math.PI * 2);
    ctx.stroke();
  });
  const ink = kit.mat(0xffffff, { map, transparent: true, roughness: 0.6 });
  materials.push(ink);
  const sign = new THREE.Mesh(kit.track(new THREE.PlaneGeometry(cell * 1.7, cell * 1.7)), ink);
  sign.rotation.x = -Math.PI / 2;
  sign.position.y = top + 0.006;
  // The clip comes up over the edge at the far side and lies on the cell.
  const arm = [
    { size: [r * 0.62, 0.1, r * 0.42], at: [0, top + 0.06, -r * 0.78] },
    { size: [r * 0.62, top + 0.1, 0.12], at: [0, (top + 0.1) / 2, -r * 0.99] },
  ].map(({ size: [x, y, z], at }) => {
    const m = new THREE.Mesh(kit.track(new THREE.BoxGeometry(x, y, z)), clip);
    m.position.set(at[0], at[1], at[2]);
    return m;
  });
  return [ring, body, sign, ...arm];
}
