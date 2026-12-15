import { useTranslation } from "react-i18next";
import type { Rarity } from "../../shared/bindings/Rarity";
import styles from "./RarityPicker.module.css";

const RARITIES: Rarity[] = ["N", "R", "SR", "UR"];

/** The rarity a card has in the profile, as coloured tabs; `changed` once it differs from Master Duel's. */
export function RarityPicker({
  name,
  rarity,
  masterDuel,
  changed,
  onChange,
}: {
  name: string;
  rarity: Rarity;
  masterDuel: Rarity | null;
  changed: boolean;
  onChange: (rarity: Rarity | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.picker}>
      <fieldset className={styles.tabs} aria-label={t("rules.rarityOf", { name })}>
        {RARITIES.map((option) => (
          <button
            key={option}
            type="button"
            className={styles.tab}
            data-rarity={option}
            aria-pressed={option === rarity}
            onClick={() => {
              if (option === (masterDuel ?? "N")) onChange(null);
              else if (option !== rarity || !changed) onChange(option);
            }}
          >
            {option}
          </button>
        ))}
      </fieldset>
      <span className={styles.origin} data-changed={changed}>
        {changed
          ? t("rules.changedFrom", { rarity: masterDuel ?? "N" })
          : t("rules.fromMasterDuel")}
      </span>
    </div>
  );
}
