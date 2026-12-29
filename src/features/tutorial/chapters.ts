import type { Chapter, Step } from "tauri-plugin-tutorial";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import { i18n } from "../../shared/i18n";
import { cardLanguage } from "../../shared/preferences";
import { useDeckStore } from "../decks/deckStore";
import { useDraftView } from "../draft/draftView";
import { useSearchStore } from "../search/searchStore";
import type { ChapterId } from "./chapterIds";
import { prepare, session } from "./session";
import { elementReady, press, whenClick, whenElement, whenStore } from "./waits";

const REBORN = 83764718;
const CARD_NAMES = {
  it: { reborn: "Mostro Resuscitato", fusion: "Drago Millenario", harpie: "Lady Arpia" },
  en: { reborn: "Monster Reborn", fusion: "Thousand Dragon", harpie: "Harpie Lady" },
};

const at = (selector: string) => `[data-tutorial="${selector}"]`;
const pool = "[data-results]";
const zone = (section: string) => `[data-drop-section="${section}"]`;
const section = (id: string) => `section[aria-labelledby="${id}"]`;
const go = (route: Parameters<ReturnType<typeof useAppStore.getState>["navigate"]>[0]) => () =>
  useAppStore.getState().navigate(route);

const deckSize = () => {
  const { main, extra, side } = useDeckStore.getState().sections;
  return { main: main.length, extra: extra.length, side: side.length };
};
const grows = (pick: (size: ReturnType<typeof deckSize>) => number) => (done: () => void) => {
  const start = pick(deckSize());
  return whenStore(useDeckStore, () => pick(deckSize()) > start)(done);
};

type Draft = Omit<Step, "text"> & { say?: string };

/** Picks a card of the pool unless one of it is selected, so the detail panel has one to show. */
const selectCard = async () => {
  await elementReady(`${pool} button`);
  const { result, selected, select } = useSearchStore.getState();
  const hits = result?.hits ?? [];
  const first = hits[0];
  if (first && !hits.some((hit) => hit.id === selected)) select(first.id);
};

/** The deck the chapter works on; a step shown on its own, among the news, opens one first. */
const ensureDeck = async () => {
  const decks = useDeckStore.getState();
  if (decks.deckId === null) await decks.create(i18n.t("tutorial.sandbox.deck"));
};

function chapter(id: ChapterId, steps: Draft[], enter?: Chapter["enter"]): Chapter {
  const t = i18n.t.bind(i18n);
  return {
    id,
    title: t(`tutorial.chapters.${id}`),
    steps: steps.map(({ say, ...step }) => ({
      ...step,
      text: t(`tutorial.steps.${id}.${say ?? step.id}`, CARD_NAMES[cardLanguage()]),
    })),
    ...(enter ? { enter } : {}),
  };
}

