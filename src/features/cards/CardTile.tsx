import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CardEntry } from "../../shared/bindings/CardEntry";
import type { Rarity } from "../../shared/bindings/Rarity";
import { cardImageUrl } from "../../shared/cardImage";
import { cardName } from "./cardName";
import styles from "./cards.module.css";

export type TileProps = {
  id: number;
  name: string | undefined;
  rarity: Rarity | null;
  qty?: number;
  isNew?: boolean;
  limit?: number | null;
  dimmed?: boolean;
  selected?: boolean;
  onClick?: () => void;
};

export function CardTile({
  id,
  name,
  rarity,
  qty = 0,
  isNew = false,
  limit = null,
  dimmed = false,
  selected = false,
  onClick,
}: TileProps) {
  const { t } = useTranslation();
  const [missing, setMissing] = useState(false);
  const shownRarity = rarity ?? "N";
  const label = name ?? `#${id}`;
  const body = (
    <>
      {missing ? (
        <span className={styles.placeholder}>{label}</span>
      ) : (
        <img
          src={cardImageUrl(id)}
          alt={label}
          loading="lazy"
          draggable={false}
          onError={() => setMissing(true)}
        />
      )}
      <span className={styles.rarity} data-rarity={shownRarity}>
        {shownRarity}
      </span>
      {limit !== null && (
        <span className={styles.limit} data-limit={limit} title={t(`search.limit.${limit}`)}>
          {limit === 0 ? "" : limit}
        </span>
      )}
      {isNew && <span className={styles.new}>{t("cards.new")}</span>}
      {qty > 1 && <span className={styles.qty}>×{qty}</span>}
    </>
  );
  const common = {
    className: styles.tile,
    "data-dimmed": dimmed,
    "data-selected": selected,
    title: label,
  };
  return onClick ? (
    <button type="button" {...common} onClick={onClick} aria-pressed={selected} aria-label={label}>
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
    isNew: card.isNew,
  };
}

export function CardGrid({ cards, showQty = true }: { cards: CardEntry[]; showQty?: boolean }) {
  const { i18n } = useTranslation();
  return (
    <ul className={styles.grid}>
      {cards.map((card) => (
        <li key={card.id}>
          <CardTile {...entryTile(card, i18n.language, showQty)} />
        </li>
      ))}
    </ul>
  );
}
