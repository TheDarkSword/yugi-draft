import type { CardEntry } from "../../shared/bindings/CardEntry";
import type { Rarity } from "../../shared/bindings/Rarity";
import type { RarityCounts } from "../../shared/bindings/RarityCounts";
import styles from "./cards.module.css";

const keys = ["ur", "sr", "r", "n"] as const;

/** Counts of the given cards by rarity: distinct cards, or every copy with `copies`. */
export function rarityCounts(cards: CardEntry[], copies: boolean): RarityCounts {
  const counts: RarityCounts = { ur: 0, sr: 0, r: 0, n: 0 };
  for (const card of cards) {
    const key = (card.rarity ?? "N").toLowerCase() as keyof RarityCounts;
    counts[key] += copies ? card.qty : 1;
  }
  return counts;
}

/** Master Duel rarity tabs with their counts; `label` says what is being counted. */
export function Rarities({ counts, label }: { counts: RarityCounts; label?: string }) {
  return (
    <div className={styles.rarityCounts}>
      {label && <span className={styles.rarityLabel}>{label}</span>}
      {keys.map((key) => (
        <span key={key} className={styles.rarityCount}>
          <b className={styles.rarityTab} data-rarity={key.toUpperCase()}>
            {key.toUpperCase()}
          </b>
          {counts[key]}
        </span>
      ))}
    </div>
  );
}

/** The coloured tab of one Master Duel rarity. */
export function RarityTab({ rarity }: { rarity: Rarity }) {
  return (
    <b className={styles.rarityTab} data-rarity={rarity}>
      {rarity}
    </b>
  );
}
