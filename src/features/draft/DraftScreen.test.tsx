import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { DraftRules } from "../../shared/bindings/DraftRules";
import type { DraftState } from "../../shared/bindings/DraftState";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import { type Call, card, mockBackend } from "../../test/backend";
import { DraftScreen } from "./DraftScreen";

const rules: DraftRules = {
  weights: { n: 35, r: 45, sr: 15, ur: 5 },
  urLimit: 5,
  mainPicks: 40,
  extraPicks: 15,
  highlander: false,
  offerSize: 3,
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
  expect(screen.getByText("3 carte per scelta")).toBeDefined();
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

const owned = (id: number): OwnedCard => ({
  detail: {
    id,
    nameIt: `Carta ${id}`,
    nameEn: `Card ${id}`,
    descIt: `Effetto ${id}.`,
    descEn: `Effect ${id}.`,
    typeLine: "Effect Monster",
    frameType: "effect",
    race: "Warrior",
    attribute: "EARTH",
    archetype: null,
    level: 4,
    atk: 1000,
    def: 1000,
    scale: null,
    linkVal: null,
    linkMarkers: [],
    rarity: "N",
    treatedAsIt: null,
    treatedAsEn: null,
    exportable: true,
  },
  owned: 0,
  limit: null,
  obtained: null,
  byHand: false,
});

it("lists the cards taken in the pool order with their kind and previews them on hover", async () => {
  const noStats = { level: null, atk: null, attribute: null };
  mockBackend({
    draft_current: () => ({
      ...started,
      picks: [
        { cardId: 10, rarity: "N", extra: false },
        { cardId: 11, rarity: "R", extra: false },
        { cardId: 12, rarity: "N", extra: false },
        { cardId: 13, rarity: "SR", extra: false },
        { cardId: 14, rarity: "N", extra: true },
      ],
    }),
    deck_cards: () => [
      deckCard(10, {
        ...noStats,
        category: "trap",
        frameType: "trap",
        race: "Counter",
        kindOrder: 42,
      }),
      deckCard(11, { kindOrder: 1 }),
      deckCard(12, {
        ...noStats,
        category: "spell",
        frameType: "spell",
        race: "Quick-Play",
        kindOrder: 31,
      }),
      deckCard(13, { frameType: "normal", level: 3, kindOrder: 0 }),
      deckCard(14, { frameType: "xyz_pendulum", extraDeck: true, kindOrder: 15 }),
    ],
    cards_lookup: ({ ids }) => (ids as number[]).map((id) => card(id)),
    card_detail: ({ id }) => owned(id as number),
  });
  render(<DraftScreen />);
  const list = async (title: string) =>
    (await screen.findByText(title)).closest("section") as HTMLElement;
  const main = await list("Main · 4");
  const names = () =>
    within(main)
      .getAllByRole("listitem")
      .map((row) => row.textContent);
  await waitFor(() => expect(names()).toEqual(["Carta 13", "Carta 11", "Carta 12", "Carta 10"]));
  const kinds = (section: HTMLElement) =>
    within(section)
      .getAllByRole("img")
      .map((tag) => tag.getAttribute("aria-label"));
  expect(kinds(main)).toEqual([
    "Mostro · Normale",
    "Mostro · Effetto",
    "Magia · Rapida",
    "Trappola · Counter",
  ]);
  expect(kinds(await list("Extra · 1"))).toEqual(["Mostro · Xyz · Pendulum"]);

  expect(await screen.findByRole("heading", { name: "Carta 1" })).toBeDefined();
  const row = within(main).getByRole("button", { name: "Carta 11" }).closest("li") as HTMLElement;
  fireEvent.mouseEnter(row);
  expect(await screen.findByText("Effetto 11.")).toBeDefined();
  expect(screen.getByRole("heading", { name: "Carta 1" })).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Carta 11" })).toBeNull();
  fireEvent.mouseLeave(row);
  await waitFor(() => expect(screen.queryByText("Effetto 11.")).toBeNull());
});
