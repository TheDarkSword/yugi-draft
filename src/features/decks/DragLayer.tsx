import { cardImageUrl } from "../../shared/cardImage";
import styles from "./DeckBuilder.module.css";
import { attachGhost, GHOST_WIDTH, useDragStore } from "./drag";

export function DragLayer() {
  const cardId = useDragStore((state) => state.drag?.cardId ?? null);
  if (cardId === null) return null;
  return (
    <img
      ref={attachGhost}
      className={styles.ghost}
      src={cardImageUrl(cardId)}
      alt=""
      width={GHOST_WIDTH}
    />
  );
}
