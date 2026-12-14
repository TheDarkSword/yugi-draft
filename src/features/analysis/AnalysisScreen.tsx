import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { NumberField } from "../../shared/ui/NumberField";
import { Segmented } from "../../shared/ui/Segmented";
import { CardTile } from "../cards/CardTile";
import { cardName } from "../cards/cardName";
import { useCardViewer } from "../cards/viewerStore";
import type { Cards } from "../decks/deckRules";
import { useDeckStore } from "../decks/deckStore";
import styles from "./Analysis.module.css";
import { type OddsRow, useOddsStore } from "./oddsStore";
import { atLeast } from "./probability";
import { type Count, deckStats } from "./stats";
import { shuffle } from "./testHand";

const HAND_FIRST = 5;
const HAND_SECOND = 6;
const BAR_HEIGHT = 104;
const NO_ROWS: OddsRow[] = [];

export function AnalysisScreen() {
  const { t } = useTranslation();
  const main = useDeckStore((state) => state.sections.main);
  const focus = useAppStore((state) => state.analysisFocus);
  const stats = useRef<HTMLElement>(null);

  useEffect(() => {
    if (focus === "stats") stats.current?.scrollIntoView({ block: "start" });
  }, [focus]);

  if (main.length === 0) return <p className={styles.empty}>{t("analysis.emptyMain")}</p>;
  return (
    <div className={styles.page}>
      <TestHand />
      <div className={styles.row}>
        <Stats ref={stats} />
        <Odds />
      </div>
    </div>
  );
}

