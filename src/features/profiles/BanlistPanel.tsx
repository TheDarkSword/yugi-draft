import type { TFunction } from "i18next";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { BanlistMode } from "../../shared/bindings/BanlistMode";
import type { BanlistRow } from "../../shared/bindings/BanlistRow";
import type { BanlistView } from "../../shared/bindings/BanlistView";
import { formatLongDate, normalizeText } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Segmented } from "../../shared/ui/Segmented";
import { TextField } from "../../shared/ui/TextField";
import { cardName } from "../cards/cardName";
import { LimitBadge } from "../cards/LimitBadge";
import { useCardViewer } from "../cards/viewerStore";
import { useDeckStore } from "../decks/deckStore";
import { useSearchStore } from "../search/searchStore";
import styles from "./Banlist.module.css";
import { BanlistPicker } from "./BanlistPicker";
import { banlistTitle } from "./banlists";

const SEARCH_DELAY_MS = 150;
type Limit = number | null;
const limits: Limit[] = [0, 1, 2, null];
const modes: BanlistMode[] = ["forced", "visual"];

const key = (limit: Limit) => (limit === null ? "none" : String(limit));
const changed = (row: BanlistRow) => row.limit !== row.template;
const order = (limit: Limit) => (limit === null ? 3 : limit);

/** Changes first, then forbidden, limited, semi-limited and unlimited, each by name. */
export function sortRows(rows: BanlistRow[], language: string): BanlistRow[] {
  const collator = new Intl.Collator(language === "en" ? "en" : "it", { sensitivity: "base" });
  return [...rows].sort(
    (a, b) =>
      Number(changed(b)) - Number(changed(a)) ||
      order(a.limit) - order(b.limit) ||
      collator.compare(cardName(a, language), cardName(b, language)),
  );
}

