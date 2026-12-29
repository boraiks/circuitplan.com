// 3D models of the two-legged parts, used on the breadboard and on the parts page. Legs go
// into the board at y = 0; one unit is one hole pitch (2.54 mm).

import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { resistorBands } from '../../../core/src/bands.ts';
import type { BandColor } from '../../../core/src/bands.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { capacitance, parseValue } from '../../../core/src/values.ts';
import { BEAD, DISC, dippedBody } from './ceramic.ts';
import type { ModelKit } from './kit.ts';
import type { LegMaterial } from './legs.ts';
import { wire } from './metal.ts';

export interface ModelLeg {
  pin: string;
  x: number;
  z: number;
  // How far a standing part's leg goes below the board: longer ones show which leg is which.
  drop?: number;
}

export interface PartModel {
  kind: PartKind;
  value?: string;
  legs: ModelLeg[];
}

const BAND_HEX: Record<BandColor, number> = {
  black: 0x1b1b1b, brown: 0x7a4a1e, red: 0xd22f27, orange: 0xf28c28, yellow: 0xf5d327,
  green: 0x3c9a3c, blue: 0x2f63c9, violet: 0x8a4fc9, grey: 0x8c8c8c, white: 0xf2f2f2,
  gold: 0xc9a43a, silver: 0xc0c0c0,
};
const COIL_HEX = 0x4fa89c;
export const LED_HEX: Record<string, number> = { red: 0xe0302a, green: 0x2fa84a, yellow: 0xf0c419, blue: 0x2f63c9, white: 0xf0f0ea };

// How a capacitance is printed on a part: "10µF" on an electrolytic,
// the three-digit picofarad code ("103" = 10 x 10^3 pF) on a ceramic disc. A value without its
// unit is printed as written.
export function capacitanceText(value: string | undefined): string {
  const f = capacitance(value);
  if (f === undefined) return value ?? '';
  const trim = (n: number) => String(Number(n.toPrecision(3)));
  if (f >= 1e-6) return `${trim(f * 1e6)}µF`;
  if (f >= 1e-9) return `${trim(f * 1e9)}nF`;
  return `${trim(f * 1e12)}pF`;
}

function ceramicCode(value: string | undefined): string {
  const f = capacitance(value);
  if (f === undefined) return value ?? '';
  const pf = f * 1e12;
  if (pf < 100) return String(Math.round(pf));
  const exp = Math.floor(Math.log10(pf)) - 1;
  return `${Math.round(pf / 10 ** exp)}${exp}`;
}

// Lathe profiles (x = radius, y = position along the part) for axial bodies, in pitches.
// A 1/4 W resistor: rounded end caps a little fatter than the middle.
function resistorProfile(len: number): THREE.Vector2[] {
  const cap: [number, number][] = [[0, 0], [0.22, 0.01], [0.36, 0.05], [0.44, 0.14], [0.47, 0.28], [0.46, 0.45], [0.41, 0.6], [0.385, 0.72]];
  return bothEnds(cap, len);
}

// A small inductor: short and fat, the same all along (7.11 x 2.79 mm, Bourns 78F series).
function coilProfile(len: number): THREE.Vector2[] {
  return bothEnds([[0, 0], [0.26, 0.01], [0.42, 0.06], [0.51, 0.16], [0.545, 0.3], [0.55, 0.5]], len);
}

// A small signal diode: a plain rounded cylinder.
function diodeProfile(len: number): THREE.Vector2[] {
  return bothEnds([[0, 0], [0.16, 0.005], [0.25, 0.035], [0.31, 0.095], [0.33, 0.18], [0.33, 0.26]], len);
}

// A smooth line through the points of one end (radius, distance from that end), and the same
// at the other end.
function bothEnds(end: [number, number][], len: number): THREE.Vector2[] {
  const line = new THREE.SplineCurve(end.map(([r, d]) => new THREE.Vector2(r, d - len / 2))).getPoints(40).map((p) => p.setX(Math.max(0, p.x)));
  return [...line, ...[...line].reverse().map((p) => new THREE.Vector2(p.x, -p.y))];
}

