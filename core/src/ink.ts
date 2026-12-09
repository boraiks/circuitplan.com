// The ink of a schematic photo: which pixels are pen or pencil strokes. The paper's own brightness
// is found with a wide grey closing (the strokes taken out of the picture) and divided out, so a
// shadow or uneven light is no ink, and faint ink is kept where it continues ink dark enough to be
// sure of. Ruled and squared paper is taken out twice: thin light straight lines, then long lines
// in a colour the ink isn't. Plain loops over typed arrays, so it runs in a browser on a phone
// photo as well as in Node.

export interface Picture {
  width: number;
  height: number;
  // Red, green and blue of each pixel, row by row; with `channels` 4, as canvas ImageData has it.
  data: Uint8Array | Uint8ClampedArray;
  channels: 3 | 4;
}

export interface Ink {
  width: number;
  height: number;
  // 1 where there is ink.
  mask: Uint8Array;
  // Brightness against the paper around it: about 1 on paper, lower on ink.
  norm: Float32Array;
}

export interface InkOptions {
  // Darker than this against the paper is ink for sure.
  dark?: number;
  // Up to this much lighter is kept where it continues sure ink.
  faint?: number;
  // How long a straight run of ruling is, at the least.
  ruling?: number;
}

export function findInk(picture: Picture, options: InkOptions = {}): Ink {
  const { width: w, height: h } = picture;
  const dark = options.dark ?? 0.78;
  const faint = Math.min(0.9, dark + (options.faint ?? 0.08));
  const gray = grayOf(picture);
  const k = Math.max(15, Math.floor(Math.max(w, h) / 60));
  // Paper: the strokes closed over (the greatest brightness nearby, then the least), then smoothed.
  const paper = boxMean(slide(slide(gray, w, h, k, false), w, h, k, true), w, h, k);
  const norm = new Float32Array(w * h);
  for (let i = 0; i < norm.length; i++) norm[i] = gray[i] / Math.max(paper[i], 1);
  const weak = new Uint8Array(w * h);
  for (let i = 0; i < norm.length; i++) weak[i] = norm[i] < faint ? 1 : 0;
  const { labels, count } = label(weak, w, h, true);
  const sure = new Uint8Array(count + 1);
  for (let i = 0; i < norm.length; i++) if (norm[i] < dark) sure[labels[i]] = 1;
  let mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = labels[i] && sure[labels[i]] ? 1 : 0;
  const table = tableOf(mask, paper, w, h, k);
  mask = dropSurround(mask, w, h);
  for (let i = 0; i < mask.length; i++) if (table[i]) mask[i] = 0;
  const L = options.ruling ?? 40;
  mask = dropRuling(mask, norm, w, h, L);
  mask = dropTintedRuling(mask, norm, picture, L);
  return { width: w, height: h, mask, norm };
}

// The table around the paper, with a rim: a wide region where the paper itself is less than half as
// bright as the page (the brightest tenth of the photo, as the table may fill most of it) and most
// of it looks like ink, as a grainy table or wood does. A shadow across the paper is as dark but
// smooth: only its strokes look like ink, and it stays.
function tableOf(mask: Uint8Array, paper: Float32Array, w: number, h: number, k: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const page = quantile(paper, new Uint8Array(w * h).fill(1), 0, 256, 0.9);
  if (page === undefined) return out;
  const dim = new Uint8Array(w * h);
  for (let i = 0; i < dim.length; i++) dim[i] = paper[i] < page / 2 ? 1 : 0;
  const { labels, count } = label(dim, w, h, false);
  if (!count) return out;
  const area = new Uint32Array(count + 1);
  const ink = new Uint32Array(count + 1);
  for (let i = 0; i < labels.length; i++) if (labels[i]) area[labels[i]]++, (ink[labels[i]] += mask[i]);
  const gone = new Float32Array(w * h);
  let any = false;
  for (let i = 0; i < labels.length; i++) {
    const c = labels[i];
    if (c && area[c] > 0.005 * w * h && ink[c] > area[c] / 2) (gone[i] = 1), (any = true);
  }
  if (!any) return out;
  const rim = slide(gone, w, h, 2 * Math.ceil(k / 4) + 1, false);
  for (let i = 0; i < out.length; i++) out[i] = rim[i] > 0.5 ? 1 : 0;
  return out;
}

