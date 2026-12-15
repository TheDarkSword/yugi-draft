import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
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
  const en = useCardLanguage() === "en";
  const card = useAsync(
    () => (id === null ? Promise.resolve(null) : commands.cardDetail(id)),
    [id],
  );
  const detail = card.data?.detail;

  if (id === null || !detail)
    return (
      <aside className={styles.panel} aria-label={t("detail.label")}>
        <ErrorMessage error={card.error} />
        {!card.error && <p className={styles.empty}>{t("draft.hoverHint")}</p>}
      </aside>
    );
  const shown = rarity ?? detail.rarity ?? "N";
  const name = en ? detail.nameEn : (detail.nameIt ?? detail.nameEn);
  const description = en ? detail.descEn : (detail.descIt ?? detail.descEn);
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
      <h2 className={styles.name}>{name}</h2>
      <div className={styles.tags}>
        <span className={styles.rarity} data-rarity={shown}>
          {t(`deck.rarity.${shown}`)}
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
    </aside>
  );
}