// A colour band: the body's own surface between y0 and y1, lifted a hair so it shows.
function bandProfile(profile: THREE.Vector2[], y0: number, y1: number): THREE.Vector2[] {
  const radiusAt = (y: number) => {
    for (let i = 1; i < profile.length; i++) {
      const p = profile[i - 1];
      const q = profile[i];
      if (y >= p.y && y <= q.y) return q.y === p.y ? Math.max(p.x, q.x) : p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y);
    }
    return 0;
  };
  return Array.from({ length: 7 }, (_, i) => {
    const y = y0 + ((y1 - y0) * i) / 6;
    return new THREE.Vector2(radiusAt(y) + 0.012, y);
  });
}

const lead = (kit: ModelKit, from: THREE.Vector3, to: THREE.Vector3, material: THREE.Material): THREE.Mesh => wire(kit, [from, to], material);

// A lead bent at a right angle with a rounded corner, as a resistor leg is bent by hand:
// from inside the hole straight up to height y, then across to `end`.
const bentLead = (kit: ModelKit, hole: THREE.Vector3, end: THREE.Vector3, y: number, material: THREE.Material): THREE.Mesh =>
  wire(kit, [hole.clone().setY(-0.25), hole.clone().setY(y), end.clone().setY(y)], material);

// The rim around the bottom of an LED, cut flat towards +x. `inner` is the lens inside it.
function ledRim(inner: number, outer: number, flat: number, height: number): THREE.BufferGeometry {
  const n = 128;
  const at = Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const far = Math.cos(a) > flat / outer ? flat / Math.cos(a) : outer;
    return { x: Math.cos(a), z: Math.sin(a), far };
  });
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    const [p, q] = [at[i], at[i + 1]];
    const point = (s: typeof p, r: number, y: number) => v.push(s.x * r, y, s.z * r);
    const quad = (...c: [typeof p, number, number][]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) point(...c[k]);
    };
    quad([p, p.far, 0], [p, p.far, height], [q, q.far, height], [q, q.far, 0]);
    quad([p, inner, height], [q, inner, height], [q, q.far, height], [p, p.far, height]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return toCreasedNormals(geo, 0.5);
}

