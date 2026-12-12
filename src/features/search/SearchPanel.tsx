import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { Range } from "../../shared/bindings/Range";
import type { SearchFacets } from "../../shared/bindings/SearchFacets";
import type { SortKey } from "../../shared/bindings/SortKey";
import { useAsync } from "../../shared/hooks/useAsync";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { activeChips, valueLabel } from "./chips";
import { SearchGrid } from "./SearchGrid";
import styles from "./search.module.css";
import { type ListKey, type ListValue, useSearchStore } from "./searchStore";

const sortKeys: SortKey[] = [
  "default",
  "name",
  "atk",
  "def",
  "level",
  "rarity",
  "obtained",
  "quantity",
];

type Group<K extends ListKey> = { key: K; values: ListValue<K>[] };

function groups(facets: SearchFacets | undefined) {
  return [
    { key: "categories", values: ["monster", "spell", "trap"] },
    {
      key: "monsterTypes",
      values: ["normal", "effect", "ritual", "fusion", "synchro", "xyz", "pendulum", "link"],
    },
    { key: "abilities", values: ["tuner", "flip", "gemini", "spirit", "toon", "union"] },
    { key: "attributes", values: ["LIGHT", "DARK", "EARTH", "WATER", "FIRE", "WIND", "DIVINE"] },
    { key: "races", values: facets?.monsterRaces ?? [] },
    { key: "spellTrapTypes", values: facets?.spellTrapTypes ?? [] },
    { key: "rarities", values: ["N", "R", "SR", "UR"] },
    { key: "limits", values: [0, 1, 2, 3] },
    { key: "imports", values: facets?.imports.map((i) => i.id) ?? [] },
  ] as Group<ListKey>[];
}

