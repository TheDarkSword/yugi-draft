import type { CardEntry } from "../../shared/bindings/CardEntry";
import type { Rarity } from "../../shared/bindings/Rarity";
import { cardName } from "./cardName";

const rank: Record<Rarity, number> = { UR: 0, SR: 1, R: 2, N: 3 };

/** Rarest first; same rarity in alphabetical order of the name shown in `language`. */
export function sortByRarityThenName(cards: CardEntry[], language: string): CardEntry[] {
  const collator = new Intl.Collator(language === "en" ? "en" : "it", { sensitivity: "base" });
  return [...cards].sort(
    (a, b) =>
      rank[a.rarity ?? "N"] - rank[b.rarity ?? "N"] ||
      collator.compare(cardName(a, language), cardName(b, language)),
  );
}
