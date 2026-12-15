import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDraftProfile } from "../../app/profileKind";
import type { DeckListItem } from "../../shared/bindings/DeckListItem";
import { cardImageUrl } from "../../shared/cardImage";
import { Button } from "../../shared/ui/Button";
import { Popover } from "../../shared/ui/Popover";
import styles from "./DeckBar.module.css";
import { useDeckStore } from "./deckStore";
import { useDeckActions } from "./useDeckActions";

export function DeckMenu() {
  const { t } = useTranslation();
  const draft = useDraftProfile();
  const { list, deckId, name, open: openDeck } = useDeckStore();
  const actions = useDeckActions();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const then = (action: () => void) => () => {
    close();
    action();
  };

  return (
    <>
      <Popover
        open={open}
        onClose={close}
        label={t("deck.menuTitle")}
        className={styles.menu}
        trigger={
          <button
            type="button"
            className={styles.picker}
            aria-label={t("deck.menu")}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <span className={styles.pickerText}>
              <strong>{deckId === null ? t("deck.none") : name}</strong>
              <span>{t("deck.count", { count: list?.length ?? 0 })}</span>
            </span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        }
      >
        <h3>{t("deck.menuTitle")}</h3>
        {list && list.length > 0 && (
          <ul className={styles.decks}>
            {list.map((deck) => (
              <DeckRow
                key={deck.id}
                deck={deck}
                active={deck.id === deckId}
                onOpen={then(() => void openDeck(deck.id))}
                onRename={then(() => actions.rename(deck))}
                onDuplicate={then(() => actions.duplicate(deck))}
                onDelete={then(() => actions.remove(deck))}
              />
            ))}
          </ul>
        )}
        {draft ? (
          <p className={styles.menuHint}>{t("deck.draftOnly")}</p>
        ) : (
          <div className={styles.menuActions}>
            <Button variant="primary" onClick={then(actions.newDeck)}>
              {t("deck.new")}
            </Button>
            <Button onClick={then(() => void actions.loadYdk())}>{t("deck.load")}</Button>
          </div>
        )}
      </Popover>
      {actions.dialogs}
    </>
  );
}

function DeckRow({
  deck,
  active,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: {
  deck: DeckListItem;
  active: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li className={styles.deckRow} data-active={active}>
      <button type="button" className={styles.deckOpen} onClick={onOpen} aria-current={active}>
        {deck.coverCardId === null ? (
          <span className={styles.cover} />
        ) : (
          <img className={styles.cover} src={cardImageUrl(deck.coverCardId)} alt="" />
        )}
        <span className={styles.deckText}>
          <strong>{deck.name}</strong>
          <span>{t("deck.cards", { main: deck.main, extra: deck.extra, side: deck.side })}</span>
        </span>
        <span className={styles.dot} data-valid={deck.valid} />
      </button>
      <span className={styles.rowActions}>
        <IconButton
          label={t("deck.rename")}
          onClick={onRename}
          path="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"
        />
        <IconButton
          label={t("deck.duplicate")}
          onClick={onDuplicate}
          path="M9 9h11v11H9zM5 15H4V4h11v1"
        />
        <IconButton
          label={t("deck.delete")}
          onClick={onDelete}
          path="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
        />
      </span>
    </li>
  );
}

function IconButton({
  label,
  path,
  onClick,
}: {
  label: string;
  path: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.rowIcon}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </button>
  );
}
