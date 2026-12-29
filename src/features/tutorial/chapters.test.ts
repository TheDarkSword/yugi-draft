import { clearMocks } from "@tauri-apps/api/mocks";
import { newsSince, type StepContext } from "tauri-plugin-tutorial";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../../app/appStore";
import { i18n } from "../../shared/i18n";
import { usePreferences } from "../../shared/preferences";
import { mockBackend, overview, profile } from "../../test/backend";
import { useDeckStore } from "../decks/deckStore";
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

  it("does the practical steps the next ones rely on when they are skipped", async () => {
    const step = (chapter: string, id: string) =>
      buildChapters()
        .find((candidate) => candidate.id === chapter)
        ?.steps.find((candidate) => candidate.id === id);
    const context = {} as StepContext;

    const create = vi.spyOn(useDeckStore.getState(), "create").mockResolvedValue();
    await step("deck", "create")?.skip?.(context);
    expect(create).toHaveBeenCalledWith("Deck di Vael");

    await step("analysis", "open")?.skip?.(context);
    expect(useAppStore.getState().route).toBe("analysis");

    document.body.innerHTML =
      '<table><tr data-card="83764718"><td><button>0</button><button>1</button></td></tr></table>';
    const limited = vi.fn();
    document.querySelectorAll("button")[1]?.addEventListener("click", limited);
    await step("profiles", "change")?.skip?.(context);
    expect(limited).toHaveBeenCalledOnce();
    document.body.innerHTML = "";
  });

  it.each([
    ["welcome", "profile"],
    ["profiles", "profile"],
    ["import", "profile"],
    ["collection", "collection"],
    ["deck", "collection"],
    ["analysis", "deck"],
    ["draft", "draft"],
    ["settings", "profile"],
  ])("prepares on its own what %s needs in the practice profile", async (id, stage) => {
    const calls = mockBackend({
      tutorial_sandbox: () => ({ profileId: 2, deckId: null, showcase: "/tutorial/draft.ydk" }),
      profiles_list: () => [profile],
      collection_overview: () => overview,
      decks_list: () => [],
    });
    const chapter = buildChapters().find((candidate) => candidate.id === id);
    const context = {} as StepContext;
    await chapter?.enter?.(context);
    for (const step of chapter?.steps ?? []) if (step.id === "sandbox") await step.enter?.(context);
    expect(
      calls.filter((call) => call.cmd === "tutorial_sandbox").map((call) => call.args.until),
    ).toEqual([stage]);
    clearMocks();
  });

  it("shows as news of 1.1.0 the large card view and the MDPro3 controls", () => {
    const news = newsSince(buildChapters(), "1.0.2", "1.1.0");
    expect(news.map((chapter) => [chapter.id, chapter.steps.map((step) => step.id)])).toEqual([
      ["collection", ["zoom"]],
      ["deck", ["add", "side", "drag"]],
    ]);
    expect(news.every((chapter) => chapter.enter !== undefined)).toBe(true);
    expect(newsSince(buildChapters(), "1.1.0", "1.1.0")).toEqual([]);
  });

  it("shows as news of 1.2.0 every banlist, its modes, the MDPro3 order, the large card and Drafts", () => {
    const news = newsSince(buildChapters(), "1.1.0", "1.2.0");
    expect(news.map((chapter) => [chapter.id, chapter.steps.map((step) => step.id)])).toEqual([
      ["profiles", ["preset", "mode", "traditional"]],
      ["deck", ["order", "zoom"]],
      [
        "draft",
        [
          "what",
          "cubes",
          "clone",
          "rarity",
          "rules",
          "config",
          "share",
          "start",
          "pick",
          "picks",
          "finish",
          "history",
          "deck",
        ],
      ],
    ]);
  });

  it("shows as news of 1.3.0 the collection reset and the resizable columns", () => {
    const news = newsSince(buildChapters(), "1.2.2", "1.3.0");
    expect(news.map((chapter) => [chapter.id, chapter.steps.map((step) => step.id)])).toEqual([
      ["collection", ["clear"]],
      ["deck", ["resize"]],
    ]);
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
