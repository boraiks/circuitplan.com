// A quick look at a photo before it is read: is it big, bright and sharp enough? It only
// gives advice. A photo that fails can still be read; the Check screen comes after anyway.

export interface PhotoStats {
  minSide: number;
  // The middle brightness, 0 (black) to 255 (white).
  brightness: number;
  // How far apart the dark and light parts are.
  contrast: number;
  // How steep the sharpest edges are, as a share of the contrast: about 0.5 and up for a
  // sharp drawing, under 0.25 for a blurred one.
  sharpness: number;
}

// The value below which the given share of a 256-step histogram lies.
function percentile(histogram: Uint32Array, total: number, share: number): number {
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += histogram[v];
    if (seen >= total * share) return v;
  }
  return 255;
}

// grey: one brightness value per pixel, row by row. minSide: the photo's own shorter side,
// which may be larger than the copy measured here.
export function photoStats(grey: Uint8Array | Uint8ClampedArray, width: number, height: number, minSide = Math.min(width, height)): PhotoStats {
  const light = new Uint32Array(256);
  const steps = new Uint32Array(256);
  let edges = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      light[grey[i]]++;
      if (x + 1 < width && y + 1 < height) {
        steps[Math.max(Math.abs(grey[i + 1] - grey[i]), Math.abs(grey[i + width] - grey[i]))]++;
        edges++;
      }
    }
  }
  const total = width * height;
  const contrast = percentile(light, total, 0.995) - percentile(light, total, 0.005);
  return {
    minSide,
    brightness: percentile(light, total, 0.5),
    contrast,
    sharpness: contrast > 0 && edges > 0 ? percentile(steps, edges, 0.998) / contrast : 0,
  };
}

// What to tell the student, most important first. Empty: nothing to complain about.
export function photoProblems(s: PhotoStats): string[] {
  const problems: string[] = [];
  if (s.contrast < 50) problems.push('The lines are hard to see. Use more light, or darken the drawing.');
  else if (s.sharpness < 0.25) problems.push('It looks blurry. Hold the phone still and tap the screen to focus.');
  if (s.brightness < 70) problems.push('It is dark. More light makes the values easier to read.');
  if (s.minSide < 500) problems.push('It is small. Move closer, or use a larger screenshot.');
  return problems;
}
