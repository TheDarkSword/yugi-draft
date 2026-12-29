import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { CardEntry } from "../../shared/bindings/CardEntry";
import type { ClearImpact } from "../../shared/bindings/ClearImpact";
import type { DeckImpact } from "../../shared/bindings/DeckImpact";
import type { HistoryEntry } from "../../shared/bindings/HistoryEntry";
import { formatDate } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Columns, Panel, Stat } from "../../shared/ui/Panel";
import { TextField } from "../../shared/ui/TextField";
import { CardGrid } from "../cards/CardTile";
import { cardName } from "../cards/cardName";
import { Rarities, rarityCounts } from "../cards/Rarities";
import { useDeckStore } from "../decks/deckStore";
import { EDISON } from "../profiles/banlists";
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
  const [shown, setShown] = useState<number | null>(null);
  const shownCards = useAsync(
    () => (shown === null ? Promise.resolve(null) : commands.importCards(shown)),
    [shown],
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
  const shownEntry = history.data?.find(
    (e): e is ImportEntry => e.kind === "import" && e.id === shown,
  );

  return (
    <Columns>
      <div className={styles.stack}>
        <Panel
          title={t("collection.history")}
          tutorial="history"
          actions={
            <ClearCollection
              disabled={(history.data ?? []).length === 0 && overview.profile.decks === 0}
              onError={setError}
              onCleared={async () => {
                setShown(null);
                await refresh();
                await useDeckStore.getState().load();
              }}
            />
          }
        >
          <ErrorMessage error={history.error ?? error} />
          <ol className={styles.history}>
            {(history.data ?? []).map((entry) =>
              entry.kind === "import" ? (
                <ImportItem
                  key={`i${entry.id}`}
                  entry={entry}
                  shown={entry.id === shown}
                  onShow={() => setShown(entry.id === shown ? null : entry.id)}
                  onUndo={() =>
                    act(async () => {
                      if (entry.id === shown) setShown(null);
                      await commands.importUndo(entry.id);
                    })
                  }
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
              })}
            </li>
          </ol>
        </Panel>
        <ManualChange onDone={refresh} />
      </div>

      <div className={styles.stack}>
        <Panel title={t("collection.title")} tutorial="collection-stats">
          <div className={styles.stats}>
            <Stat value={overview.total} label={t("collection.total")} />
            <Stat value={overview.distinct} label={t("collection.distinct")} />
            <Stat
              value={overview.imports}
              label={
                overview.profile.banlist?.date === EDISON
                  ? t("collection.importsOf", { total: EDISON_BOXES })
                  : t("collection.imports")
              }
            />
            <Stat value={overview.profile.decks} label={t("collection.decks")} />
          </div>
          <Rarities counts={overview.rarity} label={t("collection.rarityAll")} />
        </Panel>
        {shownEntry ? (
          <Panel
            tutorial="collection-cards"
            title={t("collection.importTitle", {
              episode: shownEntry.episode,
              set: shownEntry.setName ?? "",
            })}
          >
            <div className={styles.gridHead}>
              <p className={styles.muted}>
                {t("collection.importLine", {
                  cards: shownEntry.cards,
                  fresh: shownEntry.newCards,
                })}
              </p>
              <Rarities counts={rarityCounts(shownCards.data ?? [], true)} />
            </div>
            <ErrorMessage error={shownCards.error} />
            <CardGrid cards={shownCards.data ?? []} />
          </Panel>
        ) : (
          latestEntry && (
            <Panel
              tutorial="collection-cards"
              title={t("collection.newTitle", {
                episode: latestEntry.episode,
                set: latestEntry.setName ?? "",
              })}
            >
              <div className={styles.gridHead}>
                <p className={styles.muted}>
                  {t("collection.newCount", { count: newCards.length })}
                </p>
                <Rarities counts={rarityCounts(newCards, false)} />
              </div>
              <CardGrid cards={newCards} />
            </Panel>
          )
        )}
      </div>
    </Columns>
  );
}

function ImportItem({
  entry,
  shown,
  onShow,
  onUndo,
}: {
  entry: ImportEntry;
  shown: boolean;
  onShow: () => void;
  onUndo: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [impact, setImpact] = useState<DeckImpact[] | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <li className={styles.item} data-shown={shown}>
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
        <Button variant="ghost" aria-pressed={shown} onClick={onShow} data-tutorial="history-show">
          {shown ? t("collection.hideCards") : t("collection.showCards")}
        </Button>
        <Button
          variant="ghost"
          data-tutorial="history-undo"
          onClick={async () => setImpact(await commands.importUndoImpact(entry.id))}
        >
          {t("collection.undoImport")}
        </Button>
      </div>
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

/** Empties the profile, decks included, once the user types the confirmation word. */
function ClearCollection({
  disabled,
  onError,
  onCleared,
}: {
  disabled: boolean;
  onError: (error: unknown) => void;
  onCleared: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [impact, setImpact] = useState<ClearImpact | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const word = t("collection.clearWord");
  const close = () => {
    setImpact(null);
    setTyped("");
    setFailure(undefined);
  };

  return (
    <>
      <Button
        variant="danger"
        className={styles.clear}
        data-tutorial="collection-clear"
        disabled={disabled}
        onClick={() => {
          onError(undefined);
          commands
            .collectionClearImpact()
            .then(setImpact)
            .catch((reason: unknown) => onError(reason));
        }}
      >
        {t("collection.clear")}
      </Button>
      <ConfirmDialog
        open={impact !== null}
        wide
        danger
        busy={busy}
        canConfirm={typed.trim().toLocaleUpperCase() === word}
        title={t("collection.clearTitle")}
        confirmLabel={t("collection.clear")}
        cancelLabel={t("collection.clearKeep")}
        onCancel={close}
        onConfirm={() => {
          setBusy(true);
          setFailure(undefined);
          commands
            .collectionClear()
            .then(async () => {
              close();
              await onCleared();
            })
            .catch((reason: unknown) => setFailure(reason))
            .finally(() => setBusy(false));
        }}
      >
        {impact && (
          <>
            <p>{clearSummary(impact, t, i18n.language)}</p>
            {impact.decks.length > 0 && (
              <p>
                {t("collection.clearDecks", {
                  count: impact.decks.length,
                  names: impact.decks.join(", "),
                })}
              </p>
            )}
            <p>{t("collection.clearBackup")}</p>
            <p className={styles.clearType}>{t("collection.clearType", { word })}</p>
            <TextField
              aria-label={t("collection.clearType", { word })}
              placeholder={word}
              value={typed}
              onChange={setTyped}
              autoComplete="off"
              spellCheck={false}
            />
            <ErrorMessage error={failure} />
          </>
        )}
      </ConfirmDialog>
    </>
  );
}

function clearSummary(impact: ClearImpact, t: TFunction, language: string): string {
  const parts = [
    impact.episodes > 0 ? t("collection.clearEpisodes", { count: impact.episodes }) : null,
    impact.manual > 0 ? t("collection.clearManual", { count: impact.manual }) : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return t("collection.clearEmpty");
  return t("collection.clearBody", {
    what: new Intl.ListFormat(language === "en" ? "en" : "it", { type: "conjunction" }).format(
      parts,
    ),
    cards: t("collection.clearCards", { count: impact.cards }),
  });
}
