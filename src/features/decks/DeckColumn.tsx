import {
  type KeyboardEvent,
  type MouseEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { Section } from "../../shared/bindings/Section";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { CardTile } from "../cards/CardTile";
import { cardName } from "../cards/cardName";
import { arrowTarget, focusCard } from "../cards/gridKeys";
import { useSearchStore } from "../search/searchStore";
import styles from "./DeckColumn.module.css";
import { MAIN_MIN, mainCounts, SECTION_MAX, type Slot, slotProblems } from "./deckRules";
import { useDeckStore } from "./deckStore";
import { startCardDrag, useDragStore } from "./drag";
import { useDeckActions } from "./useDeckActions";

export function DeckColumn() {
  const { t } = useTranslation();
  const list = useDeckStore((state) => state.list);
  const actions = useDeckActions();

  if (list !== null && list.length === 0)
    return (
      <section className={styles.column} aria-label={t("deck.title")}>
        <div className={styles.emptyDecks}>
          <h2>{t("deck.emptyTitle")}</h2>
          <p>{t("deck.emptyBody")}</p>
          <div>
            <Button variant="primary" onClick={actions.newDeck} data-tutorial="deck-new">
              {t("deck.new")}
            </Button>
            <Button onClick={() => void actions.loadYdk()}>{t("deck.load")}</Button>
          </div>
        </div>
        {actions.dialogs}
      </section>
    );

  return <Zones />;
}

const RATIO = 391 / 268;
const ZONE_CHROME = 60;
const ZONE_GAP = 12;
const SIDE_COLUMNS = 15;
const MIN_CARD = 40;

function zoneLayout(width: number, height: number, mainCount: number) {
  const inner = width - 30;
  const fitting = Math.max(10, Math.floor((inner + 6) / (MIN_CARD + 6)));
  const columns = Math.min(Math.max(10, Math.ceil(mainCount / 4)), fitting);
  const rows = Math.ceil(Math.max(mainCount, MAIN_MIN) / columns);
  const smallHeight = ((inner - (SIDE_COLUMNS - 1) * 5) / SIDE_COLUMNS) * RATIO;
  const mainSpace = height - 3 * ZONE_CHROME - 2 * ZONE_GAP - 2 * smallHeight;
  const byHeight = (mainSpace - (rows - 1) * 6) / rows / RATIO;
  const byWidth = (inner - (columns - 1) * 6) / columns;
  return { columns, byWidth, byHeight };
}

/** The width at which a 40-card Main Deck fills the column both ways; wider only leaves room. */
export function deckFitWidth(height: number): number {
  let low = 0;
  let high = 4000;
  for (let step = 0; step < 24; step++) {
    const middle = (low + high) / 2;
    const { byWidth, byHeight } = zoneLayout(middle, height, MAIN_MIN);
    if (byWidth < byHeight) low = middle;
    else high = middle;
  }
  return Math.ceil(low);
}

/** Main Deck cards shrink with the window height too, so all three zones fit without scrolling. */
function Zones() {
  const { t } = useTranslation();
  const column = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const mainCount = useDeckStore((state) => state.sections.main.length);

  useLayoutEffect(() => {
    const node = column.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { columns, byWidth, byHeight } = zoneLayout(size.width, size.height, mainCount);
  const cardWidth = size.width > 0 ? Math.max(MIN_CARD, Math.min(byWidth, byHeight)) : null;

  return (
    <section ref={column} className={styles.column} aria-label={t("deck.title")} data-deck-area>
      <Zone section="main" columns={columns} cardWidth={cardWidth} />
      <Zone section="extra" columns={SIDE_COLUMNS} cardWidth={null} />
      <Zone section="side" columns={SIDE_COLUMNS} cardWidth={null} />
    </section>
  );
}

function Zone({
  section,
  columns,
  cardWidth,
}: {
  section: Section;
  columns: number;
  cardWidth: number | null;
}) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const sections = useDeckStore((state) => state.sections);
  const cards = useDeckStore((state) => state.cards);
  const removeSlot = useDeckStore((state) => state.removeSlot);
  const over = useDragStore((state) => state.over === section);
  const lifted = useDragStore((state) =>
    state.drag?.from?.section === section ? state.drag.from.index : -1,
  );
  const selected = useSearchStore((state) => state.selected);
  const select = useSearchStore((state) => state.select);
  const problems = useMemo(() => slotProblems(sections, cards), [sections, cards]);

  const ids = sections[section];
  const main = section === "main";
  const grid = useRef<HTMLDivElement>(null);
  const selectedIndex = ids.indexOf(selected ?? -1);
  const tabbable = Math.max(selectedIndex, 0);
  const empty = Math.max(0, (main ? MAIN_MIN : SECTION_MAX[section]) - ids.length);
  const bad = main
    ? ids.length < MAIN_MIN || ids.length > SECTION_MAX.main
    : ids.length > SECTION_MAX[section];
  const counts = main ? mainCounts(sections, cards) : null;

  const slotHandlers = (slot: Slot, id: number) => ({
    onClick: () => select(id, slot.section),
    onContextMenu: (event: MouseEvent) => {
      event.preventDefault();
      select(id, slot.section);
      removeSlot(slot);
    },
    onMouseDown: (event: MouseEvent) => {
      if (event.button !== 1) return;
      event.preventDefault();
      select(id, slot.section);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        removeSlot(slot);
        return;
      }
      const next = arrowTarget(event, columns, ids.length);
      const target = next === null ? undefined : ids[next];
      if (next === null || target === undefined) return;
      select(target, section);
      focusCard(grid.current, next);
    },
  });

  return (
    <div className={styles.zone} data-drop-section={section} data-over={over}>
      <div className={styles.head}>
        <span className={styles.title}>{t(`deck.sections.${section}`)}</span>
        <span className={styles.count} data-main={main} data-bad={bad}>
          {ids.length}
          <span>{main ? " / 40–60" : " / 15"}</span>
        </span>
        {counts && (
          <span className={styles.legend}>
            {(["monster", "spell", "trap"] as const).map((kind) => (
              <span key={kind}>
                <i data-kind={kind} />
                {t(`deck.legend.${kind}`)} <b>{counts[kind]}</b>
              </span>
            ))}
          </span>
        )}
      </div>
      <div
        ref={grid}
        className={styles.grid}
        data-main={main}
        style={{
          gridTemplateColumns:
            cardWidth === null
              ? `repeat(${columns}, minmax(0, 1fr))`
              : `repeat(${columns}, ${cardWidth}px)`,
        }}
      >
        {copies(ids).map(({ id, index, key }) => {
          const card = cards[id];
          const name = card ? cardName(card, cardsLanguage) : undefined;
          const problem = problems[section][index] ?? null;
          const note =
            problem === "missing"
              ? t("deck.slotMissing")
              : problem === "over"
                ? t("deck.slotOver")
                : null;
          const slot = { section, index };
          return (
            <CardTile
              key={key}
              id={id}
              name={name}
              rarity={card?.rarity ?? null}
              limit={card?.limit ?? null}
              selected={id === selected}
              index={index}
              tabIndex={index === tabbable ? 0 : -1}
              problem={problem}
              lifted={index === lifted}
              accessibleName={note ? `${name ?? `#${id}`} · ${note}` : name}
              onPointerDown={(event) =>
                startCardDrag(event, id, slot, () => select(id, slot.section))
              }
              {...slotHandlers(slot, id)}
            />
          );
        })}
        {Array.from({ length: empty }, (_, i) => ids.length + i).map((position) => (
          <div key={position} className={styles.slot} />
        ))}
        {main && ids.length === 0 && <p className={styles.hint}>{t("deck.emptyMain")}</p>}
      </div>
    </div>
  );
}

/** Keys that stay with a copy while cards before it are added or removed. */
function copies(ids: number[]) {
  const seen = new Map<number, number>();
  return ids.map((id, index) => {
    const copy = (seen.get(id) ?? 0) + 1;
    seen.set(id, copy);
    return { id, index, key: `${id}:${copy}` };
  });
}
