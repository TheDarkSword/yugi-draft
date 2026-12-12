import type { KeyboardEvent } from "react";
import { expect, it } from "vitest";
import { arrowTarget } from "./gridKeys";

function keyOn(index: number | null, key: string) {
  const card = document.createElement("button");
  if (index !== null) card.dataset.index = String(index);
  let prevented = false;
  const event = {
    key,
    target: card,
    preventDefault: () => {
      prevented = true;
    },
  } as unknown as KeyboardEvent;
  return { event, prevented: () => prevented };
}

it("moves by one card sideways and by a row up and down, staying inside the grid", () => {
  expect(arrowTarget(keyOn(6, "ArrowRight").event, 5, 12)).toBe(7);
  expect(arrowTarget(keyOn(6, "ArrowLeft").event, 5, 12)).toBe(5);
  expect(arrowTarget(keyOn(6, "ArrowDown").event, 5, 12)).toBe(11);
  expect(arrowTarget(keyOn(9, "ArrowDown").event, 5, 12)).toBe(11);
  expect(arrowTarget(keyOn(2, "ArrowUp").event, 5, 12)).toBe(0);
  const other = keyOn(6, "Enter");
  expect(arrowTarget(other.event, 5, 12)).toBeNull();
  expect(other.prevented()).toBe(false);
  expect(arrowTarget(keyOn(null, "ArrowRight").event, 5, 12)).toBeNull();
});