export function SearchPanel() {
  const { t, i18n } = useTranslation();
  const { query, result, error, selected, update, clearFilters, select, refresh } =
    useSearchStore();
  const facets = useAsync(() => commands.searchFacets(), []);
  const [open, setOpen] = useState(false);
  const language = i18n.language === "en" ? "en" : "it";

  useEffect(() => {
    if (query.language !== language) update({ language });
    else refresh();
  }, [language, query.language, update, refresh]);

  const imports = facets.data?.imports ?? [];
  const chips = activeChips(query, t, imports);
  const hits = result?.hits ?? [];

  return (
    <section className={styles.panel} aria-label={t("search.title")}>
      <div className={styles.searchRow}>
        <input
          className={styles.text}
          type="search"
          placeholder={t("search.placeholder")}
          aria-label={t("search.placeholder")}
          value={query.text}
          onChange={(event) => update({ text: event.target.value })}
        />
        <Button
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          variant={open ? "primary" : "secondary"}
        >
          {chips.length > 0
            ? t("search.filtersCount", { count: chips.length })
            : t("search.filters")}
        </Button>
      </div>
      <div className={styles.options}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={query.inEffect}
            onChange={(event) => update({ inEffect: event.target.checked })}
          />
          {t("search.inEffect")}
        </label>
        <label className={styles.sort}>
          <span>{t("search.sortLabel")}</span>
          <select
            value={query.sort}
            onChange={(event) => update({ sort: event.target.value as SortKey })}
          >
            {sortKeys.map((key) => (
              <option key={key} value={key}>
                {t(`search.sort.${key}`)}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="ghost"
          aria-label={query.descending ? t("search.descending") : t("search.ascending")}
          onClick={() => update({ descending: !query.descending })}
        >
          {query.descending ? "↓" : "↑"}
        </Button>
        <button
          type="button"
          role="switch"
          aria-checked={query.wholeFormat}
          className={styles.switch}
          onClick={() => update({ wholeFormat: !query.wholeFormat })}
        >
          <span className={styles.track} />
          {t("search.wholeFormat")}
        </button>
      </div>

      {open ? (
        <Filters facets={facets.data} onClose={() => setOpen(false)} total={hits.length} />
      ) : (
        <>
          {chips.length > 0 && (
            <div className={styles.chips}>
              {chips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className={styles.chip}
                  data-on="true"
                  aria-label={t("search.removeChip", { label: chip.label })}
                  onClick={() => update(chip.patch)}
                >
                  {chip.label} ×
                </button>
              ))}
              <Button variant="ghost" onClick={clearFilters}>
                {t("search.clear")}
              </Button>
            </div>
          )}
          <p className={styles.count}>
            {t("search.count", { count: hits.length, copies: result?.copies ?? 0 })}
          </p>
          <ErrorMessage error={error} />
          <SearchGrid hits={hits} selected={selected} onSelect={select} />
        </>
      )}
      {open && <ErrorMessage error={error} />}
    </section>
  );
}

function Filters({
  facets,
  onClose,
  total,
}: {
  facets: SearchFacets | undefined;
  onClose: () => void;
  total: number;
}) {
  const { t } = useTranslation();
  const { query, update, toggle, clearFilters } = useSearchStore();
  const imports = facets?.imports ?? [];

  return (
    <div className={styles.filters}>
      {groups(facets).map(
        (group) =>
          group.values.length > 0 && (
            <fieldset key={group.key} className={styles.group}>
              <legend>{t(`search.groups.${group.key}`)}</legend>
              <div className={styles.chipList}>
                {group.values.map((value) => {
                  const on = (query[group.key] as (string | number)[]).includes(value);
                  return (
                    <button
                      key={String(value)}
                      type="button"
                      className={styles.chip}
                      data-on={on}
                      aria-pressed={on}
                      onClick={() => toggle(group.key, value)}
                    >
                      {valueLabel(group.key, value, t, imports)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ),
      )}
      <fieldset className={styles.group}>
        <legend>{t("search.groups.other")}</legend>
        <div className={styles.chipList}>
          <button
            type="button"
            className={styles.chip}
            data-on={query.onlyNew}
            aria-pressed={query.onlyNew}
            onClick={() => update({ onlyNew: !query.onlyNew })}
          >
            {t("search.onlyNew")}
          </button>
        </div>
        <ArchetypeField archetypes={facets?.archetypes ?? []} />
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t("search.groups.ranges")}</legend>
        <div className={styles.ranges}>
          {(["level", "atk", "def", "owned"] as const).map((key) => (
            <RangeField
              key={key}
              label={t(`search.range.${key}`)}
              value={query[key]}
              onChange={(range) => update({ [key]: range })}
            />
          ))}
        </div>
      </fieldset>
      <div className={styles.filterActions}>
        <Button onClick={clearFilters}>{t("search.clear")}</Button>
        <Button variant="primary" onClick={onClose}>
          {t("search.show", { count: total })}
        </Button>
      </div>
    </div>
  );
}

function ArchetypeField({ archetypes }: { archetypes: string[] }) {
  const { t } = useTranslation();
  const { query, toggle } = useSearchStore();
  const [text, setText] = useState("");
  const add = () => {
    const match = archetypes.find((a) => a.toLowerCase() === text.trim().toLowerCase());
    if (match && !query.archetypes.includes(match)) toggle("archetypes", match);
    setText("");
  };
  return (
    <div className={styles.archetype}>
      <input
        list="archetypes"
        placeholder={t("search.archetype")}
        aria-label={t("search.archetype")}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") add();
        }}
      />
      <datalist id="archetypes">
        {archetypes.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <Button onClick={add} disabled={!text.trim()}>
        {t("search.add")}
      </Button>
    </div>
  );
}

function RangeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Range;
  onChange: (range: Range) => void;
}) {
  const parse = (text: string) =>
    text.trim() === "" || Number.isNaN(Number(text)) ? null : Math.trunc(Number(text));
  return (
    <div className={styles.range}>
      <span>{label}</span>
      <input
        inputMode="numeric"
        aria-label={`${label} min`}
        placeholder="min"
        value={value.min ?? ""}
        onChange={(event) => onChange({ ...value, min: parse(event.target.value) })}
      />
      <input
        inputMode="numeric"
        aria-label={`${label} max`}
        placeholder="max"
        value={value.max ?? ""}
        onChange={(event) => onChange({ ...value, max: parse(event.target.value) })}
      />
    </div>
  );
}