// A big dark area reaching the edge of the picture is the table around the paper, or the paper's
// shadow, not ink. It is told from strokes by how much of it there is: mostly dark across a square
// wider than a fat stroke, even where a grainy table leaves light specks. Only such an area goes,
// with a rim around it, and not every piece it touches: ruling that runs to the edge of the photo
// joins the whole drawing into one piece that touches it.
function dropSurround(mask: Uint8Array, w: number, h: number): Uint8Array {
  const s = Math.max(21, Math.floor(Math.max(w, h) / 50));
  const values = new Float32Array(w * h);
  for (let i = 0; i < values.length; i++) values[i] = mask[i];
  const dense = boxMean(values, w, h, s);
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = dense[i] > 0.6 ? 1 : 0;
  const { labels, count } = label(solid, w, h, true);
  if (!count) return mask;
  const area = new Uint32Array(count + 1);
  for (let i = 0; i < labels.length; i++) area[labels[i]]++;
  const edge = new Uint8Array(count + 1);
  for (let x = 0; x < w; x++) edge[labels[x]] = edge[labels[(h - 1) * w + x]] = 1;
  for (let y = 0; y < h; y++) edge[labels[y * w]] = edge[labels[y * w + w - 1]] = 1;
  const gone = new Float32Array(w * h);
  let any = false;
  for (let i = 0; i < labels.length; i++) if (labels[i] && edge[labels[i]] && area[labels[i]] > 0.01 * w * h) (gone[i] = 1), (any = true);
  if (!any) return mask;
  const rim = slide(gone, w, h, 2 * Math.ceil(s / 4) + 1, false);
  const out = mask.slice();
  for (let i = 0; i < out.length; i++) if (rim[i] > 0.5) out[i] = 0;
  return out;
}

function grayOf({ width, height, data, channels }: Picture): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0, j = 0; i < out.length; i++, j += channels) out[i] = (data[j] + data[j + 1] + data[j + 2]) / 3;
  return out;
}

// The greatest (or, with `least`, the smallest) value in a k by k window: along the rows, then down;
// past the edge the edge pixel goes on. A queue of candidates keeps it linear in the picture size.
function slide(src: Float32Array, w: number, h: number, k: number, least: boolean): Float32Array {
  const out = new Float32Array(w * h);
  const before = Math.floor(k / 2);
  const after = k - before - 1;
  const better = least ? (a: number, b: number) => a <= b : (a: number, b: number) => a >= b;
  for (const across of [true, false]) {
    const from = across ? src : out.slice();
    const lines = across ? h : w;
    const n = across ? w : h;
    const step = across ? 1 : w;
    const queue = new Int32Array(n + k);
    const values = new Float32Array(n + k);
    for (let line = 0; line < lines; line++) {
      const start = across ? line * w : line;
      let head = 0;
      let tail = 0;
      for (let j = -before; j < n + after; j++) {
        const v = from[start + Math.min(n - 1, Math.max(0, j)) * step];
        while (tail > head && better(v, values[tail - 1])) tail--;
        queue[tail] = j;
        values[tail++] = v;
        const i = j - after;
        if (i < 0) continue;
        while (queue[head] < i - before) head++;
        out[start + i * step] = values[head];
      }
    }
  }
  return out;
}

