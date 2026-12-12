import { CardDetailPanel } from "./CardDetailPanel";
import styles from "./CardsScreen.module.css";
import { SearchPanel } from "./SearchPanel";
import { useSearchStore } from "./searchStore";

export function CardsScreen() {
  const selected = useSearchStore((state) => state.selected);
  return (
    <div className={styles.screen} data-fill>
      <CardDetailPanel id={selected} />
      <SearchPanel />
    </div>
  );
}
