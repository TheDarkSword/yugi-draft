import { expect, test } from "vitest";
import english from "./en.json";
import italian from "./it.json";

const keys = (value: unknown, prefix = ""): string[] =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) =>
        keys(child, prefix ? `${prefix}.${key}` : key),
      )
    : [prefix];

test("every interface text exists in both Italian and English", () => {
  const it = keys(italian);
  const en = keys(english);
  expect(it.filter((key) => !en.includes(key))).toEqual([]);
  expect(en.filter((key) => !it.includes(key))).toEqual([]);
});
