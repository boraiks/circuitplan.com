// The shape a springy wire takes between two ends held fast: of all the shapes of its length, the
// one that bends it least (Euler's elastica). The 3D view draws the wires to a board beside the
// breadboard with it, so that they curve as real jumper wires do: no kink, no straight run, no sag.
//
// Worked in the upright plane through both ends, as [s, y]: s along the floor from the first end,
// y up. The wire leaves the first end straight up and goes into the second straight down. It is
// cut into equal segments, and their directions are found by Newton's method: the bending energy,
// the sum of the squared turns from one segment to the next over their length, is made least with
// both ends held where they are (two Lagrange multipliers, one for each direction).

export type Point2 = [s: number, y: number];

// `guess` traces a curve from one end to the other as t goes from 0 to 1: the wire is as long as
// it, and the search starts from it. Undefined when the search does not settle, or settles on a
// shape far from the guess.
export function elastica(guess: (t: number) => Point2, segments = 32): Point2[] | undefined {
  const n = segments;
  const [s0, y0] = guess(0);
  const [s1, y1] = guess(1);
  const [run, rise] = [s1 - s0, y1 - y0];

  // The guess, finely, and how far along it each fine point is.
  const fine = Array.from({ length: 401 }, (_, i) => guess(i / 400));
  const along = [0];
  for (let i = 1; i < fine.length; i++) along.push(along[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const total = along[along.length - 1];
  if (!(total > Math.hypot(run, rise))) return undefined;
  const ds = total / n;
  const at = (d: number): Point2 => {
    let i = 1;
    while (i < along.length - 1 && along[i] < d) i++;
    const u = (d - along[i - 1]) / (along[i] - along[i - 1] || 1);
    return [fine[i - 1][0] + u * (fine[i][0] - fine[i - 1][0]), fine[i - 1][1] + u * (fine[i][1] - fine[i - 1][1])];
  };

  // Each segment's direction, from the guess at equal steps along it; the first straight up and
  // the last straight down, as the ends hold them.
  const dir = Array.from({ length: n }, (_, i) => {
    const [a, b] = [at(i * ds), at((i + 1) * ds)];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  dir[0] = Math.PI / 2;
  dir[n - 1] = -Math.PI / 2;

  // Newton's method on the free directions (all but the first and last) and the two multipliers.
  const m = n - 2;
  const size = m + 2;
  let [push, lift] = [0, 0];
  let settled = false;
  for (let pass = 0; pass < 25 && !settled; pass++) {
    const rows = Array.from({ length: size }, () => new Float64Array(size + 1));
    let [reach, climb] = [0, 0];
    for (const d of dir) {
      reach += ds * Math.cos(d);
      climb += ds * Math.sin(d);
    }
    for (let k = 0; k < m; k++) {
      const i = k + 1;
      const [sin, cos] = [Math.sin(dir[i]), Math.cos(dir[i])];
      const row = rows[k];
      row[k] = 4 / ds + push * ds * cos + lift * ds * sin;
      if (k > 0) row[k - 1] = -2 / ds;
      if (k < m - 1) row[k + 1] = -2 / ds;
      row[m] = ds * sin;
      row[m + 1] = -ds * cos;
      row[size] = -((2 * (2 * dir[i] - dir[i - 1] - dir[i + 1])) / ds + push * ds * sin - lift * ds * cos);
      rows[m][k] = -ds * sin;
      rows[m + 1][k] = ds * cos;
    }
    rows[m][size] = -(reach - run);
    rows[m + 1][size] = -(climb - rise);
    const step = solve(rows);
    if (!step) return undefined;
    let most = 0;
    for (let k = 0; k < m; k++) {
      dir[k + 1] += step[k];
      most = Math.max(most, Math.abs(step[k]));
    }
    push += step[m];
    lift += step[m + 1];
    settled = most < 1e-9;
  }
  if (!settled) return undefined;

  const points: Point2[] = [[s0, y0]];
  for (const d of dir) {
    const [s, y] = points[points.length - 1];
    points.push([s + ds * Math.cos(d), y + ds * Math.sin(d)]);
  }
  // Held at both ends, and not some other shape of the same length, such as one with a loop in it.
  const last = points[n];
  if (Math.hypot(last[0] - s1, last[1] - y1) > 1e-6 * total) return undefined;
  if (points.some((p, i) => Math.hypot(p[0] - at(i * ds)[0], p[1] - at(i * ds)[1]) > 0.25 * total)) return undefined;
  points[n] = [s1, y1];
  return points;
}

// The same line cut `sub` times finer, for drawing: its direction turns gradually, from the middle
// of each segment to the middle of the next, instead of all at once where two segments meet. A
// spline drawn through the segments' ends as they are swings out before each turn, most of all at
// the first and last, next to the straight ends. From the same first point to the same last one.
export function smoothed(points: Point2[], sub = 6): Point2[] {
  const n = points.length - 1;
  if (n < 2) return points;
  const lengths: number[] = [];
  const dir: number[] = [];
  const mid: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const [ds, dy] = [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]];
    lengths.push(Math.hypot(ds, dy));
    const d = Math.atan2(dy, ds);
    // Each direction as near the one before as it goes, so that a turn is never read the long way.
    dir.push(i ? dir[i - 1] + Math.atan2(Math.sin(d - dir[i - 1]), Math.cos(d - dir[i - 1])) : d);
    mid.push(total + lengths[i] / 2);
    total += lengths[i];
  }
  let k = 0;
  const along = (d: number): number => {
    if (d <= mid[0]) return dir[0];
    if (d >= mid[n - 1]) return dir[n - 1];
    while (mid[k + 1] < d) k++;
    return dir[k] + ((d - mid[k]) / (mid[k + 1] - mid[k])) * (dir[k + 1] - dir[k]);
  };
  const steps = n * sub;
  const step = total / steps;
  const line: Point2[] = [points[0]];
  for (let j = 0; j < steps; j++) {
    const [s, y] = line[j];
    const d = along((j + 0.5) * step);
    line.push([s + step * Math.cos(d), y + step * Math.sin(d)]);
  }
  // It ends a hair from the last point: that is spread along it.
  const [es, ey] = [points[n][0] - line[steps][0], points[n][1] - line[steps][1]];
  return line.map(([s, y], j) => [s + (es * j) / steps, y + (ey * j) / steps]);
}

// Solves the square system whose rows end with their right-hand side, by Gaussian elimination
// with partial pivoting. Undefined if it has no single answer.
function solve(rows: Float64Array[]): Float64Array | undefined {
  const size = rows.length;
  for (let c = 0; c < size; c++) {
    let best = c;
    for (let r = c + 1; r < size; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[best][c])) best = r;
    if (!(Math.abs(rows[best][c]) > 1e-12)) return undefined;
    [rows[c], rows[best]] = [rows[best], rows[c]];
    const pivot = rows[c];
    for (let r = c + 1; r < size; r++) {
      const f = rows[r][c] / pivot[c];
      if (f === 0) continue;
      const row = rows[r];
      for (let k = c; k <= size; k++) row[k] -= f * pivot[k];
    }
  }
  const x = new Float64Array(size);
  for (let r = size - 1; r >= 0; r--) {
    let sum = rows[r][size];
    for (let k = r + 1; k < size; k++) sum -= rows[r][k] * x[k];
    x[r] = sum / rows[r][r];
  }
  return x;
}
