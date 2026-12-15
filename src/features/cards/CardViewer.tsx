import { type KeyboardEvent, type MouseEvent, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDraftProfile } from "../../app/profileKind";
import { commands } from "../../shared/api/commands";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import { cardImageUrl } from "../../shared/cardImage";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import styles from "./CardViewer.module.css";
import { levelText, statsText, typeText } from "./cardText";
import { useCardViewer } from "./viewerStore";

const chevron = (d: string) => (
  <svg
    width="26"
    height="26"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);

/** A card shown large over a dimmed screen, as in Master Duel, with the cards next to it a key away. */
export function CardViewer() {
  const { t } = useTranslation();
  const { viewing, step, close } = useCardViewer();
  const dialog = useRef<HTMLDialogElement>(null);
  const open = viewing !== null;
  const id = viewing ? (viewing.ids[viewing.index] ?? null) : null;
  const card = useAsync(
    () => (id === null ? Promise.resolve(null) : commands.cardDetail(id)),
    [id],
  );

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal?.();
    if (!open && node.open) node.close?.();
  }, [open]);

  const index = viewing?.index ?? null;
  useEffect(() => {
    const node = dialog.current;
    if (!node || index === null) return;
    const active = document.activeElement;
    if (!node.contains(active) || (active instanceof HTMLButtonElement && active.disabled))
      node.focus();
  }, [index]);

  const onKeyDown = (event: KeyboardEvent) => {
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (delta === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    step(delta);
  };
  const onClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target === event.currentTarget || target.dataset.dismiss !== undefined) close();
  };

  return (
    <dialog
      ref={dialog}
      className={styles.viewer}
      tabIndex={-1}
      aria-label={t("viewer.label")}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={close}
      onKeyDown={onKeyDown}
      onClick={onClick}
    >
      {viewing && id !== null && (
        <>
          <button
            type="button"
            className={styles.nav}
            disabled={viewing.index === 0}
            aria-label={t("viewer.previous")}
            onClick={() => step(-1)}
          >
            {chevron("M15 5l-7 7 7 7")}
          </button>
          <div className={styles.stage} data-dismiss="">
            <div
              key={id}
              className={styles.art}
              data-shine={
                card.data?.detail.rarity === "SR" || card.data?.detail.rarity === "UR"
                  ? card.data.detail.rarity
                  : undefined
              }
            >
              <img src={cardImageUrl(id, "full")} alt="" />
            </div>
            {card.data && <Info card={card.data} />}
          </div>
          <button
            type="button"
            className={styles.nav}
            disabled={viewing.index === viewing.ids.length - 1}
            aria-label={t("viewer.next")}
            onClick={() => step(1)}
          >
            {chevron("M9 5l7 7-7 7")}
          </button>
          <button
            type="button"
            className={styles.close}
            aria-label={t("viewer.close")}
            onClick={close}
          >
            {chevron("M6 6l12 12M18 6L6 18")}
          </button>
          {viewing.ids.length > 1 && (
            <p className={styles.position}>
              {t("viewer.position", { index: viewing.index + 1, count: viewing.ids.length })}
            </p>
          )}
        </>
      )}
    </dialog>
  );
}

function Info({ card }: { card: OwnedCard }) {
  const { t } = useTranslation();
  const draft = useDraftProfile();
  const en = useCardLanguage() === "en";
  const { detail } = card;
  const name = en ? detail.nameEn : (detail.nameIt ?? detail.nameEn);
  const description = en ? detail.descEn : (detail.descIt ?? detail.descEn);
  const treatedAs = en ? detail.treatedAsEn : (detail.treatedAsIt ?? detail.treatedAsEn);
  const rarity = detail.rarity ?? "N";
  const level = levelText(detail);

  return (
    <section className={styles.info} aria-label={name}>
      <h2 className={styles.name}>{name}</h2>
      <div className={styles.tags}>
        <span className={styles.rarity} data-rarity={rarity}>
          {t(`deck.rarity.${rarity}`)}
        </span>
        {card.limit !== null && card.limit < 3 && (
          <span className={styles.ban}>{t(`deck.ban.${card.limit}`)}</span>
        )}
        {!draft && (
          <span className={styles.owned}>
            {card.owned > 0 ? t("viewer.owned", { count: card.owned }) : t("viewer.notOwned")}
          </span>
        )}
      </div>
      <p className={styles.type}>[{typeText(detail, t)}]</p>
      {detail.atk !== null && (
        <div className={styles.stats}>
          {detail.attribute && (
            <span className={styles.chip}>
              {t(`values.attribute.${detail.attribute}`, { defaultValue: detail.attribute })}
            </span>
          )}
          {level && (
            <span className={styles.chip} data-level={detail.linkVal === null}>
              {level}
            </span>
          )}
          {detail.scale !== null && (
            <span className={styles.chip}>{t("deck.scale", { scale: detail.scale })}</span>
          )}
        </div>
      )}
      <p className={styles.description}>{description}</p>
      {detail.atk !== null && <p className={styles.atk}>{statsText(detail)}</p>}
      {(card.byHand || card.obtained) && (
        <p className={styles.note}>
          {card.byHand
            ? t("deck.byHand")
            : card.obtained?.setCode
              ? t("deck.obtained", { episode: card.obtained.episode, set: card.obtained.setCode })
              : t("deck.obtainedNoSet", { episode: card.obtained?.episode })}
        </p>
      )}
      {treatedAs && <p className={styles.note}>{t("detail.treatedAs", { name: treatedAs })}</p>}
    </section>
  );
}
