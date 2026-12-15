import { useLayoutEffect, useRef } from "react";
import { commands } from "../../shared/api/commands";
import type { Rarity } from "../../shared/bindings/Rarity";
import { cardImageUrl } from "../../shared/cardImage";
import { useAsync } from "../../shared/hooks/useAsync";
import detailStyles from "../decks/CardDetail.module.css";
import styles from "./Draft.module.css";
import { CardFacts } from "./DraftCardPanel";

const MARGIN = 8;

/** A taken card with its row and the element holding the preview, measured in the viewport. */
export type Peek = { id: number; rarity: Rarity; row: DOMRect; holder: DOMRect };

/** The card under the mouse in the picks list, beside it, as YGOProDeck shows it. */
export function PickPreview({ peek }: { peek: Peek | null }) {
  const box = useRef<HTMLDivElement>(null);
  const id = peek?.id ?? null;
  const rarity = peek?.rarity ?? null;
  const card = useAsync(
    () =>
      id === null || rarity === null
        ? Promise.resolve(null)
        : commands.cardDetail(id).then((view) => ({ detail: view.detail, rarity })),
    [id, rarity],
  );
  const shown = card.data;

  useLayoutEffect(() => {
    const node = box.current;
    if (!node || !peek) return;
    const height = node.offsetHeight;
    const middle = peek.row.top + peek.row.height / 2;
    const lowest = window.innerHeight - MARGIN - height;
    const top = Math.max(MARGIN, Math.min(middle - height / 2, lowest));
    node.style.top = `${top - peek.holder.top}px`;
  });

  if (!peek || !shown) return null;
  return (
    <div ref={box} className={styles.preview} aria-hidden="true">
      <div className={styles.previewArt}>
        <img src={cardImageUrl(shown.detail.id, "full")} alt="" />
        <span className={detailStyles.badge} data-rarity={shown.rarity}>
          {shown.rarity}
        </span>
      </div>
      <div className={styles.previewText}>
        <CardFacts detail={shown.detail} rarity={shown.rarity} />
      </div>
    </div>
  );
}
