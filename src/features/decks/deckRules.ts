import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { Section } from "../../shared/bindings/Section";
import type { Sections } from "../../shared/bindings/Sections";
import { cardName } from "../cards/cardName";

export const MAIN_MIN = 40;
export const SECTION_MAX: Record<Section, number> = { main: 60, extra: 15, side: 15 };
export const sectionKeys: Section[] = ["main", "extra", "side"];

export type Cards = Record<number, DeckCard>;
export type Slot = { section: Section; index: number };
export type Blocked =
  | { kind: "notOwned" }
  | { kind: "banned" }
  | { kind: "limited"; limit: number }
  | { kind: "treatedAs"; max: number }
  | { kind: "maxCopies" }
  | { kind: "allUsed"; owned: number }
  | { kind: "full"; section: Section };
export type SlotProblem = "missing" | "over" | null;

export const emptySections = (): Sections => ({ main: [], extra: [], side: [] });

export function copiesOf(sections: Sections, id: number): number {
  let count = 0;
  for (const key of sectionKeys) for (const card of sections[key]) if (card === id) count++;
  return count;
}

export function usage(sections: Sections): Map<number, number> {
  const used = new Map<number, number>();
  for (const key of sectionKeys)
    for (const id of sections[key]) used.set(id, (used.get(id) ?? 0) + 1);
  return used;
}

function groupCopies(sections: Sections, cards: Cards, duelCode: number): number {
  let count = 0;
  for (const key of sectionKeys)
    for (const id of sections[key]) if (cards[id]?.duelCode === duelCode) count++;
  return count;
}

export function targetSection(card: DeckCard, side: boolean): Section {
  if (side) return "side";
  return card.extraDeck ? "extra" : "main";
}

/** Why one more copy cannot go into `section`, or `null` when it can. */
export function whyNot(
  sections: Sections,
  cards: Cards,
  card: DeckCard,
  section: Section,
): Blocked | null {
  if (card.owned === 0) return { kind: "notOwned" };
  if (card.max === 0) return { kind: "banned" };
  const used = copiesOf(sections, card.id);
  const group = groupCopies(sections, cards, card.duelCode);
  if (group >= card.max) {
    if (card.limit !== null && card.max === card.limit)
      return { kind: "limited", limit: card.limit };
    if (group > used) return { kind: "treatedAs", max: card.max };
    return { kind: "maxCopies" };
  }
  if (used >= card.owned) return { kind: "allUsed", owned: card.owned };
  if (sections[section].length >= SECTION_MAX[section]) return { kind: "full", section };
  return null;
}

const extraFrames = ["fusion", "synchro", "xyz", "link"];

function kindRank(card: DeckCard): number {
  if (card.category === "spell") return 2;
  if (card.category === "trap") return 3;
  return card.extraDeck ? 1 : 0;
}

function frameRank(card: DeckCard): number {
  return extraFrames.indexOf(card.frameType.replace("_pendulum", ""));
}

/** Monsters by level, then Spells, then Traps; Extra Deck monsters by summoning type first. */
export function sortIds(ids: number[], cards: Cards, language: string): number[] {
  const collator = new Intl.Collator(language === "en" ? "en" : "it", { sensitivity: "base" });
  return [...ids].sort((a, b) => {
    const x = cards[a];
    const y = cards[b];
    if (!x || !y) return (x ? -1 : 0) + (y ? 1 : 0) || a - b;
    return (
      kindRank(x) - kindRank(y) ||
      frameRank(x) - frameRank(y) ||
      (y.level ?? 0) - (x.level ?? 0) ||
      collator.compare(cardName(x, language), cardName(y, language)) ||
      a - b
    );
  });
}

export function withCard(
  sections: Sections,
  section: Section,
  id: number,
  cards: Cards,
  language: string,
): Sections {
  return { ...sections, [section]: sortIds([...sections[section], id], cards, language) };
}

export function withoutSlot(sections: Sections, { section, index }: Slot): Sections {
  return { ...sections, [section]: sections[section].filter((_, i) => i !== index) };
}

export function lastSlotOf(sections: Sections, id: number): Slot | null {
  for (const section of ["side", "extra", "main"] as const) {
    const index = sections[section].lastIndexOf(id);
    if (index >= 0) return { section, index };
  }
  return null;
}

export type SideMove =
  | { kind: "toDeck"; slot: Slot }
  | { kind: "toSide"; slot: Slot }
  | { kind: "addSide" };

/**
 * What the Side button does for a card: a copy clicked in the Side, or found only there, goes back
 * to Main/Extra; a copy in Main/Extra moves to the Side; a card not in the deck is added to the Side.
 */
export function sideMove(sections: Sections, id: number, from: Section | null): SideMove {
  const sideIndex = sections.side.lastIndexOf(id);
  const extraIndex = sections.extra.lastIndexOf(id);
  const mainIndex = sections.main.lastIndexOf(id);
  const deckSlot: Slot | null =
    from === "extra" && extraIndex >= 0
      ? { section: "extra", index: extraIndex }
      : mainIndex >= 0
        ? { section: "main", index: mainIndex }
        : extraIndex >= 0
          ? { section: "extra", index: extraIndex }
          : null;
  if (sideIndex >= 0 && (from === "side" || !deckSlot))
    return { kind: "toDeck", slot: { section: "side", index: sideIndex } };
  if (deckSlot) return { kind: "toSide", slot: deckSlot };
  return { kind: "addSide" };
}

/** The copy to remove: one in the section it was clicked in, otherwise the last one. */
export function slotToRemove(sections: Sections, id: number, from: Section | null): Slot | null {
  if (from) {
    const index = sections[from].lastIndexOf(id);
    if (index >= 0) return { section: from, index };
  }
  return lastSlotOf(sections, id);
}

/** Copies past the owned ones are missing; copies past the limit of their name are over. */
export function slotProblems(sections: Sections, cards: Cards): Record<Section, SlotProblem[]> {
  const seen = new Map<number, number>();
  const seenGroup = new Map<number, number>();
  const result = { main: [], extra: [], side: [] } as Record<Section, SlotProblem[]>;
  for (const key of sectionKeys) {
    for (const id of sections[key]) {
      const card = cards[id];
      const copies = (seen.get(id) ?? 0) + 1;
      seen.set(id, copies);
      if (!card) {
        result[key].push("missing");
        continue;
      }
      const group = (seenGroup.get(card.duelCode) ?? 0) + 1;
      seenGroup.set(card.duelCode, group);
      result[key].push(copies > card.owned ? "missing" : group > card.max ? "over" : null);
    }
  }
  return result;
}

export function mainCounts(sections: Sections, cards: Cards) {
  const counts = { monster: 0, spell: 0, trap: 0 };
  for (const id of sections.main) {
    const card = cards[id];
    if (card) counts[card.category]++;
  }
  return counts;
}

export function sameSections(a: Sections, b: Sections): boolean {
  return sectionKeys.every(
    (key) => a[key].length === b[key].length && a[key].every((id, i) => b[key][i] === id),
  );
}
