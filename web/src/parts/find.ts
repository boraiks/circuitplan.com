// Finding a part by a word or two of it.

export interface Findable {
  id: string;
  name: string;
  // What else it is found by: a few words about it, and other names people look for it with.
  words: string;
}

const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Every word has to be in it somewhere: "op amp", "opamp" and "OP-AMP" find the same parts.
// Names that begin with what was typed come first, then words that do: OR before NOR.
export function find<T>(items: T[], text: string, of: (item: T) => Findable): T[] {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  const all = bare(text);
  return items
    .flatMap((item) => {
      const i = of(item);
      const name = bare(`${i.name} ${i.id}`);
      const text = `${i.name} ${i.id} ${i.words}`.toLowerCase();
      const everything = bare(text);
      if (!everything.includes(all) && !words.every((w) => everything.includes(w))) return [];
      return [{ item, rank: bare(i.name).startsWith(all) ? 0 : name.includes(all) ? 1 : words.every((w) => text.split(/[^a-z0-9]+/).some((x) => x.startsWith(w))) ? 2 : 3 }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.item);
}
