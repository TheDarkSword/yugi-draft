import { cardImageUrl } from "../../shared/cardImage";
import styles from "./DeckBuilder.module.css";
import { useDragStore } from "./drag";

const WIDTH = 92;

export function DragLayer() {
  const drag = useDragStore((state) => state.drag);
  if (!drag) return null;
  return (
    <img
      className={styles.ghost}
      src={cardImageUrl(drag.cardId)}
      alt=""
      width={WIDTH}
      style={{
        transform: `translate(${drag.x - WIDTH / 2}px, ${drag.y - WIDTH * 0.7}px) rotate(-4deg)`,
      }}
    />
  );
}
