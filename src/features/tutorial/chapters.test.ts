import { afterEach, describe, expect, it } from "vitest";
import { i18n } from "../../shared/i18n";
import { usePreferences } from "../../shared/preferences";
import { CHAPTERS } from "./chapterIds";
import { buildChapters } from "./chapters";

const sources = import.meta.glob("../../**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const code = Object.values(sources).join("\n");

const targets = () =>
  buildChapters()
    .flatMap((chapter) => chapter.steps)
    .map((step) => step.target)
    .filter((target): target is string => typeof target === "string");

describe("tutorial chapters", () => {
  afterEach(async () => {
    usePreferences.setState({ cards: "it" });
    await i18n.changeLanguage("it");
  });

  it.each(["it", "en"])("have a finished, readable text for every step in %s", async (language) => {
    await i18n.changeLanguage(language);
    const chapters = buildChapters();
    expect(chapters.map((chapter) => chapter.id)).toEqual([...CHAPTERS]);
    for (const chapter of chapters) {
      expect(chapter.title).not.toMatch(/^tutorial\./);
      for (const step of chapter.steps) {
        expect(step.text, step.id).not.toMatch(/^tutorial\./);
        expect(step.text, step.id).not.toContain("{{");
        expect(step.text, step.id).not.toContain("«");
        expect(step.text.split("**").length % 2, step.id).toBe(1);
        expect(step.text.length, step.id).toBeLessThanOrEqual(220);
      }
    }
  });

  it.each(["it", "en"])(
    "introduces the guide only once when the offer was accepted in %s",
    async (language) => {
      await i18n.changeLanguage(language);
      const hello = (greeted: boolean) => buildChapters({ greeted })[0]?.steps[0]?.text ?? "";
      expect(hello(false)).toContain("Vael");
      expect(hello(true)).not.toContain("Vael");
      expect(hello(true)).not.toMatch(/^tutorial\./);
    },
  );

  it("names the cards in the card language, whatever the interface language", () => {
    usePreferences.setState({ cards: "en" });
    const profiles = buildChapters().find((chapter) => chapter.id === "profiles");
    const change = profiles?.steps.find((step) => step.id === "change");
    expect(change?.text).toContain("Monster Reborn");
    expect(change?.text).toContain("Proviamo!");
  });

  it("points every highlight at an element the program renders", () => {
    for (const selector of targets()) {
      for (const [, name] of selector.matchAll(/data-tutorial="([^"]+)"/g)) {
        expect(code, name).toMatch(new RegExp(`(data-tutorial|tutorial)="${name}"`));
      }
      for (const [, id] of selector.matchAll(/aria-labelledby="([^"]+)"/g)) {
        expect(code, id).toContain(`aria-labelledby="${id}"`);
      }
      for (const [, attribute] of selector.matchAll(/\[(data-[a-z-]+)/g)) {
        expect(code, attribute).toContain(attribute ?? "");
      }
    }
  });
});
