import { describe, expect, it } from "vitest";
import { i18n } from "../../shared/i18n";
import { activeChips } from "./chips";
import { emptyQuery } from "./searchStore";

describe("activeChips", () => {
  it("lists every active filter with a patch that removes just that value", () => {
    const query = {
      ...emptyQuery(),
      attributes: ["DARK", "LIGHT"],
      limits: [1],
      atk: { min: 1500, max: null },
      onlyNew: true,
      text: "drago",
    };
    const chips = activeChips(query, i18n.t, []);
    expect(chips.map((c) => c.label)).toEqual([
      "OSCURITÀ",
      "LUCE",
      "Limitata",
      "ATK ≥ 1500",
      "Solo nuove",
    ]);
    expect(chips[0]?.patch).toEqual({ attributes: ["LIGHT"] });
    expect(chips[3]?.patch).toEqual({ atk: { min: null, max: null } });
  });

  it("names imports by episode and set", () => {
    const chips = activeChips({ ...emptyQuery(), imports: [7] }, i18n.t, [
      { id: 7, episode: 2, setCode: "MRD" },
    ]);
    expect(chips[0]?.label).toBe("Ep. 2 · MRD");
  });
});
