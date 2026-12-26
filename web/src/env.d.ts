// How many stars the repository had when the site was built, or null if GitHub could not say
// (vite.config.ts).
declare const __GITHUB_STARS__: number | null;

// What the Connect screen needs of the catalog (web/connect-parts.ts).
declare module 'virtual:connect-parts' {
  const parts: { entries: unknown[]; others: string[] };
  export default parts;
}
// The pictures drawn ahead (web/stills.ts): where each is, by the part's id.
declare module 'virtual:stills' {
  const stills: { small: Record<string, string>; above: Record<string, string> };
  export default stills;
}
