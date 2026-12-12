export const CHAPTERS = [
  "welcome",
  "profiles",
  "import",
  "collection",
  "deck",
  "analysis",
  "settings",
] as const;
export type ChapterId = (typeof CHAPTERS)[number];
