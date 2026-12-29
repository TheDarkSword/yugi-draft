import type { TFunction } from "i18next";
import { type FocusEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands, errorPayload } from "../../shared/api/commands";
import type { DraftRules } from "../../shared/bindings/DraftRules";
import type { DraftState } from "../../shared/bindings/DraftState";
import type { PoolProblem } from "../../shared/bindings/PoolProblem";
import type { Rarity } from "../../shared/bindings/Rarity";
import { cardImageUrl } from "../../shared/cardImage";
import { formatDate } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { Choices } from "../../shared/ui/Choices";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Panel } from "../../shared/ui/Panel";
import { PromptDialog } from "../../shared/ui/PromptDialog";
import { ResizableColumns } from "../../shared/ui/ResizableColumns";
import { Tabs } from "../../shared/ui/Tabs";
import { Composition, StatsDetails } from "../analysis/StatsView";
import { CardTile } from "../cards/CardTile";
import { useCardName } from "../cards/cardNames";
import { KindTag } from "../cards/KindTag";
import { RarityTab } from "../cards/Rarities";
import { useCardViewer } from "../cards/viewerStore";
import { type Cards, sortIds } from "../decks/deckRules";
import { useDeckStore } from "../decks/deckStore";
import styles from "./Draft.module.css";
import { DraftCardPanel } from "./DraftCardPanel";
import { useDraftView } from "./draftView";
import { type Peek, PickPreview } from "./PickPreview";
import { usePickCards } from "./pickCards";
import { ReviewDialog } from "./ReviewDialog";

const DETAIL = { min: 240, max: 420, initial: 300 };
const PICKS = { min: 260, max: 440, initial: 300 };
const STAGE_MIN = 480;

/** A click on the next offer this soon after a pick is a double click, not a choice. */
const PICK_GUARD_MS = 350;

export function DraftScreen() {
  const generation = useDraftView((view) => view.generation);
  const current = useAsync(() => commands.draftCurrent(), [generation]);
  const [state, setState] = useState<DraftState | null | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new generation means the saved Draft changed
  useEffect(() => setState(undefined), [generation]);
  const shown = state === undefined ? current.data : state;

  if (shown === undefined)
    return (
      <div className={styles.page}>
        <ErrorMessage error={current.error} />
      </div>
    );
  return shown ? (
    <DraftRun state={shown} onChange={setState} />
  ) : (
    <DraftHome onStarted={setState} />
  );
}

/** The profile's rules at a glance, before a Draft starts. */
function RulesSummary({ rules, onChange }: { rules: DraftRules; onChange: () => void }) {
  const { t } = useTranslation();
  const weights = [
    ["N", rules.weights.n],
    ["R", rules.weights.r],
    ["SR", rules.weights.sr],
    ["UR", rules.weights.ur],
  ] as const;
  return (
    <div className={styles.rules}>
      <span className={styles.rulesLabel}>{t("draft.rulesLabel")}</span>
      <span className={styles.chip}>
        {t("draft.rulesPicks", { main: rules.mainPicks, extra: rules.extraPicks })}
      </span>
      <span className={styles.chip}>{t("draft.rulesOffer", { count: rules.offerSize })}</span>
      <span className={styles.chip}>
        {weights.map(([rarity, weight]) => (
          <span key={rarity} className={styles.weight}>
            <RarityTab rarity={rarity} />
            {weight}%
          </span>
        ))}
      </span>
      <span className={styles.chip}>
        {rules.urLimit === null
          ? t("draft.rulesNoLimit")
          : t("draft.rulesLimit", { count: rules.urLimit })}
      </span>
      <span className={styles.chip}>
        {rules.highlander ? t("draft.rulesHighlander") : t("draft.rulesCopies")}
      </span>
      <Button className={styles.rulesButton} onClick={onChange}>
        {t("draft.changeRules")}
      </Button>
    </div>
  );
}

function problemText(problem: PoolProblem, t: TFunction): string {
  if (problem.kind === "notEnough")
    return t(problem.extra ? "draft.problems.extra" : "draft.problems.main", {
      needed: problem.needed,
      available: problem.available,
    });
  return t("draft.problems.ultraRare", { needed: problem.needed, available: problem.available });
}

