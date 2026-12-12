import { describe, expect, it } from "vitest";
import { pauseBefore } from "./typing";

describe("typing pauses", () => {
  const text = "Ciao! Pronto: via. Vai, ora… Yugi-Draft 3.5?";

  it("holds a moment after the end of a phrase", () => {
    expect(pauseBefore(text, text.indexOf("!") + 1)).toBe(120);
    expect(pauseBefore(text, text.indexOf(":") + 1)).toBe(70);
    expect(pauseBefore(text, text.indexOf("…") + 1)).toBe(180);
  });

  it("never holds after commas, inside words or numbers, or at the end", () => {
    expect(pauseBefore(text, text.indexOf(",") + 1)).toBeUndefined();
    expect(pauseBefore(text, text.indexOf("-") + 1)).toBeUndefined();
    expect(pauseBefore(text, text.indexOf("3.") + 2)).toBeUndefined();
    expect(pauseBefore(text, text.length)).toBeUndefined();
  });
});
