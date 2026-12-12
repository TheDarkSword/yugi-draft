import { describe, expect, it } from "vitest";
import { parseEmphasis, plainText } from "./markup";

describe("emphasis", () => {
  it("marks the names between double asterisks", () => {
    const segments = parseEmphasis("Choose **1** in its row, then **Next**.");
    expect(segments).toEqual([
      { text: "Choose ", strong: false },
      { text: "1", strong: true },
      { text: " in its row, then ", strong: false },
      { text: "Next", strong: true },
      { text: ".", strong: false },
    ]);
    expect(plainText(segments)).toBe("Choose 1 in its row, then Next.");
  });

  it("leaves plain text alone", () => {
    expect(parseEmphasis("Hello")).toEqual([{ text: "Hello", strong: false }]);
    expect(parseEmphasis("")).toEqual([]);
  });
});
