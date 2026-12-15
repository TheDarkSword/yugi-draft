import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { CardDetail } from "../../shared/bindings/CardDetail";
import type { Rarity } from "../../shared/bindings/Rarity";
import { cardImageUrl } from "../../shared/cardImage";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { levelText, statsText, typeText } from "../cards/cardText";
import styles from "../decks/CardDetail.module.css";

/** The card under the mouse during a Draft, as the Deck Builder's panel shows it. */
export function DraftCardPanel({ id, rarity }: { id: number | null; rarity: Rarity | null }) {
  const { t } = useTranslation();
  const card = useAsync(
    () => (id === null ? Promise.resolve(null) : commands.cardDetail(id)),
    [id],
  );
  const detail = card.data?.detail;
  const name = useCardText(detail).name;

  if (id === null || !detail)
    return (
      <aside className={styles.panel} aria-label={t("detail.label")}>
        <ErrorMessage error={card.error} />
        {!card.error && <p className={styles.empty}>{t("draft.hoverHint")}</p>}
      </aside>
    );
  const shown = rarity ?? detail.rarity ?? "N";
  return (
    <aside className={styles.panel} aria-label={t("detail.label")} aria-live="polite">
      <div
        key={detail.id}
        className={styles.art}
        data-shine={shown === "SR" || shown === "UR" ? shown : undefined}
      >
        <img src={cardImageUrl(detail.id, "full")} alt={name} />
        <span className={styles.badge} data-rarity={shown}>
          {shown}
        </span>
      </div>
      <CardFacts detail={detail} rarity={shown} />
    </aside>
  );
}

/** The name and effect in the language chosen for cards. */
export function useCardText(detail: CardDetail | undefined) {
  const en = useCardLanguage() === "en";
  if (!detail) return { name: "", description: "" };
  return {
    name: en ? detail.nameEn : (detail.nameIt ?? detail.nameEn),
    description: en ? detail.descEn : (detail.descIt ?? detail.descEn),
  };
}

/** Name, rarity, type, stats and effect of a card, below its picture. */
export function CardFacts({ detail, rarity }: { detail: CardDetail; rarity: Rarity }) {
  const { t } = useTranslation();
  const { name, description } = useCardText(detail);
  return (
    <>
      <h2 className={styles.name}>{name}</h2>
      <div className={styles.tags}>
        <span className={styles.rarity} data-rarity={rarity}>
          {t(`deck.rarity.${rarity}`)}
        </span>
        <span className={styles.type}>[{typeText(detail, t)}]</span>
      </div>
      {detail.atk !== null && (
        <div className={styles.stats}>
          {detail.attribute && (
            <span className={styles.chip}>
              {t(`values.attribute.${detail.attribute}`, { defaultValue: detail.attribute })}
            </span>
          )}
          {levelText(detail) && (
            <span className={styles.chip} data-level={detail.linkVal === null}>
              {levelText(detail)}
            </span>
          )}
          {detail.scale !== null && (
            <span className={styles.chip}>{t("deck.scale", { scale: detail.scale })}</span>
          )}
          <span className={styles.atk}>{statsText(detail)}</span>
        </div>
      )}
      <p className={styles.description}>{description}</p>
    </>
  );
}
