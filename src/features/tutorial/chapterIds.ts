export const CHAPTERS = [
  "welcome",
  "profiles",
  "import",
  "collection",
  "deck",
  "analysis",
  "draft",
  "settings",
] as const;
export type ChapterId = (typeof CHAPTERS)[number];
