import type { DraftRules } from "../../shared/bindings/DraftRules";

export type Expected = { n: number; r: number; sr: number; ur: number };

const KEYS = ["n", "r", "sr", "ur"] as const;

/**
 * How many cards of each rarity a Draft with these rules gives on average, the UR limit included.
 * A cube with no cards left of a rarity moves those picks to another one, which this leaves out.
 */
export function expectedRarities(rules: DraftRules): Expected | null {
  const { weights } = rules;
  const total = KEYS.reduce((sum, key) => sum + weights[key], 0);
  const rest = total - weights.ur;
  const limit = rules.urLimit ?? Number.POSITIVE_INFINITY;
  if (total <= 0 || (rest <= 0 && Number.isFinite(limit))) return null;
  const expected: Expected = { n: 0, r: 0, sr: 0, ur: 0 };
  let byUrs = new Map<number, number>([[0, 1]]);
  for (let pick = 0; pick < rules.mainPicks + rules.extraPicks; pick++) {
    const next = new Map<number, number>();
    for (const [urs, chance] of byUrs) {
      const capped = urs >= limit;
      for (const key of KEYS) {
        const weight = capped && key === "ur" ? 0 : weights[key];
        if (weight === 0) continue;
        const share = (chance * weight) / (capped ? rest : total);
        expected[key] += share;
        const after = key === "ur" ? urs + 1 : urs;
        next.set(after, (next.get(after) ?? 0) + share);
      }
    }
    byUrs = next;
  }
  return expected;
}
