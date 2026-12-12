import { useVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useRef, useState } from "react";
import type { SearchHit } from "../../shared/bindings/SearchHit";
import { CardTile } from "../cards/CardTile";
import { useCardName } from "../cards/cardNames";
import styles from "./search.module.css";

const MIN_TILE = 96;
const GAP = 8;
const CARD_RATIO = 391 / 268;

type Props = { hits: SearchHit[]; selected: number | null; onSelect: (id: number) => void };

export function SearchGrid({ hits, selected, onSelect }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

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

  return (
    <div ref={scroller} className={styles.scroller}>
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
            {hits.slice(row.index * columns, (row.index + 1) * columns).map((hit) => (
              <HitTile key={hit.id} hit={hit} selected={hit.id === selected} onSelect={onSelect} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function HitTile({
  hit,
  selected,
  onSelect,
}: {
  hit: SearchHit;
  selected: boolean;
  onSelect: (id: number) => void;
}) {
  const name = useCardName(hit.id);
  return (
    <CardTile
      id={hit.id}
      name={name}
      rarity={hit.rarity}
      qty={hit.qty}
      isNew={hit.isNew}
      limit={hit.limit}
      dimmed={hit.qty === 0}
      selected={selected}
      onClick={() => onSelect(hit.id)}
    />
  );
}
