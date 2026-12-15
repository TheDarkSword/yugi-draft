import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDraftProfile } from "../../app/profileKind";
import { commands } from "../../shared/api/commands";
import type { Range } from "../../shared/bindings/Range";
import type { SearchFacets } from "../../shared/bindings/SearchFacets";
import type { SortKey } from "../../shared/bindings/SortKey";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { Combobox } from "../../shared/ui/Combobox";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Select } from "../../shared/ui/Select";
import { TextField } from "../../shared/ui/TextField";
import { SEARCH_INPUT_ID } from "../decks/useDeckShortcuts";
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

function groups(facets: SearchFacets | undefined, draft: boolean) {
  const all = [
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
  return draft ? all.filter((group) => group.key !== "imports") : all;
}

export function SearchPanel() {
  const { t } = useTranslation();
  const draft = useDraftProfile();
  const { query, result, error, selected, update, clearFilters, select, refresh } =
    useSearchStore();
  const facets = useAsync(() => commands.searchFacets(), []);
  const [open, setOpen] = useState(false);
  const language = useCardLanguage();

  useEffect(() => {
    if (query.language !== language) update({ language });
    else refresh();
  }, [language, query.language, update, refresh]);

  const imports = facets.data?.imports ?? [];
  const chips = activeChips(query, t, imports);
  const hits = result?.hits ?? [];

  return (
    <section className={styles.panel} aria-label={t("search.title")} data-tutorial="search">
      <div className={styles.searchRow}>
        <TextField
          id={SEARCH_INPUT_ID}
          className={styles.text}
          icon={
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
          }
          placeholder={query.inEffect ? t("search.placeholderEffect") : t("search.placeholder")}
          aria-label={t("search.placeholder")}
          clearLabel={t("search.clearText")}
          value={query.text}
          onChange={(text) => update({ text })}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            document.querySelector<HTMLElement>('[data-results] [tabindex="0"]')?.focus();
          }}
        />
        <Button
          aria-expanded={open}
          data-tutorial="search-tools"
          onClick={() => setOpen(!open)}
          variant={open ? "primary" : "secondary"}
        >
          {chips.length > 0
            ? t("search.filtersCount", { count: chips.length })
            : t("search.filters")}
        </Button>
      </div>
      <div className={styles.options} data-tutorial="search-tools">
        <Select<SortKey>
          chip
          prefix={t("search.sortLabel")}
          label={t("search.sortLabel")}
          value={query.sort}
          options={sortKeys.map((key) => ({
            value: key,
            label: t(`search.sort.${key}`),
            short: t(`search.sortShort.${key}`, { defaultValue: t(`search.sort.${key}`) }),
          }))}
          onChange={(sort) => update({ sort })}
        />
        <button
          type="button"
          className={styles.chip}
          aria-label={query.descending ? t("search.descending") : t("search.ascending")}
          title={query.descending ? t("search.descending") : t("search.ascending")}
          onClick={() => update({ descending: !query.descending })}
        >
          {query.descending ? "↓" : "↑"}
        </button>
        {!draft && (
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
        )}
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
          {result && hits.length === 0 ? (
            <p className={styles.empty}>
              {query.wholeFormat || chips.length > 0 || query.text
                ? t("search.noResults")
                : t("search.emptyCollection")}
            </p>
          ) : (
            <SearchGrid hits={hits} selected={selected} onSelect={select} />
          )}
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
  const draft = useDraftProfile();
  const { query, update, toggle, clearFilters } = useSearchStore();
  const imports = facets?.imports ?? [];

  return (
    <div className={styles.filters}>
      {groups(facets, draft).map(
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
      <fieldset className={styles.group}>
        <legend>{t("search.groups.other")}</legend>
        <div className={styles.chipList}>
          <button
            type="button"
            className={styles.chip}
            data-on={query.inEffect}
            aria-pressed={query.inEffect}
            onClick={() => update({ inEffect: !query.inEffect })}
          >
            {t("search.inEffect")}
          </button>
          {!draft && (
            <button
              type="button"
              className={styles.chip}
              data-on={query.onlyNew}
              aria-pressed={query.onlyNew}
              onClick={() => update({ onlyNew: !query.onlyNew })}
            >
              {t("search.onlyNew")}
            </button>
          )}
        </div>
        <ArchetypeField archetypes={facets?.archetypes ?? []} />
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
  return (
    <Combobox
      label={t("search.archetype")}
      placeholder={t("search.archetypePlaceholder")}
      options={archetypes.filter((a) => !query.archetypes.includes(a))}
      onPick={(archetype) => toggle("archetypes", archetype)}
    />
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
