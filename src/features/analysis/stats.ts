import type { Sections } from "../../shared/bindings/Sections";
import type { Cards } from "../decks/deckRules";

export type Count = [string, number];

export type DeckStats = {
  composition: { monster: number; spell: number; trap: number };
  /** Main Deck monsters per level, index 0 = level 1. */
  levels: number[];
  tributes: { none: number; one: number; two: number };
  attributes: Count[];
  races: Count[];
  spells: Count[];
  traps: Count[];
  extra: Count[];
};

const MIN_LEVELS = 8;

function tally(values: (string | null | undefined)[]): Count[] {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function deckStats(sections: Sections, cards: Cards): DeckStats {
  const main = sections.main.flatMap((id) => (cards[id] ? [cards[id]] : []));
  const monsters = main.filter((card) => card.category === "monster");
  const levels = Array.from(
    { length: Math.max(MIN_LEVELS, ...monsters.map((card) => card.level ?? 0)) },
    () => 0,
  );
  const tributes = { none: 0, one: 0, two: 0 };
  for (const card of monsters) {
    if (!card.level) continue;
    levels[card.level - 1] = (levels[card.level - 1] ?? 0) + 1;
    if (card.frameType.startsWith("ritual")) continue;
    if (card.level <= 4) tributes.none++;
    else if (card.level <= 6) tributes.one++;
    else tributes.two++;
  }
  const extra = sections.extra.flatMap((id) => (cards[id] ? [cards[id]] : []));
  return {
    composition: {
      monster: monsters.length,
      spell: main.filter((card) => card.category === "spell").length,
      trap: main.filter((card) => card.category === "trap").length,
    },
    levels,
    tributes,
    attributes: tally(monsters.map((card) => card.attribute)),
    races: tally(monsters.map((card) => card.race)),
    spells: tally(main.filter((card) => card.category === "spell").map((card) => card.race)),
    traps: tally(main.filter((card) => card.category === "trap").map((card) => card.race)),
    extra: tally(extra.map((card) => card.frameType.replace("_pendulum", ""))),
  };
}