function TestHand() {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const main = useDeckStore((state) => state.sections.main);
  const cards = useDeckStore((state) => state.cards);
  const [second, setSecond] = useState(false);
  const [order, setOrder] = useState(() => shuffle(main));
  const [drawn, setDrawn] = useState(HAND_FIRST);

  useEffect(() => setOrder(shuffle(main)), [main]);

  const hand = second ? HAND_SECOND : HAND_FIRST;
  const shown = order.slice(0, drawn);
  const turn = (goSecond: boolean) => {
    setSecond(goSecond);
    setDrawn(goSecond ? HAND_SECOND : HAND_FIRST);
  };

  return (
    <section className={styles.panel} aria-labelledby="hand-title">
      <div className={styles.handHead}>
        <h2 id="hand-title">{t("analysis.handTitle")}</h2>
        <Segmented<boolean>
          accent
          label={t("analysis.turn")}
          value={second}
          options={[
            { value: false, label: t("analysis.first") },
            { value: true, label: t("analysis.second") },
          ]}
          onChange={turn}
        />
      </div>
      <ol className={styles.hand}>
        {shown.map((id, index) => {
          const card = cards[id];
          const name = card ? cardName(card, cardsLanguage) : `#${id}`;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a hand can hold copies of the same card
            <li key={`${index}-${id}`} style={{ animationDelay: `${Math.min(index, 6) * 60}ms` }}>
              <CardTile
                id={id}
                name={name}
                rarity={card?.rarity ?? null}
                onClick={() => useCardViewer.getState().show(shown, index)}
              />
              <span className={styles.caption}>{name}</span>
            </li>
          );
        })}
      </ol>
      <div className={styles.handActions}>
        <Button
          variant="primary"
          data-tutorial="hand-shuffle"
          onClick={() => {
            setOrder(shuffle(main));
            setDrawn(hand);
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
          </svg>
          {t("analysis.shuffle")}
        </Button>
        <Button
          disabled={drawn >= order.length}
          onClick={() => setDrawn((n) => Math.min(n + 1, order.length))}
        >
          {t("analysis.draw")}
        </Button>
        <span className={styles.muted}>
          {t("analysis.handCount", {
            hand: Math.min(drawn, order.length),
            left: Math.max(0, order.length - drawn),
          })}
        </span>
      </div>
    </section>
  );
}

function Stats({ ref }: { ref: React.Ref<HTMLElement> }) {
  const { t, i18n } = useTranslation();
  const sections = useDeckStore((state) => state.sections);
  const cards = useDeckStore((state) => state.cards);
  const stats = useMemo(() => deckStats(sections, cards), [sections, cards]);
  const [tip, setTip] = useState<string | null>(null);
  const total = sections.main.length;
  const percent = new Intl.NumberFormat(i18n.language === "en" ? "en" : "it", {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const segments = (["monster", "spell", "trap"] as const).filter(
    (kind) => stats.composition[kind] > 0,
  );
  const highest = Math.max(1, ...stats.levels);
  const list = (counts: Count[], label: (value: string) => string) =>
    counts.length > 0
      ? counts.map(([value, count]) => `${label(value)} ${count}`).join(" · ")
      : t("analysis.none");

  return (
    <section ref={ref} className={styles.panel} aria-labelledby="stats-title">
      <h2 id="stats-title">{t("analysis.statsTitle")}</h2>
      <div className={styles.block}>
        <div className={styles.blockHead}>
          <h3>{t("analysis.composition", { count: total })}</h3>
          <span className={styles.legend}>
            {(["monster", "spell", "trap"] as const).map((kind) => (
              <span key={kind}>
                <i data-kind={kind} />
                {t(`deck.legend.${kind}`)} {stats.composition[kind]}
              </span>
            ))}
          </span>
        </div>
        <div className={styles.bar}>
          {segments.map((kind) => {
            const label = t("analysis.segment", {
              label: t(`deck.legend.${kind}`),
              count: stats.composition[kind],
              share: percent.format(stats.composition[kind] / total),
            });
            return (
              <button
                key={kind}
                type="button"
                data-kind={kind}
                aria-label={label}
                style={{ flex: stats.composition[kind] }}
                onMouseEnter={() => setTip(label)}
                onMouseLeave={() => setTip(null)}
                onFocus={() => setTip(label)}
                onBlur={() => setTip(null)}
              />
            );
          })}
          {tip && (
            <div role="status" className={styles.tip}>
              {tip}
            </div>
          )}
        </div>
      </div>

      <div className={styles.block}>
        <div className={styles.blockHead}>
          <h3>{t("analysis.levels")}</h3>
          <span className={styles.secondary}>{t("analysis.tributes", stats.tributes)}</span>
        </div>
        <Levels levels={stats.levels} highest={highest} />
        <details className={styles.details}>
          <summary>{t("analysis.table")}</summary>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("analysis.level")}</th>
                <th scope="col" className={styles.number}>
                  {t("analysis.monsters")}
                </th>
              </tr>
            </thead>
            <tbody>
              {levelEntries(stats.levels).map(({ level, count }) => (
                <tr key={level}>
                  <th scope="row">{level}</th>
                  <td className={styles.number}>{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <p className={styles.secondary}>
          {t("analysis.attributes")}:{" "}
          {list(stats.attributes, (v) => t(`values.attribute.${v}`, { defaultValue: v }))}
        </p>
        <p className={styles.secondary}>
          {t("analysis.races")}:{" "}
          {list(stats.races, (v) => t(`values.race.${v}`, { defaultValue: v }))}
        </p>
        <p className={styles.secondary}>
          {t("analysis.spells")}:{" "}
          {list(stats.spells, (v) => t(`values.spellTrap.${v}`, { defaultValue: v }))} ·{" "}
          {t("analysis.traps")}:{" "}
          {list(stats.traps, (v) => t(`values.spellTrap.${v}`, { defaultValue: v }))}
        </p>
        <p className={styles.secondary}>
          {t("analysis.extra")}:{" "}
          {list(stats.extra, (v) => t(`search.monsterTypes.${v}`, { defaultValue: v }))}
        </p>
      </div>
    </section>
  );
}

function Levels({ levels, highest }: { levels: number[]; highest: number }) {
  const { t } = useTranslation();
  const [active, setActive] = useState<number | null>(null);
  const columns = { gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))` };
  return (
    <>
      <div className={styles.chart} style={columns}>
        {levelEntries(levels).map(({ level, count }) => {
          const tip = t("analysis.levelTip", { level, count });
          return (
            <div key={level} className={styles.column}>
              {active === level && (
                <div
                  role="status"
                  className={styles.columnTip}
                  style={{ bottom: `${(count / highest) * BAR_HEIGHT + 26}px` }}
                >
                  {tip}
                </div>
              )}
              {count === highest && <span className={styles.peak}>{count}</span>}
              <button
                type="button"
                aria-label={tip}
                className={styles.columnBar}
                style={{ height: `${(count / highest) * BAR_HEIGHT}px` }}
                onMouseEnter={() => setActive(level)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(level)}
                onBlur={() => setActive(null)}
              />
            </div>
          );
        })}
      </div>
      <div className={styles.axis} style={columns} aria-hidden="true">
        {levelEntries(levels).map(({ level }) => (
          <span key={level}>{level}</span>
        ))}
      </div>
    </>
  );
}

const levelEntries = (levels: number[]) =>
  levels.map((count, index) => ({ level: index + 1, count }));

function names(ids: number[], cards: Cards, language: string): string {
  const list = ids.map((id) => (cards[id] ? cardName(cards[id], language) : `#${id}`));
  return new Intl.ListFormat(language === "en" ? "en" : "it", { type: "disjunction" }).format(list);
}

function Odds() {
  const { t, i18n } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const deckId = useDeckStore((state) => state.deckId);
  const main = useDeckStore((state) => state.sections.main);
  const cards = useDeckStore((state) => state.cards);
  const rows = useOddsStore((state) =>
    deckId === null ? NO_ROWS : (state.rows[deckId] ?? NO_ROWS),
  );
  const { add, remove, ensure } = useOddsStore();

  useEffect(() => {
    if (deckId !== null) ensure(deckId);
  }, [deckId, ensure]);
  const [adding, setAdding] = useState(false);
  const percent = new Intl.NumberFormat(i18n.language === "en" ? "en" : "it", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const copies = (ids: number[]) => main.filter((id) => ids.includes(id)).length;
  const count = (category: "monster" | "spell" | "trap") =>
    main.filter((id) => cards[id]?.category === category).length;
  const defaults = [
    { label: t("analysis.anyMonster"), copies: count("monster") },
    { label: t("analysis.anySpell"), copies: count("spell") },
    { label: t("analysis.anyTrap"), copies: count("trap") },
  ].filter((row) => row.copies > 0);
  const cells = (copiesInDeck: number, min: number) => (
    <>
      <td className={styles.number}>{copiesInDeck}</td>
      <td className={styles.number}>
        {percent.format(atLeast(main.length, copiesInDeck, HAND_FIRST, min))}
      </td>
      <td className={styles.number}>
        {percent.format(atLeast(main.length, copiesInDeck, HAND_SECOND, min))}
      </td>
    </>
  );

  return (
    <section className={styles.panel} aria-labelledby="odds-title">
      <h3 id="odds-title" className={styles.oddsTitle}>
        {t("analysis.oddsTitle")}
      </h3>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.wide}>
              {t("analysis.cardOrGroup")}
            </th>
            <th scope="col" className={styles.number}>
              {t("analysis.copies")}
            </th>
            <th scope="col" className={styles.number}>
              {t("analysis.goFirst")}
            </th>
            <th scope="col" className={styles.number}>
              {t("analysis.goSecond")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const list = names(row.cards, cards, cardsLanguage);
            const label = row.min > 1 ? t("analysis.atLeast", { cards: list, min: row.min }) : list;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added or removed, never reordered
              <tr key={`${index}-${row.cards.join("-")}`}>
                <th scope="row">
                  <span className={styles.oddsName}>
                    {label}
                    <button
                      type="button"
                      className={styles.remove}
                      aria-label={t("analysis.remove", { name: label })}
                      onClick={() => deckId !== null && remove(deckId, index)}
                    >
                      ×
                    </button>
                  </span>
                </th>
                {cells(copies(row.cards), row.min)}
              </tr>
            );
          })}
          {defaults.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {cells(row.copies, 1)}
            </tr>
          ))}
        </tbody>
      </table>
      {adding && deckId !== null ? (
        <AddOdds
          onCancel={() => setAdding(false)}
          onAdd={(row) => {
            add(deckId, row);
            setAdding(false);
          }}
        />
      ) : (
        <Button className={styles.start} onClick={() => setAdding(true)}>
          {t("analysis.add")}
        </Button>
      )}
    </section>
  );
}