function DraftHome({ onStarted }: { onStarted: (state: DraftState) => void }) {
  const { t, i18n } = useTranslation();
  const navigate = useAppStore((state) => state.navigate);
  const cubes = useAsync(() => commands.cubesList(), []);
  const rules = useAsync(() => commands.draftRules(), []);
  const history = useAsync(() => commands.draftsHistory(), []);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const [starting, setStarting] = useState(false);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [withDecks, setWithDecks] = useState(false);
  const list = cubes.data ?? [];
  const key = chosen ?? list[0]?.key ?? null;
  const problems = useAsync(
    () => (key === null ? Promise.resolve([]) : commands.draftCheck(key)),
    [key],
  );
  const doomed = history.data?.find((draft) => draft.id === deleting);

  const start = async () => {
    if (key === null) return;
    setStarting(true);
    setError(undefined);
    try {
      onStarted(await commands.draftStart(key));
    } catch (reason) {
      setError(reason);
      setStarting(false);
    }
  };

  const openDeck = async (id: number) => {
    await useDeckStore.getState().load();
    await useDeckStore.getState().open(id);
    navigate("cards");
  };

  return (
    <div className={styles.home}>
      <Panel title={t("draft.newTitle")} tutorial="draft-new">
        <p className={styles.hint}>{t("draft.chooseCube")}</p>
        <ul className={styles.cubes}>
          {list.map((cube) => (
            <li key={cube.key}>
              <button
                type="button"
                className={styles.cube}
                aria-pressed={cube.key === key}
                onClick={() => setChosen(cube.key)}
              >
                {cube.coverCardId !== null ? (
                  <img src={cardImageUrl(cube.coverCardId)} alt="" />
                ) : (
                  <span className={styles.noCover} />
                )}
                <span className={styles.cubeName}>{cube.name}</span>
                <span className={styles.cubeCounts}>
                  <span>{t("cubes.total", { count: cube.cards })}</span>
                  <span>{t("cubes.split", { main: cube.main, extra: cube.extra })}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {rules.data && <RulesSummary rules={rules.data} onChange={() => navigate("rules")} />}
        {(problems.data ?? []).length > 0 && (
          <ul className={styles.problems}>
            {(problems.data ?? []).map((problem) => (
              <li key={`${problem.kind}-${"extra" in problem ? problem.extra : ""}`}>
                {problemText(problem, t)}
              </li>
            ))}
          </ul>
        )}
        <ErrorMessage error={error ?? cubes.error ?? rules.error} />
        <Button
          variant="primary"
          className={styles.start}
          data-tutorial="draft-start"
          disabled={key === null || starting || (problems.data ?? []).length > 0}
          onClick={() => void start()}
        >
          {t("draft.start")}
        </Button>
      </Panel>
      <Panel title={t("draft.historyTitle")} tutorial="draft-history">
        <ErrorMessage error={history.error} />
        {(history.data ?? []).length === 0 ? (
          <p className={styles.hint}>{t("draft.noHistory")}</p>
        ) : (
          <ul className={styles.history}>
            {(history.data ?? []).map((draft) => (
              <li key={draft.id} className={styles.past}>
                <div className={styles.pastText}>
                  <strong>{draft.cubeName}</strong>
                  <span className={styles.meta}>
                    {t("draft.pastLine", {
                      date: formatDate(draft.finishedAt, i18n.language),
                      count: draft.picks,
                    })}
                  </span>
                  <span className={styles.decks}>
                    {draft.decks.map((deck) => (
                      <button
                        key={deck.id}
                        type="button"
                        className={styles.deck}
                        onClick={() => void openDeck(deck.id)}
                      >
                        {deck.name}
                      </button>
                    ))}
                  </span>
                </div>
                <div className={styles.pastActions}>
                  <Button onClick={() => setReviewing(draft.id)}>{t("draft.review")}</Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setWithDecks(false);
                      setDeleting(draft.id);
                    }}
                  >
                    {t("draft.delete")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <ReviewDialog draftId={reviewing} onClose={() => setReviewing(null)} />
      <ConfirmDialog
        open={doomed !== undefined}
        wide
        danger
        title={t("draft.deleteTitle", { name: doomed?.cubeName ?? "" })}
        confirmLabel={t("draft.delete")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const id = deleting;
          setDeleting(null);
          if (id === null) return;
          commands
            .draftDelete(id, withDecks)
            .then(async () => {
              history.reload();
              await useDeckStore.getState().load();
              await useAppStore.getState().refresh();
            })
            .catch((reason: unknown) => setError(reason));
        }}
      >
        <p className={styles.dialogText}>{t("draft.deleteBody")}</p>
        {doomed && doomed.decks.length > 0 && (
          <>
            <p className={styles.dialogText}>
              {t("draft.deleteDecks", {
                count: doomed.decks.length,
                names: doomed.decks.map((deck) => deck.name).join(", "),
              })}
            </p>
            <Choices<boolean>
              name="draft-decks"
              columns={2}
              value={withDecks}
              options={[
                { value: false, label: t("draft.keepDecks"), hint: t("draft.keepDecksHint") },
                { value: true, label: t("draft.dropDecks"), hint: t("draft.dropDecksHint") },
              ]}
              onChange={setWithDecks}
            />
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

function DraftRun({
  state,
  onChange,
}: {
  state: DraftState;
  onChange: (state: DraftState | null) => void;
}) {
  const { t } = useTranslation();
  const navigate = useAppStore((app) => app.navigate);
  const showNotice = useAppStore((app) => app.showNotice);
  const [hovered, setHovered] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [abandoning, setAbandoning] = useState(false);
  const [naming, setNaming] = useState(state.offer === null);
  const [error, setError] = useState<unknown>();
  const [side, setSide] = useState<"picks" | "stats">("picks");
  const [peek, setPeek] = useState<Peek | null>(null);
  const offeredAt = useRef(0);
  const picksAside = useRef<HTMLElement>(null);
  const offer = state.offer;
  const done = state.picks.length;

  useEffect(() => {
    offeredAt.current = performance.now();
    setHovered(null);
    if (!offer) setNaming(true);
  }, [offer]);

  const pick = async (id: number) => {
    if (busy || performance.now() - offeredAt.current < PICK_GUARD_MS) return;
    setBusy(true);
    setError(undefined);
    try {
      onChange(await commands.draftPick(id));
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(false);
    }
  };

  const finish = async (name: string) => {
    setNaming(false);
    try {
      const deck = await commands.draftFinish(name);
      await useDeckStore.getState().load();
      await useDeckStore.getState().open(deck);
      await useAppStore.getState().refresh();
      navigate("cards");
    } catch (reason) {
      const { kind, message } = errorPayload(reason);
      showNotice(t(`errors.${kind}`, { message }));
      setNaming(true);
    }
  };

  const main = state.picks.filter((p) => !p.extra);
  const extra = state.picks.filter((p) => p.extra);
  const { cards, stats } = usePickCards(state.picks);
  const focus = hovered ?? offer?.cards[0] ?? null;
  const peekAt = (id: number, rarity: Rarity, row: HTMLElement) => {
    const holder = picksAside.current;
    if (holder)
      setPeek({
        id,
        rarity,
        row: row.getBoundingClientRect(),
        holder: holder.getBoundingClientRect(),
      });
  };

  return (
    <>
      <ResizableColumns
        id="draft"
        className={styles.run}
        left={DETAIL}
        right={PICKS}
        centerMin={STAGE_MIN}
        labels={{ left: t("layout.detailWidth"), right: t("layout.picksWidth") }}
      >
        <DraftCardPanel id={focus} rarity={offer?.rarity ?? null} />
        <section className={styles.stage} aria-label={t("draft.offerLabel")}>
          <header className={styles.stageHead}>
            <div>
              <h2>{state.cubeName}</h2>
              <span className={styles.meta}>
                {offer
                  ? t("draft.pickOf", { pick: done + 1, total: state.total })
                  : t("draft.complete", { total: state.total })}
              </span>
            </div>
            <div className={styles.counters}>
              {offer && (
                <span className={styles.section} data-extra={offer.extra}>
                  {offer.extra ? t("draft.extraPick") : t("draft.mainPick")}
                </span>
              )}
              <span
                className={styles.ur}
                data-full={state.ultraRares >= (state.rules.urLimit ?? 99)}
              >
                <RarityTab rarity="UR" />
                {state.rules.urLimit === null
                  ? state.ultraRares
                  : t("draft.urCount", { count: state.ultraRares, limit: state.rules.urLimit })}
              </span>
              <Button
                variant="danger"
                className={styles.cancel}
                onClick={() => setAbandoning(true)}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
                {t("draft.abandon")}
              </Button>
            </div>
          </header>
          <div
            className={styles.progress}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={state.total}
            aria-valuenow={done}
          >
            <span style={{ width: `${(done / state.total) * 100}%` }} />
          </div>
          {offer ? (
            <ul
              className={styles.offer}
              data-tutorial="draft-offer"
              data-busy={busy}
              data-many={state.rules.offerSize > 3}
            >
              {offer.cards.map((id) => (
                <OfferCard
                  key={`${done}-${id}`}
                  id={id}
                  rarity={offer.rarity}
                  onHover={() => setHovered(id)}
                  onPick={() => void pick(id)}
                  onView={() => useCardViewer.getState().show(offer.cards, offer.cards.indexOf(id))}
                />
              ))}
            </ul>
          ) : (
            <div className={styles.finished}>
              <p>{t("draft.nameHint")}</p>
              <Button variant="primary" onClick={() => setNaming(true)}>
                {t("draft.makeDeck")}
              </Button>
            </div>
          )}
          {offer && <p className={styles.hint}>{t("draft.clickHint")}</p>}
          <ErrorMessage error={error} />
        </section>
        <aside
          ref={picksAside}
          className={styles.picks}
          aria-label={t("draft.picksLabel")}
          data-tutorial="draft-picks"
        >
          <Composition stats={stats} title={t("draft.balance")} />
          <Tabs
            label={t("draft.sideTabs")}
            value={side}
            options={[
              { value: "picks", label: t("draft.picksTab"), count: done },
              { value: "stats", label: t("draft.statsTab") },
            ]}
            onChange={(next) => {
              setPeek(null);
              setSide(next);
            }}
          />
          {side === "picks" ? (
            <div className={styles.pickLists}>
              <PickList
                title={t("draft.mainList", { count: main.length })}
                picks={main}
                cards={cards}
                onPeek={peekAt}
                onLeave={() => setPeek(null)}
              />
              <PickList
                title={t("draft.extraList", { count: extra.length })}
                picks={extra}
                cards={cards}
                onPeek={peekAt}
                onLeave={() => setPeek(null)}
              />
            </div>
          ) : (
            <div className={styles.sideStats}>
              <StatsDetails stats={stats} />
            </div>
          )}
          <PickPreview peek={peek} />
        </aside>
      </ResizableColumns>
      <PromptDialog
        open={naming && offer === null}
        title={t("draft.nameTitle")}
        label={t("draft.deckName")}
        initial={`${state.cubeName} · ${t("draft.newDeck")}`.slice(0, 60)}
        confirmLabel={t("draft.makeDeck")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setNaming(false)}
        onConfirm={(name) => void finish(name)}
      />
      <ConfirmDialog
        open={abandoning}
        danger
        title={t("draft.abandonTitle")}
        confirmLabel={t("draft.abandon")}
        cancelLabel={t("draft.keepGoing")}
        onCancel={() => setAbandoning(false)}
        onConfirm={() => {
          setAbandoning(false);
          commands
            .draftAbandon()
            .then(() => onChange(null))
            .catch((reason: unknown) => setError(reason));
        }}
      >
        {t("draft.abandonBody", { count: done })}
      </ConfirmDialog>
    </>
  );
}

function OfferCard({
  id,
  rarity,
  onHover,
  onPick,
  onView,
}: {
  id: number;
  rarity: DraftState["picks"][number]["rarity"];
  onHover: () => void;
  onPick: () => void;
  onView: () => void;
}) {
  const name = useCardName(id);
  return (
    <li className={styles.offered} onMouseEnter={onHover} onFocus={onHover}>
      <CardTile
        id={id}
        name={name}
        rarity={rarity}
        image="full"
        onClick={onPick}
        onContextMenu={(event) => {
          event.preventDefault();
          onView();
        }}
      />
      <span className={styles.offeredName}>{name}</span>
    </li>
  );
}

type Taken = DraftState["picks"][number];
type PeekHandler = (id: number, rarity: Rarity, row: HTMLElement) => void;

/** The cards taken for one deck, once each with their copies, in the order of the Deck Builder. */
function PickList({
  title,
  picks,
  cards,
  onPeek,
  onLeave,
}: {
  title: string;
  picks: Taken[];
  cards: Cards;
  onPeek: PeekHandler;
  onLeave: () => void;
}) {
  const language = useCardLanguage();
  const entries = useMemo(() => {
    const grouped = new Map<number, { rarity: Rarity; copies: number }>();
    for (const pick of picks) {
      const known = grouped.get(pick.cardId);
      if (known) known.copies += 1;
      else grouped.set(pick.cardId, { rarity: pick.rarity, copies: 1 });
    }
    return sortIds([...grouped.keys()], cards, language).flatMap((id) => {
      const entry = grouped.get(id);
      return entry ? [{ id, ...entry }] : [];
    });
  }, [picks, cards, language]);
  return (
    <section className={styles.pickList}>
      <h3>{title}</h3>
      <ul>
        {entries.map((entry) => (
          <PickRow
            key={entry.id}
            {...entry}
            card={cards[entry.id]}
            onPeek={onPeek}
            onLeave={onLeave}
          />
        ))}
      </ul>
    </section>
  );
}

function PickRow({
  id,
  rarity,
  copies,
  card,
  onPeek,
  onLeave,
}: {
  id: number;
  rarity: Rarity;
  copies: number;
  card: Cards[number] | undefined;
  onPeek: PeekHandler;
  onLeave: () => void;
}) {
  const name = useCardName(id);
  const peek = (event: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) =>
    onPeek(id, rarity, event.currentTarget);
  return (
    <li onMouseEnter={peek} onMouseLeave={onLeave} onFocus={peek} onBlur={onLeave}>
      {card ? <KindTag card={card} /> : <span />}
      <button
        type="button"
        className={styles.pickName}
        onClick={() => useCardViewer.getState().show([id], 0)}
      >
        {name ?? `#${id}`}
      </button>
      {copies > 1 && <span className={styles.copies}>×{copies}</span>}
    </li>
  );
}
