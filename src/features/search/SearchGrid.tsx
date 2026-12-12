import { useVirtualizer } from "@tanstack/react-virtual";
import { type KeyboardEvent, memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SearchHit } from "../../shared/bindings/SearchHit";
import { CardTile } from "../cards/CardTile";
import { useCardName } from "../cards/cardNames";
import { arrowTarget, focusCard } from "../cards/gridKeys";
import { useDeckStore, useDeckUsage } from "../decks/deckStore";
import { onRightClick } from "../decks/doubleRightClick";
import { startCardDrag } from "../decks/drag";
import styles from "./search.module.css";

const MIN_TILE = 72;
const GAP = 8;
const CARD_RATIO = 391 / 268;

type Props = { hits: SearchHit[]; selected: number | null; onSelect: (id: number) => void };

export function SearchGrid({ hits, selected, onSelect }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const used = useDeckUsage();

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const columns = Math.max(1, Math.floor((width + GAP) / (MIN_TILE + GAP)));
  const tileWidth = width > 0 ? (width - GAP * (columns - 1)) / columns : MIN_TILE;
  const rowHeight = Math.round(tileWidth * CARD_RATIO) + GAP;
  const rows = Math.ceil(hits.length / columns);

  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 3,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: row positions must be recomputed when the tile size changes
  useLayoutEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowHeight]);

  const tabbable = Math.max(
    0,
    hits.findIndex((hit) => hit.id === selected),
  );
  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const next = arrowTarget(event, columns, hits.length);
      const hit = next === null ? undefined : hits[next];
      if (next === null || !hit) return;
      onSelect(hit.id);
      virtualizer.scrollToIndex(Math.floor(next / columns));
      focusCard(scroller.current, next);
    },
    [columns, hits, onSelect, virtualizer],
  );

  return (
    <div ref={scroller} className={styles.scroller} data-results>
      <div className={styles.canvas} style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((row) => (
          <div
            key={row.key}
            className={styles.row}
            style={{
              transform: `translateY(${row.start}px)`,
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              height: rowHeight - GAP,
            }}
          >
            {hits.slice(row.index * columns, (row.index + 1) * columns).map((hit, column) => (
              <HitTile
                key={hit.id}
                index={row.index * columns + column}
                tabbable={row.index * columns + column === tabbable}
                onKeyDown={onKeyDown}
                hit={hit}
                used={used.get(hit.id) ?? 0}
                selected={hit.id === selected}
                onSelect={onSelect}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const HitTile = memo(function HitTile({
  hit,
  index,
  tabbable,
  onKeyDown,
  used,
  selected,
  onSelect,
}: {
  hit: SearchHit;
  index: number;
  tabbable: boolean;
  onKeyDown: (event: KeyboardEvent) => void;
  used: number;
  selected: boolean;
  onSelect: (id: number) => void;
}) {
  const { t } = useTranslation();
  const name = useCardName(hit.id);
  const add = (side: boolean) => {
    onSelect(hit.id);
    void useDeckStore.getState().add(hit.id, side);
  };
  return (
    <CardTile
      id={hit.id}
      name={name}
      rarity={hit.rarity}
      limit={hit.limit}
      dimmed={hit.qty === 0}
      selected={selected}
      index={index}
      tabIndex={tabbable ? 0 : -1}
      onKeyDown={onKeyDown}
      counter={
        hit.qty === 0
          ? { text: t("search.notOwned"), muted: true }
          : { text: `${used}/${hit.qty}`, muted: used >= hit.qty }
      }
      onClick={() => onSelect(hit.id)}
      onDoubleClick={(event) => {
        event.preventDefault();
        add(false);
      }}
      onContextMenu={(event) => onRightClick(event, `result:${hit.id}`, () => add(true))}
      onPointerDown={(event) => startCardDrag(event, hit.id, null, () => onSelect(hit.id))}
    />
  );
});
