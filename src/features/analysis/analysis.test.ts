import { expect, it } from "vitest";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { Cards } from "../decks/deckRules";
import { atLeast } from "./probability";
import { deckStats } from "./stats";
import { shuffle } from "./testHand";

it("computes the chance of opening with a card like a hypergeometric table", () => {
  expect(atLeast(40, 1, 5)).toBeCloseTo(0.125, 4);
  expect(atLeast(40, 3, 5)).toBeCloseTo(0.3376, 4);
  expect(atLeast(40, 3, 6)).toBeCloseTo(0.3943, 4);
  expect(atLeast(40, 3, 5, 2)).toBeCloseTo(0.0364, 4);
  expect(atLeast(40, 0, 5)).toBe(0);
  expect(atLeast(5, 5, 6)).toBe(1);
});

const card = (id: number, extra: Partial<DeckCard>): DeckCard => ({
  id,
  nameIt: null,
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

it("counts composition, levels, tributes and kinds", () => {
  const cards: Cards = {
    1: card(1, {}),
    2: card(2, { level: 7, attribute: "DARK", race: "Dragon" }),
    3: card(3, { level: 8, frameType: "ritual" }),
    4: card(4, { category: "spell", level: null, attribute: null, race: "Quick-Play" }),
    5: card(5, { category: "trap", level: null, attribute: null, race: "Counter" }),
    6: card(6, { frameType: "xyz_pendulum", extraDeck: true }),
  };
  const stats = deckStats({ main: [1, 1, 2, 3, 4, 5, 99], extra: [6], side: [2] }, cards);
  expect(stats.composition).toEqual({ monster: 4, spell: 1, trap: 1 });
  expect(stats.levels).toEqual([0, 0, 0, 2, 0, 0, 1, 1]);
  expect(stats.tributes).toEqual({ none: 2, one: 0, two: 1 });
  expect(stats.attributes).toEqual([
    ["EARTH", 3],
    ["DARK", 1],
  ]);
  expect(stats.spells).toEqual([["Quick-Play", 1]]);
  expect(stats.extra).toEqual([["xyz", 1]]);
});

it("shuffles without losing or adding cards", () => {
  const deck = Array.from({ length: 40 }, (_, i) => i);
  const shuffled = shuffle(deck);
  expect([...shuffled].sort((a, b) => a - b)).toEqual(deck);
  expect(deck).toEqual(Array.from({ length: 40 }, (_, i) => i));
});
