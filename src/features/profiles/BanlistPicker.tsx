import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BanlistInfo } from "../../shared/bindings/BanlistInfo";
import { formatLongDate, normalizeText } from "../../shared/format";
import { TextField } from "../../shared/ui/TextField";
import styles from "./BanlistPicker.module.css";
import { banlistName, useBanlists } from "./banlists";

/** Every TCG list, newest first, searchable by month, year or format; or none at all. */
export function BanlistPicker({
  name,
  legend,
  value,
  onChange,
}: {
  name: string;
  legend: string;
  value: string | null;
  onChange: (banlist: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const lists = useBanlists();
  const [query, setQuery] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const filter = normalizeText(query);
  const language = i18n.language;

  const shown = useMemo(
    () =>
      (lists ?? []).filter(
        (list) =>
          !filter ||
          normalizeText(
            `${banlistName(list, language)} ${list.format ?? ""} ${formatLongDate(list.date, language)}`,
          ).includes(filter),
      ),
    [lists, filter, language],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search starts from the first match
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [filter]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only once the lists arrive, so the chosen one is in view
  useLayoutEffect(() => {
    const box = scroller.current;
    const chosen = box?.querySelector<HTMLElement>('[data-checked="true"]');
    if (box && chosen)
      box.scrollTop = chosen.offsetTop - box.clientHeight / 2 + chosen.offsetHeight / 2;
  }, [lists]);

  const option = (list: BanlistInfo | null) => {
    const date = list?.date ?? null;
    const checked = value === date;
    return (
      <label key={date ?? "none"} className={styles.option} data-checked={checked}>
        <input
          type="radio"
          className={styles.radio}
          name={name}
          checked={checked}
          onChange={() => onChange(date)}
        />
        <span className={styles.name}>
          {list ? banlistName(list, language) : t("banlists.none")}
          {list?.format && (
            <>
              {" "}
              <span className={styles.format}>{list.format}</span>
            </>
          )}
        </span>
        {list && (
          <span className={styles.date}>
            {t("banlists.since", { date: formatLongDate(list.date, language) })}
          </span>
        )}
        <span className={styles.meta}>
          {list
            ? t("banlists.counts", {
                forbidden: list.forbidden,
                limited: list.limited,
                semi: list.semiLimited,
              })
            : t("banlists.noneDescription")}
        </span>
        {list && (
          <span className={styles.meta}>
            {list.cardsUntil
              ? t("banlists.cardsUntil", { date: formatLongDate(list.cardsUntil, language) })
              : t("banlists.allCards")}
          </span>
        )}
      </label>
    );
  };

  return (
    <fieldset className={styles.picker}>
      <legend>{legend}</legend>
      <TextField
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
        placeholder={t("banlists.search")}
        aria-label={t("banlists.search")}
        clearLabel={t("search.clearText")}
        value={query}
        onChange={setQuery}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      <div ref={scroller} className={styles.options}>
        {!filter && option(null)}
        {shown.map(option)}
        {lists && shown.length === 0 && <p className={styles.empty}>{t("banlists.noMatch")}</p>}
      </div>
    </fieldset>
  );
}
