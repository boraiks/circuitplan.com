// How the picture slides from one step of the build to the next: it sets out and comes to rest
// softly. When the next step comes before that, it goes on from where it is with the speed it has,
// so it never jumps however fast the steps go by.

// How long the shortest slide takes, and the longest.
export const SLIDE_MS = 320;
const FAR_MS = 700;

// The further it goes, in widths of the picture, the longer it takes: what goes by can be followed.
export const slideTime = (widths: number): number => Math.min(FAR_MS, SLIDE_MS + 140 * widths);

// Numbers on their way from one set of values to another.
export class Glide {
  readonly to: readonly number[];
  private from: readonly number[];
  private began: number;
  private length: number;
  // How fast they were going at the start, in units a millisecond.
  private speed: readonly number[];

  constructor(from: readonly number[], to: readonly number[], began = 0, length = 0, speed: readonly number[] = from.map(() => 0)) {
    this.from = from;
    this.to = to;
    this.began = began;
    this.length = length;
    this.speed = speed;
  }

  private part(now: number): number {
    return this.length > 0 ? Math.min(1, Math.max(0, (now - this.began) / this.length)) : 1;
  }

  over(now: number): boolean {
    return this.part(now) >= 1;
  }

  at(now: number): number[] {
    const t = this.part(now);
    if (t >= 1) return [...this.to];
    return this.from.map((a, i) => a + (this.to[i] - a) * t * t * (3 - 2 * t) + this.speed[i] * this.length * t * (1 - t) ** 2);
  }

  private speedAt(now: number): number[] {
    const t = this.part(now);
    if (t >= 1) return this.to.map(() => 0);
    return this.from.map((a, i) => ((this.to[i] - a) * 6 * t * (1 - t)) / this.length + this.speed[i] * (1 - t) * (1 - 3 * t));
  }

  // The same numbers, from where they are now to somewhere else.
  turn(to: readonly number[], now: number, length: number): Glide {
    return new Glide(this.at(now), to, now, length, this.speedAt(now));
  }
}