// The mean over a k by k window, the edge pixels going on past the edge.
function boxMean(src: Float32Array, w: number, h: number, k: number): Float32Array {
  const before = Math.floor(k / 2);
  const run = (from: Float32Array, across: boolean) => {
    const out = new Float32Array(w * h);
    const lines = across ? h : w;
    const n = across ? w : h;
    const step = across ? 1 : w;
    const sums = new Float64Array(n + 1);
    for (let line = 0; line < lines; line++) {
      const start = across ? line * w : line;
      for (let j = 0; j < n; j++) sums[j + 1] = sums[j] + from[start + j * step];
      for (let i = 0; i < n; i++) {
        const lo = i - before;
        const hi = lo + k - 1;
        let s = sums[Math.min(n, Math.max(0, hi + 1))] - sums[Math.min(n, Math.max(0, lo))];
        if (lo < 0) s += -lo * from[start];
        if (hi > n - 1) s += (hi - n + 1) * from[start + (n - 1) * step];
        out[start + i * step] = s / k;
      }
    }
    return out;
  };
  return run(run(src, true), false);
}

// Connected pieces of a mask, numbered from 1; `eight` counts corner neighbours too.
export function label(mask: Uint8Array, w: number, h: number, eight: boolean): { labels: Int32Array; count: number } {
  const labels = new Int32Array(w * h);
  const parent: number[] = [0];
  const find = (a: number) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const near: number[] = [];
      if (x > 0 && labels[i - 1]) near.push(labels[i - 1]);
      if (y > 0) {
        if (labels[i - w]) near.push(labels[i - w]);
        if (eight && x > 0 && labels[i - w - 1]) near.push(labels[i - w - 1]);
        if (eight && x < w - 1 && labels[i - w + 1]) near.push(labels[i - w + 1]);
      }
      if (!near.length) {
        parent.push(parent.length);
        labels[i] = parent.length - 1;
        continue;
      }
      labels[i] = near[0];
      for (const n of near) join(near[0], n);
    }
  }
  const number = new Int32Array(parent.length);
  let count = 0;
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i]) continue;
    const root = find(labels[i]);
    if (!number[root]) number[root] = ++count;
    labels[i] = number[root];
  }
  return { labels, count };
}

// Grows (or, with `shrink`, wears away) a mask by one pixel: by its four side neighbours, or with
// `square` by all eight. Past the edge is no ink.
export function grow(mask: Uint8Array, w: number, h: number, square = false, shrink = false): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let any = mask[i] === 1;
      let all = any;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (!square && dx && dy)) continue;
          const xx = x + dx;
          const yy = y + dy;
          const on = xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx] === 1;
          any ||= on;
          all &&= on;
        }
      }
      out[i] = (shrink ? all : any) ? 1 : 0;
    }
  }
  return out;
}

// Pixels of the mask that lie in a straight run across or down at least `length` long; with `gap`,
// a run goes on over that many pixels off the mask (ruling that the photo shows broken).
function straightRuns(mask: Uint8Array, w: number, h: number, length: number, gap = 0): Uint8Array {
  const out = new Uint8Array(w * h);
  for (const across of [true, false]) {
    const lines = across ? h : w;
    const n = across ? w : h;
    const step = across ? 1 : w;
    for (let line = 0; line < lines; line++) {
      const start = across ? line * w : line;
      let from = -1;
      let last = -1;
      for (let j = 0; j <= n; j++) {
        if (j < n && mask[start + j * step]) {
          if (from < 0) from = j;
          last = j;
          continue;
        }
        if (from < 0 || (j < n && j - last <= gap)) continue;
        if (last - from + 1 >= length) for (let t = from; t <= last; t++) if (mask[start + t * step]) out[start + t * step] = 1;
        from = -1;
      }
    }
  }
  return out;
}

// The thick strokes: ink that a 3 by 3 square fits into.
function thickOf(mask: Uint8Array, w: number, h: number): Uint8Array {
  return grow(grow(mask, w, h, true, true), w, h, true);
}

// The middle value of `values` where `where` is set, to about a thousandth.
function median(values: Float32Array, where: Uint8Array, lo: number, hi: number): number | undefined {
  return quantile(values, where, lo, hi, 0.5);
}

