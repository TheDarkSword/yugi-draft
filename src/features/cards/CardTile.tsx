import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CardEntry } from "../../shared/bindings/CardEntry";
import { cardImageUrl } from "../../shared/cardImage";
import { cardName } from "./cardName";
import styles from "./cards.module.css";

type Props = { card: CardEntry; showQty?: boolean };

export function CardTile({ card, showQty = true }: Props) {
  const { t, i18n } = useTranslation();
  const [missing, setMissing] = useState(false);
  const name = cardName(card, i18n.language);
  const rarity = card.rarity ?? "N";

  return (
    <figure className={styles.tile} data-rarity={rarity} title={name}>
      {missing ? (
        <span className={styles.placeholder}>{name}</span>
      ) : (
        <img
          src={cardImageUrl(card.id)}
          alt={name}
          loading="lazy"
          onError={() => setMissing(true)}
        />
      )}
      <span className={styles.rarity} data-rarity={rarity}>
        {rarity}
      </span>
      {card.isNew && <span className={styles.new}>{t("cards.new")}</span>}
      {showQty && card.qty > 1 && <span className={styles.qty}>×{card.qty}</span>}
    </figure>
  );
}

export function CardGrid({ cards, showQty }: { cards: CardEntry[]; showQty?: boolean }) {
  return (
    <ul className={styles.grid}>
      {cards.map((card) => (
        <li key={card.id}>
          <CardTile card={card} {...(showQty === undefined ? {} : { showQty })} />
        </li>
      ))}
    </ul>
  );
}
