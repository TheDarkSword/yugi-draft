import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import { mockBackend } from "../../test/backend";
import { emptySections } from "../decks/deckRules";
import { useDeckStore } from "../decks/deckStore";
import { AnalysisScreen } from "./AnalysisScreen";
import { useOddsStore } from "./oddsStore";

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
  attribute: "EARTH",
  race: "Warrior",
  duelCode: id,
  owned: 3,
  max: 3,
  limit: null,
  extraDeck: false,
  exportable: true,
  ...extra,
});

beforeEach(() => {
  mockBackend({});
  localStorage.clear();
  useOddsStore.setState({ rows: {} });
  const fillers = Array.from({ length: 34 }, (_, i) => 100 + i);
  const cards = Object.fromEntries(
    [
      deckCard(1, { nameIt: "Mago Nero", level: 7, attribute: "DARK", race: "Spellcaster" }),
      deckCard(2, { nameIt: "Raigeki", category: "spell", level: null, race: "Normal" }),
      deckCard(3, { nameIt: "Specchio", category: "trap", level: null, race: "Normal" }),
      ...fillers.map((id) => deckCard(id)),
    ].map((card) => [card.id, card]),
  );
  useDeckStore.setState({
    deckId: 7,
    name: "Drago Bianco",
    sections: { main: [1, 1, 1, 2, 2, 3, ...fillers], extra: [], side: [] },
    cards,
  });
});

afterEach(() => {
  cleanup();
  clearMocks();
  useDeckStore.setState({ deckId: null, sections: emptySections(), cards: {} });
});

const hand = () =>
  within(screen.getByRole("region", { name: "PESCATA DI PROVA" })).getAllByRole("listitem");

it("draws five cards going first, six going second, and one more on request", () => {
  render(<AnalysisScreen />);
  expect(hand()).toHaveLength(5);
  expect(screen.getByText("In mano 5 · nel deck 35")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Vado secondo · 6 carte" }));
  expect(hand()).toHaveLength(6);
  fireEvent.click(screen.getByRole("button", { name: "Pesca una carta" }));
  expect(hand()).toHaveLength(7);
  fireEvent.click(screen.getByRole("button", { name: "Mescola e ripesca" }));
  expect(hand()).toHaveLength(6);
});

it("shows composition, levels and the odds of the default and added rows", () => {
  render(<AnalysisScreen />);
  expect(screen.getByText("COMPOSIZIONE DEL MAIN · 40 CARTE")).toBeDefined();
  expect(screen.getByText("Senza tributo 34 · 1 tributo 0 · 2 tributi 3")).toBeDefined();
  const bars = (name: string) =>
    within(screen.getByRole("region", { name }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);
  expect(bars("Tipi")).toEqual(["Guerriero34", "Incantatore3"]);
  expect(bars("Attributi")).toEqual(["TERRA34", "OSCURITÀ3"]);
  expect(bars("Magie")).toEqual(["Normale2"]);
  const trap = screen.getByRole("row", { name: /Almeno una Trappola/ });
  expect(
    within(trap)
      .getAllByRole("cell")
      .map((c) => c.textContent),
  ).toEqual(["1", "12,5%", "15,0%"]);

  fireEvent.click(screen.getByRole("button", { name: "+ Aggiungi carta o gruppo" }));
  fireEvent.click(screen.getByRole("button", { name: "Mago Nero ×3" }));
  fireEvent.click(screen.getByRole("button", { name: "Raigeki ×2" }));
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
  const group = screen.getByRole("row", { name: /Mago Nero o Raigeki/ });
  expect(
    within(group)
      .getAllByRole("cell")
      .map((c) => c.textContent),
  ).toEqual(["5", "50,7%", "57,7%"]);
  expect(useOddsStore.getState().load(7)).toEqual([{ cards: [1, 2], min: 1 }]);
});
