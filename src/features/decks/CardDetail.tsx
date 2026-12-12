import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { CardDetail as Detail } from "../../shared/bindings/CardDetail";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import { cardImageUrl } from "../../shared/cardImage";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/i18n/languageStore";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { useSearchStore } from "../search/searchStore";
import styles from "./CardDetail.module.css";
import { copiesOf, SECTION_MAX, sideMove, targetSection, whyNot } from "./deckRules";
import { useDeckStore } from "./deckStore";
import { blockedText } from "./deckText";

const abilities = ["Tuner", "Flip", "Gemini", "Spirit", "Toon", "Union"];

export function CardDetail({ id }: { id: number | null }) {
  const { t } = useTranslation();
  const card = useAsync(
    () => (id === null ? Promise.resolve(null) : commands.cardDetail(id)),
    [id],
  );
  const ensureCards = useDeckStore((state) => state.ensureCards);

  useEffect(() => {
    if (id !== null) ensureCards([id]).catch(() => {});
  }, [id, ensureCards]);

  if (id === null)
    return (
      <aside className={styles.panel} aria-label={t("detail.label")}>
        <p className={styles.empty}>{t("detail.empty")}</p>
      </aside>
    );
  return (
    <aside className={styles.panel} aria-label={t("detail.label")} aria-live="polite">
      <ErrorMessage error={card.error} />
      {card.data && <Content card={card.data} />}
    </aside>
  );
}

function Content({ card }: { card: OwnedCard }) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const en = cardsLanguage === "en";
  const { detail } = card;
  const name = en ? detail.nameEn : (detail.nameIt ?? detail.nameEn);
  const description = en ? detail.descEn : (detail.descIt ?? detail.descEn);
  const treatedAs = en ? detail.treatedAsEn : (detail.treatedAsIt ?? detail.treatedAsEn);
  const rarity = detail.rarity ?? "N";

  const { sections, cards, coverCardId, deckId, add, removeCopy, moveSide, setCover } =
    useDeckStore();
  const from = useSearchStore((state) =>
    state.selected === detail.id ? state.selectedFrom : null,
  );
  const deckCard = cards[detail.id];
  const used = copiesOf(sections, detail.id);
  const blocked = deckCard
    ? whyNot(sections, cards, deckCard, targetSection(deckCard, false))
    : { kind: "notOwned" as const };
  const move = sideMove(sections, detail.id, from);
  const back = deckCard ? targetSection(deckCard, false) : "main";
  const moveTarget = move.kind === "toDeck" ? back : "side";
  const moveBlocked =
    move.kind === "addSide"
      ? deckCard
        ? whyNot(sections, cards, deckCard, "side")
        : blocked
      : sections[moveTarget].length >= SECTION_MAX[moveTarget]
        ? ({ kind: "full", section: moveTarget } as const)
        : null;
  const max = deckCard ? Math.min(deckCard.owned, deckCard.max) : 0;
  const isCover = coverCardId === detail.id;

  return (
    <>
      <div
        key={detail.id}
        className={styles.art}
        data-shine={rarity === "SR" || rarity === "UR" ? rarity : undefined}
      >
        <img src={cardImageUrl(detail.id, "full")} alt={name} />
        <span className={styles.badge} data-rarity={rarity}>
          {rarity}
        </span>
      </div>
      <h2 className={styles.name}>{name}</h2>
      <div className={styles.tags}>
        <span className={styles.rarity} data-rarity={rarity}>
          {t(`deck.rarity.${rarity}`)}
        </span>
        {card.limit !== null && card.limit < 3 && (
          <span className={styles.ban}>{t(`deck.ban.${card.limit}`)}</span>
        )}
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
      <div className={styles.tiles}>
        <div>
          <strong>{card.owned}</strong>
          <span>{t("deck.owned")}</span>
        </div>
        <div>
          <strong>{used}</strong>
          <span>{t("deck.inDeck")}</span>
        </div>
        <div>
          <strong>{max}</strong>
          <span>{t("deck.max")}</span>
        </div>
      </div>
      {(card.obtained || card.byHand) && (
        <p className={styles.source}>
          {!card.obtained
            ? t("deck.byHand")
            : card.obtained.setCode
              ? t("deck.obtained", { episode: card.obtained.episode, set: card.obtained.setCode })
              : t("deck.obtainedNoSet", { episode: card.obtained.episode })}
        </p>
      )}
      {treatedAs && <p className={styles.note}>{t("detail.treatedAs", { name: treatedAs })}</p>}
      {!detail.exportable && <p className={styles.note}>{t("detail.notExportable")}</p>}
      <div className={styles.actions}>
        <Button
          variant="primary"
          className={styles.grow}
          disabled={blocked !== null}
          title={t("deck.addHint")}
          onClick={() => void add(detail.id)}
        >
          {t("deck.add")}
        </Button>
        <Button
          disabled={moveBlocked !== null}
          title={
            moveBlocked
              ? blockedText(moveBlocked, t)
              : t(move.kind === "addSide" ? "deck.sideHint" : `deck.moveHint.${moveTarget}`)
          }
          onClick={() => void moveSide(detail.id, from)}
        >
          {t(`deck.moveTo.${moveTarget}`)}
        </Button>
        <Button
          disabled={used === 0}
          title={t("deck.removeHint")}
          onClick={() => removeCopy(detail.id, from)}
        >
          {t("deck.remove")}
        </Button>
        <Button
          className={styles.cover}
          aria-label={isCover ? t("deck.isCover") : t("deck.cover")}
          aria-pressed={isCover}
          title={isCover ? t("deck.isCover") : t("deck.cover")}
          disabled={deckId === null || (used === 0 && !isCover)}
          onClick={() => void setCover(isCover ? null : detail.id)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill={isCover ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
          </svg>
        </Button>
      </div>
      <p className={styles.reason}>{blocked ? blockedText(blocked, t) : ""}</p>
    </>
  );
}

function typeText(card: Detail, t: TFunction): string {
  if (card.frameType === "spell" || card.frameType === "trap") {
    const kind = t(`search.categories.${card.frameType}`);
    return card.race
      ? `${kind} / ${t(`values.spellTrap.${card.race}`, { defaultValue: card.race })}`
      : kind;
  }
  const parts: string[] = [];
  if (card.race) parts.push(t(`values.race.${card.race}`, { defaultValue: card.race }));
  const frame = card.frameType.replace("_pendulum", "");
  parts.push(t(`search.monsterTypes.${frame}`, { defaultValue: frame }));
  if (card.frameType.endsWith("_pendulum")) parts.push(t("search.monsterTypes.pendulum"));
  for (const ability of abilities)
    if (card.typeLine.includes(ability)) parts.push(t(`search.abilities.${ability.toLowerCase()}`));
  return parts.join(" / ");
}

function levelText(card: Detail): string | null {
  if (card.linkVal !== null) return `LINK-${card.linkVal}`;
  if (card.level === null) return null;
  return `${card.frameType.startsWith("xyz") ? "☆" : "★"} ${card.level}`;
}

function statsText(card: Detail): string {
  const atk = card.atk === -1 ? "?" : card.atk;
  if (card.linkVal !== null) return `ATK ${atk}`;
  const def = card.def === -1 ? "?" : card.def;
  return `ATK ${atk} · DEF ${def}`;
}