// The value of `values` that a share `q` of them (where `where` is set) lie below, to about a thousandth.
function quantile(values: Float32Array, where: Uint8Array, lo: number, hi: number, q: number): number | undefined {
  const bins = 4096;
  const counts = new Uint32Array(bins);
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    if (!where[i]) continue;
    counts[Math.min(bins - 1, Math.max(0, Math.floor(((values[i] - lo) / (hi - lo)) * bins)))]++;
    total++;
  }
  if (!total) return undefined;
  for (let b = 0, seen = 0; b < bins; b++) {
    seen += counts[b];
    if (seen >= q * total) return lo + ((b + 0.5) / bins) * (hi - lo);
  }
  return hi;
}

// Ruled paper: thin ink (at most 2 pixels) that runs straight for `length` pixels across or down
// and is clearly lighter than the thick strokes. A pencil wire is thin and straight too, but as
// dark as the rest. With `gap`, ruling the photo shows broken; a light pencil wire is broken too,
// so then only ruling much lighter than the strokes goes.
function dropRuling(mask: Uint8Array, norm: Float32Array, w: number, h: number, length: number, lighter = 0.1, gap = 0): Uint8Array {
  const thick = thickOf(mask, w, h);
  const near = grow(thick, w, h);
  const thin = new Uint8Array(w * h);
  for (let i = 0; i < thin.length; i++) thin[i] = mask[i] && !near[i] ? 1 : 0;
  const runs = straightRuns(thin, w, h, length, gap);
  const lines = grow(runs, w, h);
  for (let i = 0; i < lines.length; i++) lines[i] &= thin[i];
  const ref = median(norm, thick, 0, 2);
  const out = mask.slice();
  if (ref === undefined) {
    for (let i = 0; i < out.length; i++) if (lines[i]) out[i] = 0;
    return out;
  }
  const { labels, count } = label(lines, w, h, true);
  const sum = new Float64Array(count + 1);
  const n = new Uint32Array(count + 1);
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i]) continue;
    sum[labels[i]] += norm[i];
    n[labels[i]]++;
  }
  for (let i = 0; i < labels.length; i++) if (labels[i] && sum[labels[i]] / n[labels[i]] > ref + lighter) out[i] = 0;
  return out;
}

// Ruled paper, second pass: ruling printed in another colour than the ink and lighter than it, in
// long straight runs (over small breaks), also where it is 3 pixels wide. Pixel by pixel, so ruling
// that touches a wire is cut away from it instead of taking the wire along. With a pen of a strong
// colour (red, blue), light pixels nearer grey than that colour go however short they are: squared
// paper often shows its lines broken.
function dropTintedRuling(mask: Uint8Array, norm: Float32Array, picture: Picture, length: number, tint = 6, lighter = 0.1): Uint8Array {
  const { width: w, height: h, data, channels } = picture;
  const thick = thickOf(mask, w, h);
  const blue = new Float32Array(w * h);
  const red = new Float32Array(w * h);
  for (let i = 0, j = 0; i < blue.length; i++, j += channels) {
    blue[i] = data[j + 2] - (data[j] + data[j + 1]) / 2;
    red[i] = data[j] - data[j + 1];
  }
  const bref = median(blue, thick, -256, 256);
  const rref = median(red, thick, -256, 256);
  const nref = median(norm, thick, 0, 2);
  if (bref === undefined || rref === undefined || nref === undefined) return mask;
  const pen = Math.hypot(bref, rref) > 40;
  const out = mask.slice();
  const maybe = new Uint8Array(w * h);
  for (let i = 0; i < maybe.length; i++) {
    if (!mask[i] || norm[i] <= nref + lighter / 2) continue;
    const off = Math.hypot(blue[i] - bref, red[i] - rref);
    if (pen && Math.hypot(blue[i], red[i]) < off / 2) out[i] = 0;
    else if (Math.abs(blue[i] - bref) > tint && norm[i] > nref + lighter) maybe[i] = 1;
  }
  const runs = grow(straightRuns(maybe, w, h, length, 0), w, h);
  for (let i = 0; i < out.length; i++) if (runs[i] && maybe[i]) out[i] = 0;
  return out;
}
