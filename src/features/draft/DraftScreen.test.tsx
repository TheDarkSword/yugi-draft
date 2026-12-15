import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { DraftRules } from "../../shared/bindings/DraftRules";
import type { DraftState } from "../../shared/bindings/DraftState";
import { type Call, card, mockBackend } from "../../test/backend";
import { DraftScreen } from "./DraftScreen";

const rules: DraftRules = {
  weights: { n: 35, r: 45, sr: 15, ur: 5 },
  urLimit: 5,
  mainPicks: 40,
  extraPicks: 15,
  highlander: false,
};

const goat: CubeSummary = {
  key: "fixed-goat",
  name: "Goat Cube",
  description: "",
  fixed: { title: "Goat Arena Cube", format: "Goat", source: "" },
  coverCardId: 1,
  cards: 303,
  main: 279,
  extra: 24,
  rarity: { ur: 19, sr: 33, r: 143, n: 108 },
  unexportable: 0,
  withoutRarity: 0,
  updatedAt: null,
};

const started: DraftState = {
  id: 1,
  cubeName: "Goat Cube",
  rules,
  picks: [],
  total: 55,
  ultraRares: 0,
  offer: { extra: false, rarity: "R", cards: [1, 2, 3] },
  startedAt: 1,
};

let calls: Call[];
let clock = 0;

beforeEach(() => {
  vi.spyOn(performance, "now").mockImplementation(() => {
    clock += 1000;
    return clock;
  });
  calls = mockBackend({
    draft_current: () => null,
    deck_cards: () => [],
    cubes_list: () => [goat],
    draft_rules: () => rules,
    drafts_history: () => [],
    draft_check: () => [],
    draft_start: () => started,
    draft_pick: () => ({
      ...started,
      picks: [{ cardId: 2, rarity: "R", extra: false }],
      offer: null,
    }),
    draft_finish: () => 7,
    cards_lookup: ({ ids }) => (ids as number[]).map((id) => card(id)),
    card_detail: () => {
      throw new Error("not needed");
    },
  });
});

afterEach(() => {
  cleanup();
  clearMocks();
  vi.restoreAllMocks();
});

it("starts a Draft on the chosen cube, takes a card with a click and names the deck", async () => {
  render(<DraftScreen />);
  expect(await screen.findByText("Goat Cube")).toBeDefined();
  expect(screen.getByText("40 Main + 15 Extra")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Inizia la Draft" }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "draft_start")?.args).toEqual({ key: "fixed-goat" }),
  );
  expect(await screen.findByText("Scelta 1 di 55")).toBeDefined();
  fireEvent.click(await screen.findByRole("button", { name: "Carta 2" }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "draft_pick")?.args).toEqual({ cardId: 2 }),
  );
  const name = await screen.findByLabelText("Nome del deck");
  expect((name as HTMLInputElement).value).toBe("Goat Cube · Nuovo Deck");
  const dialog = name.closest("dialog") as HTMLElement;
  fireEvent.click(within(dialog).getByRole("button", { name: "Crea il deck", hidden: true }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "draft_finish")?.args).toEqual({
      name: "Goat Cube · Nuovo Deck",
    }),
  );
});

it("explains why a cube cannot carry the Draft and does not start it", async () => {
  mockBackend({
    draft_current: () => null,
    deck_cards: () => [],
    cubes_list: () => [goat],
    draft_rules: () => rules,
    drafts_history: () => [],
    draft_check: () => [{ kind: "notEnough", extra: true, needed: 15, available: 8 }],
  });
  render(<DraftScreen />);
  expect(
    await screen.findByText(
      "Il cubo non basta per 15 scelte di Extra Deck: ne dà al massimo 8 con queste regole.",
    ),
  ).toBeDefined();
  expect(screen.getByRole("button", { name: "Inizia la Draft" })).toHaveProperty("disabled", true);
});

const deckCard = (id: number, extra: Partial<DeckCard>): DeckCard => ({
  id,
  nameIt: `Carta ${id}`,
  nameEn: `Card ${id}`,
  frameType: "effect",
  rarity: "N",
  category: "monster",
  kindOrder: 0,
  level: 4,
  atk: 1000,
  attribute: "EARTH",
  race: "Warrior",
  duelCode: id,
  owned: 0,
  max: 3,
  limit: null,
  extraDeck: false,
  exportable: true,
  ...extra,
});

it("shows the Main Deck balance and, in its tab, the types of what was taken", async () => {
  mockBackend({
    draft_current: () => ({
      ...started,
      picks: [
        { cardId: 1, rarity: "N", extra: false },
        { cardId: 1, rarity: "N", extra: false },
        { cardId: 2, rarity: "R", extra: false },
        { cardId: 3, rarity: "R", extra: true },
      ],
    }),
    deck_cards: () => [
      deckCard(1, { race: "Spellcaster", attribute: "DARK" }),
      deckCard(2, { category: "spell", level: null, attribute: null, race: "Quick-Play" }),
      deckCard(3, { frameType: "fusion", extraDeck: true, level: 6 }),
    ],
  });
  render(<DraftScreen />);
  expect(await screen.findByText("Mostri 2")).toBeDefined();
  expect(screen.getByText("Magie 1")).toBeDefined();
  expect(screen.getByText("Trappole 0")).toBeDefined();
  fireEvent.click(screen.getByRole("tab", { name: "Statistiche" }));
  const bars = (name: string) =>
    within(screen.getByRole("region", { name }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);
  expect(bars("Tipi")).toEqual(["Incantatore2"]);
  expect(bars("Magie")).toEqual(["Rapida1"]);
  expect(bars("Extra Deck")).toEqual(["Fusione1"]);
});

it("cancels the Draft in progress only after the confirmation", async () => {
  const calls = mockBackend({
    draft_current: () => ({ ...started, picks: [{ cardId: 1, rarity: "N", extra: false }] }),
    deck_cards: () => [],
    draft_abandon: () => undefined,
    cubes_list: () => [goat],
    draft_rules: () => rules,
    drafts_history: () => [],
    draft_check: () => [],
  });
  render(<DraftScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Annulla la Draft" }));
  const dialog = document.querySelector<HTMLElement>(
    'dialog[aria-label="Annullare la Draft?"]',
  ) as HTMLElement;
  expect(within(dialog).getByText(/Hai già fatto 1 scelta/)).toBeDefined();
  fireEvent.click(within(dialog).getByRole("button", { name: "Continua la Draft", hidden: true }));
  expect(calls.some((c) => c.cmd === "draft_abandon")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Annulla la Draft" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Annulla la Draft", hidden: true }));
  await waitFor(() => expect(calls.some((c) => c.cmd === "draft_abandon")).toBe(true));
  expect(await screen.findByRole("button", { name: "Inizia la Draft" })).toBeDefined();
});
