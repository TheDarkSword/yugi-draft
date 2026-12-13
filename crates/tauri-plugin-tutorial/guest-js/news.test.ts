import { describe, expect, it } from "vitest";
import { compareVersions, newsSince } from "./news";
import type { Chapter } from "./tour";

const say = (id: string, since?: string) => ({ id, text: id, ...(since ? { since } : {}) });

const chapters: Chapter[] = [
  {
    id: "deck",
    title: "Deck",
    steps: [say("search"), say("folders", "1.1.0"), say("tags", "1.2.0")],
  },
  { id: "trades", title: "Trades", since: "1.2.0", steps: [say("offer"), say("accept")] },
  { id: "settings", title: "Settings", steps: [say("language")] },
];

describe("news", () => {
  it("compares versions by their numbers, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compareVersions("1.0.2", "1.0.2")).toBe(0);
    expect(compareVersions("1.0.1", "1.1")).toBeLessThan(0);
    expect(compareVersions("2.0.0-beta.1", "1.9.9")).toBeGreaterThan(0);
  });

  it("keeps only the steps and chapters brought after the version already seen", () => {
    const news = newsSince(chapters, "1.1.0", "1.2.0");
    expect(news.map((chapter) => [chapter.id, chapter.steps.map((step) => step.id)])).toEqual([
      ["deck", ["tags"]],
      ["trades", ["offer", "accept"]],
    ]);
  });

  it("gathers the news of every skipped release, and nothing from a later one", () => {
    expect(newsSince(chapters, "1.0.2", "1.2.0").flatMap((c) => c.steps.map((s) => s.id))).toEqual([
      "folders",
      "tags",
      "offer",
      "accept",
    ]);
    expect(newsSince(chapters, "1.0.2", "1.1.0").flatMap((c) => c.steps.map((s) => s.id))).toEqual([
      "folders",
    ]);
    expect(newsSince(chapters, "1.2.0", "1.2.0")).toEqual([]);
  });
});
