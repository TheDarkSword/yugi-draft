import { clearMocks } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { DeckView } from "../../shared/bindings/DeckView";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import { type Call, mockBackend } from "../../test/backend";
import { useCardViewer } from "../cards/viewerStore";
import { useSearchStore } from "../search/searchStore";
import { DeckBuilder } from "./DeckBuilder";
import { emptySections } from "./deckRules";
import { useDeckStore } from "./deckStore";

const deckCard = (id: number, extra: Partial<DeckCard> = {}): DeckCard => ({
  id,
  nameIt: `Carta ${id}`,
  nameEn: `Card ${id}`,
  frameType: "normal",
  rarity: "N",
  category: "monster",
  kindOrder: 0,
  level: 4,
  atk: 1000,
  attribute: "LIGHT",
  race: "Dragon",
  duelCode: id,
  owned: 2,
  max: 3,
  limit: null,
  extraDeck: false,
  exportable: true,
  ...extra,
});

const view: DeckView = {
  deck: {
    id: 7,
    name: "Drago Bianco",
    coverCardId: null,
    sections: { main: [1, 1, 2], extra: [], side: [] },
  },
  cards: [deckCard(1, { nameIt: "Drago Bianco Occhi Blu", level: 8 }), deckCard(2)],
  check: { valid: false, issues: [{ kind: "mainSize", count: 3 }] },
};

const owned = (id: number): OwnedCard => ({
  detail: {
    id,
    nameIt: `Carta ${id}`,
    nameEn: `Card ${id}`,
    descIt: "Effetto.",
    descEn: "Effect.",
    typeLine: "Normal Monster",
    frameType: "normal",
    race: "Dragon",
    attribute: "LIGHT",
    archetype: null,
    level: 4,
    atk: 1800,
    def: 1000,
    scale: null,
    linkVal: null,
    linkMarkers: [],
    rarity: "R",
    treatedAsIt: null,
    treatedAsEn: null,
    exportable: true,
  },
  owned: 2,
  limit: null,
  obtained: { id: 1, episode: 1, setCode: "LOB" },
  byHand: false,
});

let calls: Call[];

beforeEach(() => {
  calls = mockBackend({
    decks_list: () => [
      {
        id: 7,
        name: "Drago Bianco",
        coverCardId: 1,
        main: 3,
        extra: 0,
        side: 0,
        updatedAt: 1,
        valid: false,
      },
    ],
    deck_open: () => view,
    deck_cards: ({ ids }) => (ids as number[]).map((id) => deckCard(id)),
    deck_save: () => ({ valid: false, issues: [] }),
    card_detail: ({ id }) => owned(id as number),
    search: () => ({ hits: [], copies: 0, micros: 1 }),
    search_facets: () => ({ monsterRaces: [], spellTrapTypes: [], archetypes: [], imports: [] }),
    cards_lookup: () => [],
  });
});

afterEach(() => {
  cleanup();
  clearMocks();
  useSearchStore.setState({ selected: null });
  useCardViewer.getState().close();
  useDeckStore.setState({
    deckId: null,
    list: null,
    sections: emptySections(),
    cards: {},
    past: [],
    future: [],
  });
});

const saves = () => calls.filter((call) => call.cmd === "deck_save");

it("opens the latest deck with its counters and validity", async () => {
  render(<DeckBuilder />);
  expect(await screen.findByText("Main sotto le 40 carte")).toBeDefined();
  expect(screen.getByRole("button", { name: "Scegli il deck" }).textContent).toContain(
    "Drago Bianco",
  );
  expect(screen.getAllByRole("button", { name: "Drago Bianco Occhi Blu" })).toHaveLength(2);
});

it("adds the selected card from the detail panel and saves the deck", async () => {
  render(<DeckBuilder />);
  await screen.findByText("Main sotto le 40 carte");
  act(() => useSearchStore.getState().select(3));
  const add = await screen.findByRole("button", { name: "Aggiungi" });
  await waitFor(() => expect(add).toHaveProperty("disabled", false));
  fireEvent.click(add);
  await waitFor(() => expect(saves()).toHaveLength(1));
  expect(saves()[0]?.args.sections).toEqual({ main: [1, 1, 2, 3], extra: [], side: [] });
});

it("shows the picked card large among the cards of its deck section", async () => {
  render(<DeckBuilder />);
  await screen.findByText("Main sotto le 40 carte");
  act(() => useSearchStore.getState().select(2, "main"));
  fireEvent.click(await screen.findByRole("button", { name: "Mostra «Carta 2» in grande" }));
  expect(useCardViewer.getState().viewing).toEqual({ ids: [1, 2], index: 1 });
});

it("removes a copy with a right click, as in MDPro3, and brings it back with Ctrl+Z", async () => {
  render(<DeckBuilder />);
  const [first] = await screen.findAllByRole("button", { name: "Drago Bianco Occhi Blu" });
  if (!first) throw new Error("missing card");
  fireEvent.click(first);
  fireEvent.doubleClick(first);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(saves()).toHaveLength(0);
  fireEvent.contextMenu(first);
  await waitFor(() => expect(saves()).toHaveLength(1));
  expect(saves()[0]?.args.sections).toEqual({ main: [1, 2], extra: [], side: [] });
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
  await waitFor(() => expect(saves()).toHaveLength(2));
  expect(saves()[1]?.args.sections).toEqual({ main: [1, 1, 2], extra: [], side: [] });
});

it("shows a card with the middle click, like the left one, and moves it to the Side and back with S", async () => {
  render(<DeckBuilder />);
  const [card] = await screen.findAllByRole("button", { name: "Carta 2" });
  if (!card) throw new Error("missing card");
  fireEvent.mouseDown(card, { button: 1 });
  expect(useSearchStore.getState().selected).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(saves()).toHaveLength(0);

  fireEvent.keyDown(window, { key: "s" });
  await waitFor(() => expect(saves()).toHaveLength(1));
  expect(saves()[0]?.args.sections).toEqual({ main: [1, 1], extra: [], side: [2] });

  const [inSide] = within(sideZone()).getAllByRole("button", { name: "Carta 2" });
  if (!inSide) throw new Error("missing side card");
  fireEvent.click(inSide);
  fireEvent.keyDown(window, { key: "s" });
  await waitFor(() => expect(saves()).toHaveLength(2));
  expect(saves()[1]?.args.sections).toEqual({ main: [1, 1, 2], extra: [], side: [] });
});

const sideZone = () => {
  const zone = document.querySelector<HTMLElement>('[data-drop-section="side"]');
  if (!zone) throw new Error("missing side zone");
  return zone;
};

it("moves the clicked copy with the Side button, which then sends it back to Main", async () => {
  render(<DeckBuilder />);
  await screen.findByText("Main sotto le 40 carte");
  act(() => useSearchStore.getState().select(2, "main"));
  const side = await screen.findByRole("button", { name: "Side" });
  await waitFor(() => expect(side).toHaveProperty("disabled", false));
  fireEvent.click(side);
  await waitFor(() => expect(saves()).toHaveLength(1));
  expect(saves()[0]?.args.sections).toEqual({ main: [1, 1], extra: [], side: [2] });
  const back = await screen.findByRole("button", { name: "Main" });
  fireEvent.click(back);
  await waitFor(() => expect(saves()).toHaveLength(2));
  expect(saves()[1]?.args.sections).toEqual({ main: [1, 1, 2], extra: [], side: [] });
});