// The disc of a photoresistor, lying with its face up: a line of the sensitive material winds between two metal
// halves (5.10 x 4.30 mm, 2.00 mm thick, legs 3.40 mm apart, PDV-P8103).
export const LDR = { thick: 2 / 2.54, legs: 1.34 };
export function photoresistorDisc(kit: ModelKit, materials: THREE.MeshStandardMaterial[]): THREE.Group {
  const [rx, rz] = [5.1 / 2.54 / 2, 4.3 / 2.54 / 2];
  // Cut straight on the two long sides.
  const outline = new THREE.Shape();
  const cut = Math.acos(rz / rx);
  outline.moveTo(Math.sin(cut) * rx, rz);
  outline.absarc(0, 0, rx, Math.PI / 2 - cut, -Math.PI / 2 + cut, true);
  outline.lineTo(-Math.sin(cut) * rx, -rz);
  outline.absarc(0, 0, rx, -Math.PI / 2 - cut, -Math.PI * 1.5 + cut, true);
  const shell = kit.mat(0xd9c9a3, { roughness: 0.7 });
  const face = kit.mat(0xffffff, {
    map: kit.canvasTexture(400, 400, (ctx) => {
      ctx.fillStyle = '#c9c4b4';
      ctx.fillRect(0, 0, 400, 400);
      // Where the legs come up.
      ctx.fillStyle = '#8f9398';
      for (const x of [66, 334]) {
        ctx.beginPath();
        ctx.arc(x, 200, 17, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#c2452f';
      ctx.lineWidth = 17;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(122, 92);
      [128, 164, 200, 236, 272].forEach((y, i) => {
        const [from, to] = i % 2 ? [268, 132] : [132, 268];
        ctx.lineTo(from, y);
        ctx.lineTo(to, y);
      });
      ctx.lineTo(278, 308);
      ctx.stroke();
    }),
    roughness: 0.5,
  });
  materials.push(shell, face);
  const top = new THREE.ShapeGeometry(outline, 48);
  const uv = top.getAttribute('uv');
  const at3 = top.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + at3.getX(i) / (2 * rx), 0.5 + at3.getY(i) / (2 * rx));
  const body = new THREE.Mesh(kit.track(toCreasedNormals(new THREE.ExtrudeGeometry(outline, { depth: LDR.thick, bevelEnabled: false, curveSegments: 48 }), 0.5)), shell);
  const cover = new THREE.Mesh(kit.track(top), face);
  cover.position.y = LDR.thick + 0.004;
  for (const mesh of [body, cover]) mesh.rotation.x = -Math.PI / 2;
  return new THREE.Group().add(body, cover);
}

export function buildPart(kit: ModelKit, part: PartModel, materials: THREE.MeshStandardMaterial[], legMaterial: LegMaterial): THREE.Group {
  const g = new THREE.Group();
  // Legs are numbered from 1, in the order they are given.
  const [first, second] = [legMaterial(1), legMaterial(2)];
  const metalOf = (pin: string) => (part.legs[0].pin === pin ? first : second);
  const at = (l: ModelLeg) => new THREE.Vector3(l.x, 0, l.z);
  const foot = (l: ModelLeg) => -(l.drop ?? 0.25);
  const leg = (pin: string) => part.legs.find((l) => l.pin === pin)!;
  const [a, b] = part.legs.map(at);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const axis = b.clone().sub(a).normalize();

  if (part.kind === 'resistor' || part.kind === 'inductor' || part.kind === 'diode' || part.kind === 'zener' || part.kind === 'diac') {
    // Raised a little off the board, as a bent resistor really sits, so its legs show.
    const y = 0.95;
    const len = Math.min(part.kind === 'resistor' ? 2.4 : part.kind === 'inductor' ? 2.8 : 1.6, a.distanceTo(b) - 0.5);
    // Each lead is one bent wire: up out of the hole, a rounded corner, into the end cap.
    g.add(bentLead(kit, a, mid.clone().sub(axis.clone().multiplyScalar(len / 2 - 0.12)), y, first));
    g.add(bentLead(kit, b, mid.clone().add(axis.clone().multiplyScalar(len / 2 - 0.12)), y, second));
    // A diac's coat is blue (ST's DB3), with no band, as either way round is the same.
    const bodyMat = kit.mat(part.kind === 'diode' ? 0x2b2d30 : part.kind === 'zener' ? 0xc9622c : part.kind === 'diac' ? 0x3d6fb8 : part.kind === 'inductor' ? COIL_HEX : 0xe7d3a8, { roughness: 0.65 });
    materials.push(bodyMat);
    // The familiar dog-bone shape: fat rounded end caps, a slimmer middle.
    const profile = part.kind === 'resistor' ? resistorProfile(len) : part.kind === 'inductor' ? coilProfile(len) : diodeProfile(len);
    const orient = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    const body = new THREE.Mesh(kit.track(new THREE.LatheGeometry(profile, 64)), bodyMat);
    body.position.copy(mid).setY(y);
    body.quaternion.copy(orient);
    g.add(body);

    const bands: { color: number; at: number }[] = [];
    if (part.kind === 'resistor' || part.kind === 'inductor') {
      // An inductor has the same bands, in microhenries.
      const value = parseValue(part.value ?? '') ?? NaN;
      const colours = resistorBands(part.kind === 'inductor' ? value * 1e6 : value) ?? [];
      if (part.kind === 'inductor' && colours.length) colours[3] = 'silver';
      const offsets = [-0.3, -0.15, 0, 0.3];
      colours.forEach((c, i) => bands.push({ color: BAND_HEX[c], at: offsets[i] * len }));
    } else if (part.kind !== 'diac') {
      bands.push({ color: 0xd9dde3, at: (leg('K') === part.legs[1] ? 1 : -1) * 0.3 * len });
    }
    for (const band of bands) {
      const m = kit.mat(band.color, { roughness: 0.6 });
      materials.push(m);
      // Each band follows the body's surface, so it sits flush on the caps too.
      const mesh = new THREE.Mesh(kit.track(new THREE.LatheGeometry(bandProfile(profile, band.at - 0.075, band.at + 0.075), 64)), m);
      mesh.position.copy(mid).setY(y);
      mesh.quaternion.copy(orient);
      g.add(mesh);
    }
    return g;
  }

  // Standing parts, with enough leg showing to see which hole each leg goes into.
  // Every lead runs on into the body, so nothing floats.
  const legTop = part.kind === 'capacitor' || part.kind === 'thermistor' ? 1.8 : 1.5;

  if (part.kind === 'led' || part.kind === 'photodiode' || part.kind === 'phototransistor') {
    // Clear enough to see inside, as on a real LED: the cathode lead ends in the big
    // flag-shaped plate, the anode in a thin post, joined by a hair-thin bond wire;
    // the rim is cut flat on the cathode side. A photodiode is built the same way, in a lens
    // with no colour; a phototransistor too, with its collector where the cathode is
    // (Vishay BPV10 and BPW96).
    const sensor = part.kind !== 'led';
    const [plate, post] = part.kind === 'phototransistor' ? ['C', 'E'] : ['K', 'A'];
    const colour = LED_HEX[part.value ?? ''] ?? LED_HEX.red;
    const rest = new THREE.Color(colour).multiplyScalar(0.15).getHex();
    const ledMat = sensor ? kit.mat(0xe4ecef, { roughness: 0.15, transparent: true, opacity: 0.55 }) : kit.mat(colour, { roughness: 0.2, transparent: true, opacity: 0.8, emissive: rest });
    if (!sensor) {
      ledMat.userData.ledLens = true;
      ledMat.userData.ledRest = rest;
      ledMat.userData.ledGlow = colour;
    }
    const metal = kit.mat(0xa3a9af, { metalness: 0.6, roughness: 0.35 });
    materials.push(ledMat, metal);
    const k = at(leg(plate));
    const an = at(leg(post));
    const toK = k.clone().sub(mid).normalize();
    const turn = Math.atan2(toK.x, toK.z);

    g.add(lead(kit, k.clone().setY(foot(leg(plate))), k.clone().setY(legTop + 0.5), metalOf(plate)));
    g.add(lead(kit, an.clone().setY(foot(leg(post))), an.clone().setY(legTop + 1.05), metalOf(post)));
    const anvil = new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.46, 0.6, 0.07)), metal);
    anvil.position.copy(k).sub(toK.clone().multiplyScalar(0.14)).setY(legTop + 0.78);
    anvil.rotation.y = turn - Math.PI / 2;
    const bondWire = new THREE.CatmullRomCurve3([
      an.clone().setY(legTop + 1.05),
      an.clone().lerp(k, 0.4).setY(legTop + 1.35),
      k.clone().sub(toK.clone().multiplyScalar(0.3)).setY(legTop + 1.08),
    ]);
    const bond = new THREE.Mesh(kit.track(new THREE.TubeGeometry(bondWire, 16, 0.018, 5, false)), metal);

    // The flat of the rim faces the cathode leg and lines up with the lens.
    const r = 0.92;
    const rim = new THREE.Mesh(kit.track(ledRim(r, 1.05, r + 0.005, 0.2)), ledMat);
    rim.rotation.y = turn - Math.PI / 2;
    rim.position.copy(mid).setY(legTop);
    // The lens is one piece, from the bottom to the top of the dome.
    const dome = Array.from({ length: 25 }, (_, i) => new THREE.Vector2(Math.cos((i / 24) * (Math.PI / 2)) * r, 1.7 + Math.sin((i / 24) * (Math.PI / 2)) * r));
    const body = new THREE.Mesh(kit.track(new THREE.LatheGeometry([new THREE.Vector2(r, 0), ...dome], 64)), ledMat);
    body.position.copy(mid).setY(legTop);
    g.add(anvil, bond, rim, body);
    if (sensor) {
      // The dark chip on the plate, which is what sees the light.
      const chipMat = kit.mat(0x2b2d30, { roughness: 0.5 });
      materials.push(chipMat);
      const chip = new THREE.Mesh(kit.track(new THREE.BoxGeometry(0.3, 0.3, 0.06)), chipMat);
      chip.position.copy(anvil.position).setY(legTop + 1.12);
      chip.rotation.y = anvil.rotation.y;
      g.add(chip);
    }
  } else if (part.kind === 'microphone') {
    // An aluminium can 9.7 mm across and 4.5 mm high, face up on its two pins, with the felt
    // over the sound hole on top (Same Sky CMA-4544PF-W).
    const r = 9.7 / 2.54 / 2;
    const h = 4.5 / 2.54;
    g.add(lead(kit, a.clone().setY(foot(part.legs[0])), a.clone().setY(legTop + 0.1), first));
    g.add(lead(kit, b.clone().setY(foot(part.legs[1])), b.clone().setY(legTop + 0.1), second));
    const canMat = kit.mat(0xc3c7cc, { metalness: 0.55, roughness: 0.35 });
    const feltMat = kit.mat(0x1f2023, { roughness: 0.95 });
    materials.push(canMat, feltMat);
    const can = new THREE.Mesh(kit.track(new THREE.CylinderGeometry(r, r, h, 64)), canMat);
    can.position.copy(mid).setY(legTop + h / 2);
    const felt = new THREE.Mesh(kit.track(new THREE.CircleGeometry(r * 0.78, 64)), feltMat);
    felt.rotation.x = -Math.PI / 2;
    felt.position.copy(mid).setY(legTop + h + 0.004);
    g.add(can, felt);
  } else if (part.kind === 'capacitor-polarized') {
    // The sleeve as printed on a real electrolytic: a light stripe of minus signs over the
    // minus leg, the capacitance on the other side; a scored vent on top.
    g.add(lead(kit, a.clone().setY(foot(part.legs[0])), a.clone().setY(legTop + 0.3), first));
    g.add(lead(kit, b.clone().setY(foot(part.legs[1])), b.clone().setY(legTop + 0.3), second));
    const value = capacitanceText(part.value);
    const sleeve = kit.canvasTexture(512, 384, (ctx) => {
      ctx.fillStyle = '#23417a';
      ctx.fillRect(0, 0, 512, 384);
      ctx.fillStyle = '#d9dde3';
      ctx.fillRect(256 - 48, 0, 96, 384);
      ctx.fillStyle = '#23417a';
      // Down to the groove.
      for (let y = 34; y < 310; y += 52) ctx.fillRect(256 - 20, y, 40, 11);
      ctx.fillStyle = '#e8ecf2';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 58px system-ui, sans-serif';
      for (const x of [0, 512]) {
        ctx.save();
        ctx.translate(x, 192);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(value, 0, 0);
        ctx.restore();
      }
    });
    const vent = kit.canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#b4bac1';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#7d848c';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(64, 64);
      ctx.lineTo(64, 14);
      ctx.moveTo(64, 64);
      ctx.lineTo(21, 89);
      ctx.moveTo(64, 64);
      ctx.lineTo(107, 89);
      ctx.stroke();
    });
    const canMat = kit.mat(0xffffff, { map: sleeve, roughness: 0.45 });
    const topMat = kit.mat(0xffffff, { map: vent, metalness: 0.1, roughness: 0.7 });
    const baseMat = kit.mat(0x3a3d40, { roughness: 0.9 });
    materials.push(canMat, topMat, baseMat);
    const h = 4;
    // The sleeve in one piece: rounded at the bottom, a groove above it, and over the top edge,
    // where the aluminium shows through the middle.
    const r = 0.95;
    const lip = 0.08;
    const round = (cx: number, cy: number, rad: number, from: number, to: number, n: number) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const t = from + ((to - from) * i) / n;
        return new THREE.Vector2(cx + Math.cos(t) * rad, cy + Math.sin(t) * rad);
      });
    const groove = Array.from({ length: 17 }, (_, i) => new THREE.Vector2(r - 0.045 * (0.5 - 0.5 * Math.cos((i / 16) * Math.PI * 2)), 0.3 + (i / 16) * 0.3));
    const outline = [...round(r - 0.06, 0.06, 0.06, -Math.PI / 2, 0, 8), ...groove, ...round(r - lip, h - lip, lip, 0, Math.PI, 16)];
    const canGeo = kit.track(new THREE.LatheGeometry(outline, 64));
    // The print goes by height, and stays off the edge.
    const at3 = canGeo.getAttribute('position');
    const uv = canGeo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, Math.min(0.995, at3.getY(i) / h));
    const can = new THREE.Mesh(canGeo, canMat);
    can.position.copy(mid).setY(legTop);
    // The stripe is drawn at the back of the texture (local -z); turn it toward the minus leg.
    const minus = leg('-');
    can.rotation.y = Math.atan2(-(minus.x - mid.x), -(minus.z - mid.z));
    const top = new THREE.Mesh(kit.track(new THREE.CircleGeometry(r - lip, 64)), topMat);
    top.rotation.x = -Math.PI / 2;
    top.position.copy(mid).setY(legTop + h - 0.05);
    const base = new THREE.Mesh(kit.track(new THREE.CircleGeometry(r - 0.05, 64)), baseMat);
    base.rotation.x = Math.PI / 2;
    base.position.copy(mid).setY(legTop + 0.002);
    g.add(can, top, base);
  } else if (part.kind === 'lamp') {
    // A clear T-1 3/4 bulb, 5.6 mm across, on two wire legs that bend in to meet it; inside, the
    // filament hangs between two posts.
    const r = 5.6 / 2.54 / 2;
    const glass = kit.mat(0xf6efd6, { roughness: 0.1, transparent: true, opacity: 0.6 });
    const filament = kit.mat(0x6b4a2e, { roughness: 0.5 });
    materials.push(glass, filament);
    const posts = ([[a, -1, first], [b, 1, second]] as [THREE.Vector3, number, THREE.Material][]).map(([hole, side, material]) => {
      const top = mid.clone().add(axis.clone().multiplyScalar(side * 0.45));
      g.add(wire(kit, [hole.clone().setY(foot(part.legs[side < 0 ? 0 : 1])), hole.clone().setY(0.6), top.clone().setY(1.1), top.clone().setY(legTop + 1.5)], material));
      return top.setY(legTop + 1.5);
    });
    const coil = new THREE.CatmullRomCurve3([posts[0], mid.clone().setY(legTop + 1.75), posts[1]]);
    g.add(new THREE.Mesh(kit.track(new THREE.TubeGeometry(coil, 16, 0.05, 6, false)), filament));
    const dome = Array.from({ length: 25 }, (_, i) => new THREE.Vector2(Math.cos((i / 24) * (Math.PI / 2)) * r, 1.6 + Math.sin((i / 24) * (Math.PI / 2)) * r));
    const bulb = new THREE.Mesh(kit.track(new THREE.LatheGeometry([new THREE.Vector2(0.5, 0), new THREE.Vector2(r, 0.3), ...dome], 64)), glass);
    bulb.position.copy(mid).setY(legTop);
    g.add(bulb);
  } else if (part.kind === 'photoresistor') {
    // Its disc lies on its two legs.
    for (const [hole, side, material] of [[a, -1, first], [b, 1, second]] as [THREE.Vector3, number, THREE.Material][]) {
      const top = mid.clone().add(axis.clone().multiplyScalar((side * LDR.legs) / 2));
      g.add(wire(kit, [hole.clone().setY(foot(part.legs[side < 0 ? 0 : 1])), hole.clone().setY(0.6), top.clone().setY(1.1), top.clone().setY(legTop + 0.1)], material));
    }
    const disc = photoresistorDisc(kit, materials);
    disc.rotation.y = Math.atan2(-axis.z, axis.x);
    disc.position.copy(mid).setY(legTop);
    g.add(disc);
  } else {
    // Ceramic disc, or a thermistor's bead: the leads kink in to meet it, and the dipped coating
    // runs a little way down each of them.
    const heat = part.kind === 'thermistor';
    const shape = heat ? BEAD : DISC;
    const discMat = kit.mat(heat ? 0x8b9094 : 0xe8a33c, { roughness: 0.6 });
    materials.push(discMat);
    const centreY = legTop + shape.radius - 0.05;
    const normal = new THREE.Vector3(-axis.z, 0, axis.x);
    const disc = new THREE.Mesh(kit.track(dippedBody(shape)), discMat);
    disc.position.copy(mid).setY(centreY);
    disc.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, new THREE.Vector3(0, 1, 0), normal));
    g.add(disc);
    for (const [hole, side] of [[a, -1], [b, 1]] as [THREE.Vector3, number][]) {
      const top = mid.clone().add(axis.clone().multiplyScalar(side * shape.inset));
      g.add(wire(kit, [hole.clone().setY(-0.25), hole.clone().setY(0.7), top.clone().setY(1.3), top.clone().setY(centreY - 0.5)], side < 0 ? first : second));
    }
    if (heat) {
      // Its value as a dot of colour on top.
      const blue = kit.mat(0x2f63c9, { roughness: 0.5 });
      materials.push(blue);
      const dot = new THREE.Mesh(kit.track(new THREE.SphereGeometry(0.2, 24, 12)), blue);
      dot.scale.set(1, 0.4, 1);
      dot.position.copy(disc.position).setY(centreY + shape.radius - 0.03);
      g.add(dot);
      return g;
    }
    // The picofarad code printed on both faces ("103" for 10 nF).
    const code = ceramicCode(part.value);
    for (const side of [1, -1]) {
      const label = kit.printedLabel(code, 1.1, 0.6, '#5a3a0c', materials);
      const n = normal.clone().multiplyScalar(side);
      label.position.copy(disc.position).add(n.clone().multiplyScalar(shape.half + 0.006));
      label.lookAt(label.position.clone().add(n));
      g.add(label);
    }
  }
  return g;
}
