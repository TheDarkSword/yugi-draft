import { expect, it } from "vitest";
import { card } from "../../test/backend";
import { sortByRarityThenName } from "./sortCards";

it("orders by rarity, then by the name in the interface language", () => {
  const cards = [
    card(1, { rarity: "N", nameIt: "Zombi Ruggente", nameEn: "Armored Zombie" }),
    card(2, { rarity: "UR", nameIt: "Mago Nero", nameEn: "Dark Magician" }),
    card(3, { rarity: "N", nameIt: "Ácqua Sorgente", nameEn: "Zone Eater" }),
    card(4, { rarity: "R", nameIt: null, nameEn: "Basic Insect" }),
  ];
  expect(sortByRarityThenName(cards, "it").map((c) => c.id)).toEqual([2, 4, 3, 1]);
  expect(sortByRarityThenName(cards, "en").map((c) => c.id)).toEqual([2, 4, 1, 3]);
});
