import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { CardDetail } from "../../shared/bindings/CardDetail";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import { cardImageUrl } from "../../shared/cardImage";
import { useAsync } from "../../shared/hooks/useAsync";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import styles from "./detail.module.css";

export function CardDetailPanel({ id }: { id: number | null }) {
  const { t } = useTranslation();
  const card = useAsync(
    () => (id === null ? Promise.resolve(null) : commands.cardDetail(id)),
    [id],
  );

  if (id === null) return <aside className={styles.panel}>{t("detail.empty")}</aside>;
  return (
    <aside className={styles.panel} aria-live="polite">
      <ErrorMessage error={card.error} />
      {card.data && <Detail card={card.data} />}
    </aside>
  );
}

function Detail({ card }: { card: OwnedCard }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language === "en";
  const { detail } = card;
  const name = en ? detail.nameEn : (detail.nameIt ?? detail.nameEn);
  const description = en ? detail.descEn : (detail.descIt ?? detail.descEn);
  const treatedAs = en ? detail.treatedAsEn : (detail.treatedAsIt ?? detail.treatedAsEn);

  return (
    <>
      <img className={styles.image} src={cardImageUrl(detail.id, "full")} alt={name} />
      <h2 className={styles.name}>{name}</h2>
      {!en && detail.nameIt && <p className={styles.alt}>{detail.nameEn}</p>}
      <p className={styles.tags}>
        <span className={styles.rarity} data-rarity={detail.rarity ?? "N"}>
          {detail.rarity ?? "N"}
        </span>
        <span>{typeLine(detail, t)}</span>
      </p>
      {detail.atk !== null && <p className={styles.stats}>{stats(detail)}</p>}
      <p className={styles.description}>{description}</p>
      <dl className={styles.facts}>
        <div>
          <dt>{t("detail.owned")}</dt>
          <dd>{card.owned}</dd>
        </div>
        <div>
          <dt>{t("detail.limit")}</dt>
          <dd>{card.limit === null ? t("search.limit.3") : t(`search.limit.${card.limit}`)}</dd>
        </div>
        {card.obtained !== null && (
          <div>
            <dt>{t("detail.obtained")}</dt>
            <dd>
              {card.obtained
                ? t("search.importOption", {
                    episode: card.obtained.episode,
                    set: card.obtained.setCode ?? "",
                  })
                : t("detail.byHand")}
            </dd>
          </div>
        )}
      </dl>
      {treatedAs && <p className={styles.note}>{t("detail.treatedAs", { name: treatedAs })}</p>}
      {!detail.exportable && <p className={styles.note}>{t("detail.notExportable")}</p>}
    </>
  );
}

function typeLine(card: CardDetail, t: TFunction) {
  const parts: string[] = [];
  if (card.attribute)
    parts.push(t(`values.attribute.${card.attribute}`, { defaultValue: card.attribute }));
  if (card.frameType === "spell" || card.frameType === "trap") {
    parts.push(t(`search.categories.${card.frameType}`));
    if (card.race) parts.push(t(`values.spellTrap.${card.race}`, { defaultValue: card.race }));
  } else {
    if (card.race) parts.push(t(`values.race.${card.race}`, { defaultValue: card.race }));
    if (card.linkVal !== null) parts.push(`Link ${card.linkVal}`);
    else if (card.level !== null)
      parts.push(`${card.frameType.startsWith("xyz") ? "☆" : "★"} ${card.level}`);
  }
  return parts.join(" · ");
}

function stats(card: CardDetail) {
  const atk = card.atk === -1 ? "?" : card.atk;
  if (card.linkVal !== null) return `ATK ${atk}`;
  const def = card.def === -1 ? "?" : card.def;
  return `ATK ${atk} · DEF ${def}`;
}
