import { useTranslation } from "react-i18next";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import styles from "./cards.module.css";

type Kind = Pick<DeckCard, "category" | "frameType" | "race">;

/** A tag coloured like the card: its frame for a monster, Spell or Trap otherwise. */
export function KindTag({ card }: { card: Kind }) {
  const { t } = useTranslation();
  const monster = card.category === "monster";
  const frame = card.frameType.replace("_pendulum", "");
  const pendulum = card.frameType.endsWith("_pendulum");
  const kinds = monster
    ? [
        t(`search.monsterTypes.${frame}`, { defaultValue: frame }),
        pendulum ? t("search.monsterTypes.pendulum") : null,
      ]
    : [card.race && t(`values.spellTrap.${card.race}`, { defaultValue: card.race })];
  const title = [t(`search.categories.${card.category}`), ...kinds].filter(Boolean).join(" · ");
  return (
    <b
      className={styles.kindTag}
      data-kind={monster ? frame : card.category}
      data-pendulum={pendulum || undefined}
      role="img"
      aria-label={title}
      title={title}
    />
  );
}
