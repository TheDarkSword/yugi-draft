import { describe, expect, it } from "vitest";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { Sections } from "../../shared/bindings/Sections";
import {
  type Cards,
  lastSlotOf,
  mainCounts,
  sideMove,
  slotProblems,
  slotToRemove,
  sortIds,
  usage,
  whyNot,
  withCard,
  withoutSlot,
} from "./deckRules";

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
  owned: 3,
  max: 3,
  limit: null,
  extraDeck: false,
  exportable: true,
  ...extra,
});

const index = (...list: DeckCard[]): Cards => Object.fromEntries(list.map((c) => [c.id, c]));
const deck = (main: number[], extra: number[] = [], side: number[] = []): Sections => ({
  main,
  extra,
  side,
});

describe("whyNot", () => {
  const harpie = deckCard(1, { nameIt: "Lady Arpia" });
  const harpieOne = deckCard(2, { duelCode: 1, nameIt: "Lady Arpia 1" });
  const pot = deckCard(3, { limit: 1, max: 1, category: "spell" });
  const single = deckCard(4, { owned: 1 });
  const banned = deckCard(5, { limit: 0, max: 0 });
  const unowned = deckCard(6, { owned: 0 });
  const cards = index(harpie, harpieOne, pot, single, banned, unowned);

  it("explains each limit in the order the mockup shows them", () => {
    expect(whyNot(deck([]), cards, unowned, "main")).toEqual({ kind: "notOwned" });
    expect(whyNot(deck([]), cards, banned, "main")).toEqual({ kind: "banned" });
    expect(whyNot(deck([3]), cards, pot, "main")).toEqual({ kind: "limited", limit: 1 });
    expect(whyNot(deck([4]), cards, single, "side")).toEqual({ kind: "allUsed", owned: 1 });
    expect(whyNot(deck([1, 1], [], [1]), cards, harpie, "main")).toEqual({ kind: "maxCopies" });
    expect(whyNot(deck([1, 2], [], [2]), cards, harpie, "main")).toEqual({
      kind: "treatedAs",
      max: 3,
    });
    expect(whyNot(deck([1]), cards, harpie, "main")).toBeNull();
  });

  it("stops at the size of each section", () => {
    const filler = Array.from({ length: 15 }, (_, i) => 100 + i);
    const many = index(...filler.map((id) => deckCard(id)), harpie);
    expect(whyNot(deck([], [], filler), many, harpie, "side")).toEqual({
      kind: "full",
      section: "side",
    });
  });
});

it("sorts by kind, then by level and ATK from the highest, then by name", () => {
  const cards = index(
    deckCard(1, { kindOrder: 1, level: 4, atk: 1800, nameIt: "Zeta" }),
    deckCard(2, { kindOrder: 1, level: 8 }),
    deckCard(3, { category: "trap", kindOrder: 40, level: null, atk: null }),
    deckCard(4, { category: "spell", kindOrder: 31, level: null, atk: null }),
    deckCard(5, { kindOrder: 1, level: 4, atk: 1800, nameIt: "Àlfa" }),
    deckCard(6, { kindOrder: 0, level: 3 }),
    deckCard(7, { kindOrder: 1, level: 4, atk: 1900 }),
    deckCard(8, { category: "spell", kindOrder: 30, level: null, atk: null }),
    deckCard(9, { extraDeck: true, kindOrder: 5, level: 4 }),
    deckCard(10, { extraDeck: true, kindOrder: 2, level: 6 }),
    deckCard(11, { extraDeck: true, kindOrder: 20, level: 2 }),
  );
  expect(sortIds([1, 3, 4, 2, 5, 6, 7, 8], cards, "it")).toEqual([6, 2, 7, 5, 1, 8, 4, 3]);
  expect(sortIds([11, 9, 10], cards, "it")).toEqual([10, 9, 11]);
});

it("adds sorted, removes one slot and finds the last copy", () => {
  const cards = index(deckCard(1, { level: 3 }), deckCard(2, { level: 7 }));
  const added = withCard(deck([1]), "main", 2, cards, "it");
  expect(added.main).toEqual([2, 1]);
  expect(withoutSlot(deck([1, 2, 1]), { section: "main", index: 1 }).main).toEqual([1, 1]);
  expect(lastSlotOf(deck([1, 1], [], [1]), 1)).toEqual({ section: "side", index: 0 });
  expect(lastSlotOf(deck([2]), 1)).toBeNull();
  expect(usage(deck([1, 1], [], [2])).get(1)).toBe(2);
});

it("lets forbidden cards in when the banlist is only shown, still marking them", () => {
  const cards = index(deckCard(1, { max: 3, limit: 0 }), deckCard(2, { max: 3, limit: 1 }));
  expect(whyNot(deck([]), cards, cards[1] as DeckCard, "main")).toBeNull();
  expect(whyNot(deck([2, 2]), cards, cards[2] as DeckCard, "main")).toBeNull();
  expect(whyNot(deck([2, 2, 2]), cards, cards[2] as DeckCard, "main")).toEqual({
    kind: "maxCopies",
  });
  expect(slotProblems(deck([1, 2, 2]), cards).main).toEqual(["over", null, "over"]);
});

it("marks copies that are not owned or over the limit of their name", () => {
  const cards = index(
    deckCard(1, { owned: 1 }),
    deckCard(2, { duelCode: 1, owned: 3 }),
    deckCard(3, { max: 1, limit: 1 }),
  );
  const problems = slotProblems(deck([1, 1, 2, 3, 3], [], [99]), cards);
  expect(problems.main).toEqual([null, "missing", null, null, "over"]);
  expect(problems.side).toEqual(["missing"]);
  expect(mainCounts(deck([1, 3]), cards)).toEqual({ monster: 2, spell: 0, trap: 0 });
});

it("moves a copy between Main/Extra and Side instead of adding one", () => {
  const sections = deck([1, 1, 2], [3], [1, 4]);
  expect(sideMove(sections, 1, "main")).toEqual({
    kind: "toSide",
    slot: { section: "main", index: 1 },
  });
  expect(sideMove(sections, 1, null)).toEqual({
    kind: "toSide",
    slot: { section: "main", index: 1 },
  });
  expect(sideMove(sections, 1, "side")).toEqual({
    kind: "toDeck",
    slot: { section: "side", index: 0 },
  });
  expect(sideMove(sections, 4, null)).toEqual({
    kind: "toDeck",
    slot: { section: "side", index: 1 },
  });
  expect(sideMove(sections, 3, "extra")).toEqual({
    kind: "toSide",
    slot: { section: "extra", index: 0 },
  });
  expect(sideMove(sections, 9, null)).toEqual({ kind: "addSide" });
  expect(slotToRemove(sections, 1, "main")).toEqual({ section: "main", index: 1 });
  expect(slotToRemove(sections, 1, null)).toEqual({ section: "side", index: 0 });
});
