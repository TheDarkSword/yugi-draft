import { type KeyboardEvent, type MouseEvent, type PointerEvent, useState } from "react";
import type { CardEntry } from "../../shared/bindings/CardEntry";
import type { Rarity } from "../../shared/bindings/Rarity";
import { type CardImageKind, cardImageUrl } from "../../shared/cardImage";
import { useCardLanguage } from "../../shared/preferences";
import { cardName } from "./cardName";
import styles from "./cards.module.css";
import { LimitBadge } from "./LimitBadge";
import { sortByRarityThenName } from "./sortCards";
import { useCardViewer } from "./viewerStore";

export type TileProps = {
  id: number;
  name: string | undefined;
  rarity: Rarity | null;
  qty?: number;
  limit?: number | null;
  dimmed?: boolean;
  selected?: boolean;
  counter?: { text: string; muted: boolean };
  problem?: "missing" | "over" | null;
  /** Picked up and being dragged: the slot stays, empty, until the card lands. */
  lifted?: boolean;
  accessibleName?: string | undefined;
  /** The full image, for tiles shown large enough that the thumbnail would look soft. */
  image?: CardImageKind;
  index?: number;
  tabIndex?: number;
  onClick?: () => void;
  onContextMenu?: (event: MouseEvent) => void;
  onMouseDown?: (event: MouseEvent) => void;
  onPointerDown?: (event: PointerEvent) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
};

export function CardTile({
  id,
  name,
  rarity,
  qty = 0,
  limit = null,
  dimmed = false,
  selected,
  counter,
  problem = null,
  lifted = false,
  accessibleName,
  image = "thumb",
  index,
  tabIndex,
  onClick,
  ...handlers
}: TileProps) {
  const [missing, setMissing] = useState(false);
  const shownRarity = rarity ?? "N";
  const label = name ?? `#${id}`;
  const body = (
    <>
      {missing ? (
        <span className={styles.placeholder}>{label}</span>
      ) : (
        <img
          src={cardImageUrl(id, image)}
          alt={label}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setMissing(true)}
        />
      )}
      <span className={styles.rarity} data-rarity={shownRarity}>
        {shownRarity}
      </span>
      {limit !== null && <LimitBadge limit={limit} />}
      {counter ? (
        <span className={styles.qty} data-muted={counter.muted}>
          {counter.text}
        </span>
      ) : (
        qty > 1 && <span className={styles.qty}>×{qty}</span>
      )}
      {problem && (
        <span className={styles.problem} aria-hidden="true">
          !
        </span>
      )}
    </>
  );
  const common = {
    className: styles.tile,
    "data-dimmed": dimmed,
    "data-selected": selected ?? false,
    "data-problem": problem ?? undefined,
    "data-lifted": lifted || undefined,
    "data-shine": shownRarity === "SR" || shownRarity === "UR" ? shownRarity : undefined,
    "data-index": index,
  };
  return onClick ? (
    <button
      type="button"
      {...common}
      {...handlers}
      tabIndex={tabIndex}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={accessibleName ?? label}
    >
      {body}
    </button>
  ) : (
    <figure {...common}>{body}</figure>
  );
}

export function entryTile(card: CardEntry, language: string, showQty = true): TileProps {
  return {
    id: card.id,
    name: cardName(card, language),
    rarity: card.rarity,
    qty: showQty ? card.qty : 0,
  };
}

/** The cards of a box or of the collection; a click shows one large, among the others. */
export function CardGrid({ cards, showQty = true }: { cards: CardEntry[]; showQty?: boolean }) {
  const cardsLanguage = useCardLanguage();
  const sorted = sortByRarityThenName(cards, cardsLanguage);
  const ids = sorted.map((card) => card.id);
  return (
    <ul className={styles.grid}>
      {sorted.map((card, index) => (
        <li key={card.id}>
          <CardTile
            {...entryTile(card, cardsLanguage, showQty)}
            onClick={() => useCardViewer.getState().show(ids, index)}
          />
        </li>
      ))}
    </ul>
  );
}