/** `greeted`: the guide has just introduced himself, so the tour opens without doing it again. */
export function buildChapters({ greeted = false } = {}): Chapter[] {
  const t = i18n.t.bind(i18n);
  return [
    chapter("welcome", [
      { id: "hello", say: greeted ? "ready" : "hello" },
      { id: "idea" },
      { id: "sections", target: at("header") },
      { id: "sandbox", enter: () => prepare("profile").then(() => undefined) },
    ]),
    chapter(
      "profiles",
      [
        { id: "what" },
        { id: "current", target: at("profile-current") },
        { id: "list", target: at("profiles") },
        { id: "switch", target: at("profiles") },
        { id: "create", target: at("profile-new") },
        { id: "banlist", target: section("banlist-title") },
        {
          id: "change",
          target: `tr[data-card="${REBORN}"]`,
          wait: whenElement(`tr[data-card="${REBORN}"][data-changed="true"]`),
          skip: () => press(`tr[data-card="${REBORN}"] button:nth-of-type(2)`),
        },
        { id: "counts", target: `${at("banlist-count")}, tr[data-card="${REBORN}"]` },
        { id: "reset", target: at("banlist-reset") },
        { id: "preset", target: at("banlist-preset"), since: "1.2.0" },
        { id: "mode", target: at("banlist-mode"), since: "1.2.0" },
        { id: "traditional", target: at("banlist-traditional"), since: "1.2.0" },
      ],
      async () => {
        await prepare("profile");
        go("profiles")();
      },
    ),
    chapter(
      "import",
      [
        { id: "simulator", target: at("import-steps") },
        {
          id: "drop",
          target: at("import-drop"),
          actions: [
            {
              label: t("tutorial.load"),
              primary: true,
              run: async ({ tour }) => {
                if (session.showcase) useAppStore.getState().requestImport(session.showcase);
                await elementReady(at("import-preview"));
                tour.next();
              },
            },
          ],
        },
        {
          id: "preview",
          target: at("import-preview"),
          enter: () => elementReady(at("import-preview")),
        },
        { id: "set", target: at("import-set") },
        { id: "details", target: at("import-details") },
        {
          id: "confirm",
          target: at("import-confirm"),
          wait: whenStore(useAppStore, (state) => state.route === "collection"),
        },
      ],
      async () => {
        await prepare("profile");
        go("import")();
      },
    ),
    chapter(
      "collection",
      [
        { id: "stats", target: at("collection-stats") },
        { id: "latest", target: at("collection-cards") },
        { id: "zoom", target: at("collection-cards"), since: "1.1.0" },
        { id: "history", target: at("history") },
        {
          id: "show",
          target: at("history-show"),
          wait: whenElement(`${at("history-show")}[aria-pressed="true"]`),
        },
        { id: "undo", target: at("history-undo") },
        { id: "clear", target: at("collection-clear"), since: "1.3.0" },
        { id: "manual", target: at("manual-change") },
      ],
      async () => {
        await prepare("collection");
        go("collection")();
      },
    ),
    chapter(
      "deck",
      [
        {
          id: "create",
          target: at("deck-new"),
          wait: whenStore(useDeckStore, (state) => state.deckId !== null),
          skip: ensureDeck,
        },
        { id: "search", target: at("search") },
        { id: "filters", target: at("search-tools") },
        { id: "order", target: at("search-tools"), since: "1.2.0" },
        {
          id: "add",
          target: `${pool}, ${zone("main")}`,
          enter: ensureDeck,
          wait: grows((s) => s.main + s.extra),
          since: "1.1.0",
        },
        {
          id: "zoom",
          target: at("card-detail"),
          enter: selectCard,
          interactive: true,
          since: "1.2.0",
        },
        {
          id: "fusion",
          target: `${pool}, ${zone("extra")}`,
          edge: "top",
          enter: () =>
            useSearchStore.getState().update({ text: CARD_NAMES[cardLanguage()].fusion }),
          wait: grows((s) => s.extra),
        },
        {
          id: "side",
          target: `${pool}, ${zone("side")}`,
          edge: "top",
          enter: () => useSearchStore.getState().update({ text: "" }),
          wait: grows((s) => s.side),
          since: "1.1.0",
        },
        { id: "drag", target: `${pool}, [data-deck-area]`, since: "1.1.0" },
        { id: "resize", target: "[data-resize]", enter: ensureDeck, since: "1.3.0" },
        { id: "check", target: at("deck-check") },
        { id: "treated" },
        { id: "shortcuts", target: at("deck-history") },
        { id: "export", target: at("deck-export") },
      ],
      async () => {
        await prepare("collection");
        go("cards")();
      },
    ),
    chapter(
      "analysis",
      [
        {
          id: "open",
          target: at("deck-hand"),
          wait: whenStore(useAppStore, (state) => state.route === "analysis"),
          skip: go("analysis"),
        },
        { id: "hand", target: section("hand-title") },
        { id: "shuffle", target: at("hand-shuffle"), wait: whenClick(at("hand-shuffle")) },
        { id: "stats", target: section("stats-title") },
        { id: "odds", target: section("odds-title") },
      ],
      async () => {
        const sandbox = await prepare("deck");
        if (sandbox.deckId !== null) await useDeckStore.getState().open(sandbox.deckId);
        go("cards")();
      },
    ),
    {
      ...chapter(
        "draft",
        [
          { id: "what", target: at("profile-current") },
          { id: "cubes", target: at("cubes-list"), enter: go("cubes") },
          { id: "clone", target: `${at("cube-clone")}, ${at("cubes-csv")}` },
          { id: "rarity", target: at("cube-detail"), edge: "top" },
          { id: "rules", target: at("rarity-panel"), enter: go("rules") },
          { id: "config", target: at("draft-rules") },
          { id: "share", target: at("package") },
          {
            id: "start",
            target: at("draft-new"),
            enter: go("draft"),
            wait: whenElement(at("draft-offer")),
            skip: () => press(at("draft-start")),
          },
          {
            id: "pick",
            target: at("draft-offer"),
            wait: whenElement(`${at("draft-picks")} li`),
            skip: () => press(`${at("draft-offer")} li button`),
          },
          { id: "picks", target: at("draft-picks") },
          { id: "finish", target: at("draft-offer") },
          {
            id: "history",
            target: at("draft-history"),
            enter: async () => {
              await commands.draftAbandon().catch(() => {});
              useDraftView.getState().reload();
              await elementReady(at("draft-history"));
            },
          },
          {
            id: "deck",
            target: `${pool}, [data-deck-area]`,
            enter: async () => {
              await useDeckStore.getState().load();
              go("cards")();
            },
          },
        ],
        async () => {
          await prepare("draft");
          go("draft")();
        },
      ),
      since: "1.2.0",
    },
    chapter(
      "settings",
      [
        { id: "language", target: section("settings-language") },
        { id: "export", target: section("settings-export") },
        { id: "updates", target: section("settings-updates") },
        { id: "data", target: section("settings-data") },
        { id: "backups", target: section("settings-backups") },
        { id: "tutorial", target: section("settings-tutorial") },
      ],
      async () => {
        await prepare("profile");
        go("settings")();
      },
    ),
  ];
}
