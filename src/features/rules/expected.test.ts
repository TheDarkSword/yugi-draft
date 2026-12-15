import { expect, it } from "vitest";
import type { DraftRules } from "../../shared/bindings/DraftRules";
import { expectedRarities } from "./expected";

const rules: DraftRules = {
  weights: { n: 35, r: 45, sr: 15, ur: 5 },
  urLimit: 5,
  mainPicks: 40,
  extraPicks: 15,
  highlander: false,
  offerSize: 3,
};

it("averages each rarity over the picks, moving the URs past the limit to the others", () => {
  const free = expectedRarities({ ...rules, urLimit: null });
  expect(free?.ur).toBeCloseTo(2.75, 5);
  expect(free?.n).toBeCloseTo(19.25, 5);

  const limited = expectedRarities(rules);
  if (!limited) throw new Error("no estimate");
  expect(limited.ur).toBeGreaterThan(2.6);
  expect(limited.ur).toBeLessThan(2.75);
  expect(limited.n + limited.r + limited.sr + limited.ur).toBeCloseTo(55, 5);
  expect(expectedRarities({ ...rules, urLimit: 0 })?.ur).toBe(0);
});

it("gives nothing for weights that cannot be drawn", () => {
  expect(expectedRarities({ ...rules, weights: { n: 0, r: 0, sr: 0, ur: 0 } })).toBeNull();
  expect(expectedRarities({ ...rules, weights: { n: 0, r: 0, sr: 0, ur: 100 } })).toBeNull();
});
