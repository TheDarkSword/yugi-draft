import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { CardEntry } from "../../shared/bindings/CardEntry";
import type { DeckImpact } from "../../shared/bindings/DeckImpact";
import type { HistoryEntry } from "../../shared/bindings/HistoryEntry";
import { formatDate } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/i18n/languageStore";
import { Button } from "../../shared/ui/Button";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Columns, Panel, Stat } from "../../shared/ui/Panel";
import { CardGrid } from "../cards/CardTile";
import { cardName } from "../cards/cardName";
import { Rarities } from "../import/ImportScreen";
import styles from "./CollectionScreen.module.css";
import { ManualChange } from "./ManualChange";

// The Edison series runs from LOB to ABPF plus HA01 (SPEC §7.5).
const EDISON_BOXES = 35;

type ImportEntry = Extract<HistoryEntry, { kind: "import" }>;
type ManualEntry = Extract<HistoryEntry, { kind: "manual" }>;

export function CollectionScreen() {
  const { t, i18n } = useTranslation();
  const { overview, refresh } = useAppStore();
  const history = useAsync(() => commands.collectionHistory(), [overview]);
  const manualIds = (history.data ?? []).flatMap((e) => (e.kind === "manual" ? [e.cardId] : []));
  const manualCards = useAsync(
    () => (manualIds.length ? commands.cardsLookup(manualIds) : Promise.resolve([])),
    [manualIds.join(",")],
  );
  const latest = overview?.latestImport ?? null;
  const latestCards = useAsync(
    () => (latest === null ? Promise.resolve([]) : commands.importCards(latest)),
    [latest, overview],
  );
  const [error, setError] = useState<unknown>();

  const act = async (action: () => Promise<unknown>) => {
    try {
      setError(undefined);
      await action();
      await refresh();
    } catch (reason) {
      setError(reason);
    }
  };

  if (!overview) return null;
  const latestEntry = history.data?.find(
    (e): e is ImportEntry => e.kind === "import" && e.id === latest,
  );
  const newCards = (latestCards.data ?? []).filter((card) => card.isNew);

  return (
    <Columns>
      <div className={styles.stack}>
        <Panel title={t("collection.history")}>
          <ErrorMessage error={history.error ?? error} />
          <ol className={styles.history}>
            {(history.data ?? []).map((entry) =>
              entry.kind === "import" ? (
                <ImportItem
                  key={`i${entry.id}`}
                  entry={entry}
                  onUndo={() => act(() => commands.importUndo(entry.id))}
                />
              ) : (
                <ManualItem
                  key={`m${entry.id}`}
                  entry={entry}
                  card={manualCards.data?.find((c) => c.id === entry.cardId)}
                  onUndo={() => act(() => commands.manualUndo(entry.id))}
                />
              ),
            )}
            <li className={styles.created}>
              {t("collection.created", {
                date: formatDate(overview.profile.createdAt, i18n.language),
                preset: t(`presets.${overview.profile.preset}.name`),
              })}
            </li>
          </ol>
        </Panel>
        <ManualChange onDone={refresh} />
      </div>

      <div className={styles.stack}>
        <Panel title={t("collection.title")}>
          <div className={styles.stats}>
            <Stat value={overview.total} label={t("collection.total")} />
            <Stat value={overview.distinct} label={t("collection.distinct")} />
            <Stat
              value={overview.imports}
              label={
                overview.profile.preset === "edison"
                  ? t("collection.importsOf", { total: EDISON_BOXES })
                  : t("collection.imports")
              }
            />
            <Stat value={overview.profile.decks} label={t("collection.decks")} />
          </div>
          <Rarities counts={overview.rarity} />
        </Panel>
        {latestEntry && (
          <Panel
            title={t("collection.newTitle", {
              episode: latestEntry.episode,
              set: latestEntry.setName ?? "",
            })}
          >
            <p className={styles.muted}>{t("collection.newCount", { count: newCards.length })}</p>
            <CardGrid cards={newCards} />
          </Panel>
        )}
      </div>
    </Columns>
  );
}

function ImportItem({ entry, onUndo }: { entry: ImportEntry; onUndo: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const [cards, setCards] = useState<CardEntry[] | null>(null);
  const [impact, setImpact] = useState<DeckImpact[] | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleCards = async () => {
    setCards(cards ? null : await commands.importCards(entry.id));
  };

  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <strong>
          {t("collection.episode", { episode: entry.episode })}
          {entry.setName && ` · ${entry.setName}${entry.setCode ? ` (${entry.setCode})` : ""}`}
        </strong>
        <span className={styles.muted}>{formatDate(entry.at, i18n.language)}</span>
      </div>
      <span className={styles.muted}>
        {t("collection.importLine", { cards: entry.cards, fresh: entry.newCards })}
        {entry.note && ` · ${t("collection.note", { note: entry.note })}`}
      </span>
      <div className={styles.itemActions}>
        <Button variant="ghost" onClick={toggleCards}>
          {cards ? t("collection.hideCards") : t("collection.showCards")}
        </Button>
        <Button
          variant="ghost"
          onClick={async () => setImpact(await commands.importUndoImpact(entry.id))}
        >
          {t("collection.undoImport")}
        </Button>
      </div>
      {cards && <CardGrid cards={cards} />}
      <ConfirmDialog
        open={impact !== null}
        danger
        busy={busy}
        title={t("collection.undoTitle", { episode: entry.episode, set: entry.setCode ?? "" })}
        confirmLabel={t("collection.undoConfirm")}
        cancelLabel={t("collection.undoKeep")}
        onCancel={() => setImpact(null)}
        onConfirm={async () => {
          setBusy(true);
          await onUndo();
          setBusy(false);
          setImpact(null);
        }}
      >
        <p>{t("collection.undoBody", { cards: entry.cards })}</p>
        {impact && impact.length > 0 && (
          <>
            <p>{t("collection.undoDecks")}</p>
            <ul>
              {impact.map((deck) => (
                <li key={deck.id}>
                  {t("collection.undoDeck", { name: deck.name, missing: deck.missing })}
                </li>
              ))}
            </ul>
          </>
        )}
        <p>{t("collection.undoBackup")}</p>
      </ConfirmDialog>
    </li>
  );
}

function ManualItem({
  entry,
  card,
  onUndo,
}: {
  entry: ManualEntry;
  card: CardEntry | undefined;
  onUndo: () => void;
}) {
  const { t, i18n } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const name = card ? cardName(card, cardsLanguage) : `#${entry.cardId}`;
  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <strong>{t("collection.manual")}</strong>
        <span className={styles.muted}>{formatDate(entry.at, i18n.language)}</span>
      </div>
      <span className={styles.muted}>
        {entry.qty > 0 ? `+${entry.qty}` : entry.qty} {name}
        {entry.reason && ` · “${entry.reason}”`}
      </span>
      <div className={styles.itemActions}>
        <Button variant="ghost" onClick={onUndo}>
          {t("collection.undoManual")}
        </Button>
      </div>
    </li>
  );
}
