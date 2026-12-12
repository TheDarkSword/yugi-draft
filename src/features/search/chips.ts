import type { TFunction } from "i18next";
import type { ImportOption } from "../../shared/bindings/ImportOption";
import type { Query } from "../../shared/bindings/Query";
import type { Range } from "../../shared/bindings/Range";
import { emptyQuery, type ListKey } from "./searchStore";

export type Chip = { id: string; label: string; patch: Partial<Query> };

const listKeys: ListKey[] = [
  "categories",
  "monsterTypes",
  "abilities",
  "attributes",
  "races",
  "spellTrapTypes",
  "rarities",
  "limits",
  "archetypes",
  "imports",
];

export function valueLabel(
  key: ListKey,
  value: string | number,
  t: TFunction,
  imports: ImportOption[] = [],
) {
  switch (key) {
    case "attributes":
      return t(`values.attribute.${value}`, { defaultValue: String(value) });
    case "races":
      return t(`values.race.${value}`, { defaultValue: String(value) });
    case "spellTrapTypes":
      return t(`values.spellTrap.${value}`, { defaultValue: String(value) });
    case "limits":
      return t(`search.limit.${value}`);
    case "archetypes":
    case "rarities":
      return String(value);
    case "imports": {
      const option = imports.find((i) => i.id === value);
      return option
        ? t("search.importOption", { episode: option.episode, set: option.setCode ?? "" })
        : String(value);
    }
    default:
      return t(`search.${key}.${value}`);
  }
}

function rangeLabel(name: string, range: Range) {
  if (range.min !== null && range.max !== null) return `${name} ${range.min}–${range.max}`;
  if (range.min !== null) return `${name} ≥ ${range.min}`;
  if (range.max !== null) return `${name} ≤ ${range.max}`;
  return null;
}

/** One removable label per active filter value; search text, sort and the format switch are not filters. */
export function activeChips(query: Query, t: TFunction, imports: ImportOption[] = []): Chip[] {
  const chips: Chip[] = [];
  for (const key of listKeys) {
    const values = query[key] as (string | number)[];
    for (const value of values) {
      chips.push({
        id: `${key}:${value}`,
        label: valueLabel(key, value, t, imports),
        patch: { [key]: values.filter((v) => v !== value) },
      });
    }
  }
  const empty = emptyQuery();
  for (const key of ["level", "atk", "def", "owned"] as const) {
    const label = rangeLabel(t(`search.range.${key}`), query[key]);
    if (label) chips.push({ id: key, label, patch: { [key]: empty[key] } });
  }
  if (query.inEffect)
    chips.push({ id: "inEffect", label: t("search.inEffectChip"), patch: { inEffect: false } });
  if (query.onlyNew)
    chips.push({ id: "onlyNew", label: t("search.onlyNew"), patch: { onlyNew: false } });
  return chips;
}