function AddOdds({ onAdd, onCancel }: { onAdd: (row: OddsRow) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const main = useDeckStore((state) => state.sections.main);
  const cards = useDeckStore((state) => state.cards);
  const [picked, setPicked] = useState<number[]>([]);
  const [min, setMin] = useState(1);
  const unique = [...new Set(main)];
  const available = main.filter((id) => picked.includes(id)).length;

  return (
    <div className={styles.adder}>
      <p className={styles.secondary}>{t("analysis.addTitle")}</p>
      <div className={styles.chips}>
        {unique.map((id) => {
          const on = picked.includes(id);
          const card = cards[id];
          return (
            <button
              key={id}
              type="button"
              className={styles.chip}
              aria-pressed={on}
              onClick={() => setPicked(on ? picked.filter((p) => p !== id) : [...picked, id])}
            >
              {card ? cardName(card, cardsLanguage) : `#${id}`} ×
              {main.filter((m) => m === id).length}
            </button>
          );
        })}
      </div>
      <div className={styles.adderActions}>
        <span className={styles.secondary}>{t("analysis.minimum")}</span>
        <NumberField
          label={t("analysis.minimum")}
          value={min}
          min={1}
          max={Math.max(1, available)}
          onChange={setMin}
        />
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button
          variant="primary"
          disabled={picked.length === 0}
          onClick={() => onAdd({ cards: picked, min: Math.min(min, Math.max(1, available)) })}
        >
          {t("analysis.confirmAdd")}
        </Button>
      </div>
    </div>
  );
}
