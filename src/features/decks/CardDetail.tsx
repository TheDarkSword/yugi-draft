import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { isDraftProfile, useDraftProfile } from "../../app/profileKind";
import { commands } from "../../shared/api/commands";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import type { Section } from "../../shared/bindings/Section";
import { cardImageUrl } from "../../shared/cardImage";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { levelText, statsText, typeText } from "../cards/cardText";
import { useCardViewer } from "../cards/viewerStore";
import { useSearchStore } from "../search/searchStore";
import styles from "./CardDetail.module.css";
import { copiesOf, SECTION_MAX, sideMove, targetSection, whyNot } from "./deckRules";
import { useDeckStore } from "./deckStore";
import { blockedText } from "./deckText";

/** Shows the card large among the cards of the list it was picked from. */
function showLarge(id: number, from: Section | null) {
  const list =
    from === null
      ? (useSearchStore.getState().result?.hits.map((hit) => hit.id) ?? [])
      : [...new Set(useDeckStore.getState().sections[from])];
  const index = list.indexOf(id);
  useCardViewer.getState().show(index < 0 ? [id] : list, Math.max(index, 0));
}

export function CardDetail({ id }: { id: number | null }) {
  const { t } = useTranslation();
  const deckId = useDeckStore((state) => state.deckId);
  const card = useAsync(
    () =>
      id === null
        ? Promise.resolve(null)
        : commands.cardDetail(id, isDraftProfile() ? useDeckStore.getState().deckId : null),
    [id, deckId],
  );
  const ensureCards = useDeckStore((state) => state.ensureCards);

  useEffect(() => {
    if (id !== null) ensureCards([id]).catch(() => {});
  }, [id, ensureCards]);

  if (id === null)
    return (
      <aside className={styles.panel} aria-label={t("detail.label")} data-tutorial="card-detail">
        <p className={styles.empty}>{t("detail.empty")}</p>
      </aside>
    );
  return (
    <aside
      className={styles.panel}
      aria-label={t("detail.label")}
      aria-live="polite"
      data-tutorial="card-detail"
    >
      <ErrorMessage error={card.error} />
      {card.data && <Content card={card.data} />}
    </aside>
  );
}

function Content({ card }: { card: OwnedCard }) {
  const { t } = useTranslation();
  const draft = useDraftProfile();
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
      <button
        key={detail.id}
        type="button"
        className={styles.art}
        data-shine={rarity === "SR" || rarity === "UR" ? rarity : undefined}
        aria-label={t("detail.enlarge", { name })}
        title={t("detail.enlarge", { name })}
        onClick={() => showLarge(detail.id, from)}
      >
        <img src={cardImageUrl(detail.id, "full")} alt="" />
        <span className={styles.badge} data-rarity={rarity}>
          {rarity}
        </span>
      </button>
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
          <span>{draft ? t("deck.drafted") : t("deck.owned")}</span>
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