export function BanlistPanel({ onTemplateChanged }: { onTemplateChanged?: () => void }) {
  const { t, i18n } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const view = useAsync(() => commands.banlistView(), []);
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<BanlistRow[]>([]);
  const [resetting, setResetting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const data = view.data;

  // biome-ignore lint/correctness/useExhaustiveDependencies: candidates are fetched again after every change, to show the new status
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setCandidates([]);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      commands
        .banlistCandidates(text)
        .then((found) => current && setCandidates(found))
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, data]);

  const shown = useMemo(() => {
    const rows = data?.rows ?? [];
    const filter = normalizeText(query.trim());
    if (!filter) return sortRows(rows, cardsLanguage);
    const matches = rows.filter(
      (row) =>
        normalizeText(cardName(row, cardsLanguage)).includes(filter) ||
        normalizeText(row.nameEn).includes(filter),
    );
    const listed = new Set(rows.map((row) => row.cardId));
    const others = candidates.filter((row) => !listed.has(row.cardId));
    return sortRows([...matches, ...others], cardsLanguage);
  }, [data, query, candidates, cardsLanguage]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      setError(undefined);
      await action();
      view.reload();
    } catch (reason) {
      setError(reason);
    }
  };

  if (!data)
    return (
      <section className={styles.panel}>
        <ErrorMessage error={view.error} />
      </section>
    );

  const listName = banlistTitle(data.banlist, i18n.language, t);
  const changes = data.rows.filter(changed).length;
  const settle = (action: () => Promise<unknown>) => run(() => action().then(afterBanlistChange));
  const count = (limit: number) => data.rows.filter((row) => row.limit === limit).length;

  return (
    <section className={styles.panel} aria-labelledby="banlist-title">
      <div className={styles.head}>
        <h2 id="banlist-title">{t("banlist.title", { name: data.profileName.toUpperCase() })}</h2>
        <span className={styles.subtitle}>
          {subtitle(data, changes, listName, t, i18n.language)}
        </span>
        <Button
          className={styles.reset}
          data-tutorial="banlist-preset"
          onClick={() => {
            setChosen(data.banlist?.date ?? null);
            setChoosing(true);
          }}
        >
          {t("banlist.change")}
        </Button>
        {data.banlist && (
          <Button
            className={styles.action}
            data-tutorial="banlist-reset"
            disabled={changes === 0}
            onClick={() => setResetting(true)}
          >
            {t("banlist.reset")}
          </Button>
        )}
      </div>
      <div className={styles.rules}>
        <div className={styles.rule} data-tutorial="banlist-mode">
          <span className={styles.ruleName}>{t("banlist.mode")}</span>
          <Segmented<BanlistMode>
            label={t("banlist.mode")}
            value={data.mode}
            options={modes.map((mode) => ({ value: mode, label: t(`banlist.modes.${mode}`) }))}
            onChange={(mode) => void settle(() => commands.banlistSetMode(mode))}
          />
          <span className={styles.ruleHint}>{t(`banlist.modeHints.${data.mode}`)}</span>
        </div>
        <div className={styles.rule} data-tutorial="banlist-traditional">
          <button
            type="button"
            role="switch"
            className={styles.switch}
            aria-checked={data.traditional}
            onClick={() => void settle(() => commands.banlistSetTraditional(!data.traditional))}
          >
            <span className={styles.track} />
            {t("banlist.traditional")}
          </button>
          <span className={styles.ruleHint}>
            {data.traditional
              ? t("banlist.traditionalOn", { count: count(0) })
              : t("banlist.traditionalOff")}
          </span>
        </div>
      </div>
      <div className={styles.tools}>
        <TextField
          className={styles.search}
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
          placeholder={t("banlist.search")}
          aria-label={t("banlist.search")}
          clearLabel={t("search.clearText")}
          value={query}
          onChange={setQuery}
        />
        {[0, 1, 2].map((limit) => (
          <span key={limit} className={styles.count} data-tutorial="banlist-count">
            <LimitBadge limit={limit} inline />
            {t(`banlist.counts.${limit}`)} {count(limit)}
          </span>
        ))}
      </div>
      <ErrorMessage error={error} />
      <div className={styles.scroller}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("banlist.card")}</th>
              <th scope="col">{t("banlist.status")}</th>
              <th scope="col">{t("banlist.origin")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.cardId} data-changed={changed(row)} data-card={row.cardId}>
                <th scope="row">
                  <button
                    type="button"
                    className={styles.cardName}
                    onClick={() =>
                      useCardViewer.getState().show(
                        shown.map((item) => item.cardId),
                        shown.indexOf(row),
                      )
                    }
                  >
                    {cardName(row, cardsLanguage)}
                  </button>
                </th>
                <td>
                  <Segmented<Limit>
                    label={t("banlist.statusOf", { name: cardName(row, cardsLanguage) })}
                    value={row.limit}
                    options={limits.map((limit) => ({
                      value: limit,
                      label: t(`banlist.options.${key(limit)}`),
                    }))}
                    onChange={(limit) => void run(() => commands.banlistSet(row.cardId, limit))}
                  />
                </td>
                <td className={styles.origin} data-changed={changed(row)}>
                  {origin(row, t)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className={styles.empty}>
            {query.trim() ? t("banlist.noMatch") : t("banlist.emptyUnlimited")}
          </p>
        )}
      </div>
      <p className={styles.footer}>
        {t("banlist.footer", { count: data.rows.filter((r) => r.limit !== null).length })}
      </p>
      <ConfirmDialog
        open={resetting}
        danger
        title={t("banlist.resetTitle")}
        confirmLabel={t("banlist.resetConfirm")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          setResetting(false);
          void run(() => commands.banlistReset());
        }}
      >
        {t("banlist.resetBody", { name: data.profileName, list: listName })}
      </ConfirmDialog>
      <ConfirmDialog
        open={choosing}
        wide
        danger={changes > 0}
        title={t("banlist.changeTitle")}
        confirmLabel={t("banlist.change")}
        cancelLabel={t("common.cancel")}
        canConfirm={chosen !== (data.banlist?.date ?? null)}
        onCancel={() => setChoosing(false)}
        onConfirm={() => {
          setChoosing(false);
          void settle(() => commands.banlistChange(chosen).then(onTemplateChanged));
        }}
      >
        <p className={styles.dialogText}>
          {t("banlist.changeBody", { name: data.profileName })}{" "}
          {changes > 0 && t("banlist.changeLoses", { count: changes })} {t("banlist.changeBackup")}
        </p>
        {choosing && (
          <BanlistPicker
            name="banlist-choice"
            legend={t("banlist.changeLegend")}
            value={chosen}
            onChange={setChosen}
          />
        )}
      </ConfirmDialog>
    </section>
  );
}

/** What depends on the banlist is read again: the profile, the deck's limits and the pool. */
async function afterBanlistChange() {
  await useAppStore.getState().refresh();
  await useDeckStore.getState().load();
  useSearchStore.getState().refresh();
}

function subtitle(
  data: BanlistView,
  changes: number,
  listName: string,
  t: TFunction,
  language: string,
): string {
  if (!data.banlist) return t("banlist.noTemplate");
  const since = t("banlists.since", { date: formatLongDate(data.banlist.date, language) });
  return `${listName} · ${since} · ${t("banlist.changes", { count: changes })}`;
}

function origin(row: BanlistRow, t: TFunction): string {
  if (!changed(row))
    return row.template === null ? t("banlist.notListed") : t("banlist.fromTemplate");
  if (row.template === null) return t("banlist.added");
  return t("banlist.changed", { was: t(`banlist.names.${key(row.template)}`) });
}
