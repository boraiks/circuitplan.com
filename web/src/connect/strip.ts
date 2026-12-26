// The names over and under the board on a phone: each by its pin, as near as they fit side by side.

export interface Flag {
  // Its pin, and how wide the name is.
  x: number;
  wide: number;
}
// The middle of each, in the order they were given: in the order of their pins, `gap` apart, none past either end.
export function spread(flags: readonly Flag[], total: number, gap = 5): number[] {
  const order = flags.map((f, i) => ({ ...f, i })).sort((a, b) => a.x - b.x);
  const at: number[] = [];
  // From the left, each at its pin or beside the one before it; those pushed on take the ones before them back by half.
  const groups: { from: number; of: typeof order }[] = [];
  const wideOf = (of: typeof order) => of.reduce((n, f) => n + f.wide, 0) + gap * (of.length - 1);
  // Where a row of them is best: each as near its pin as the others let it.
  const best = (of: typeof order) => {
    let before = 0;
    const wish = of.map((f) => {
      const from = f.x - f.wide / 2 - before;
      before += f.wide + gap;
      return from;
    });
    return Math.max(0, Math.min(total - wideOf(of), wish.reduce((a, b) => a + b, 0) / wish.length));
  };
  for (const f of order) {
    let group = { of: [f], from: best([f]) };
    while (groups.length && groups.at(-1)!.from + wideOf(groups.at(-1)!.of) + gap > group.from) {
      const of = [...groups.pop()!.of, ...group.of];
      group = { of, from: best(of) };
    }
    groups.push(group);
  }
  for (const { from, of } of groups) {
    let x = from;
    for (const f of of) {
      at[f.i] = x + f.wide / 2;
      x += f.wide + gap;
    }
  }
  return at;
}
