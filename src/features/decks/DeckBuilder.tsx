import { useEffect } from "react";
import { SearchPanel } from "../search/SearchPanel";
import { useSearchStore } from "../search/searchStore";
import { CardDetail } from "./CardDetail";
import { DeckBar } from "./DeckBar";
import styles from "./DeckBuilder.module.css";
import { DeckColumn } from "./DeckColumn";
import { DragLayer } from "./DragLayer";
import { useDeckStore } from "./deckStore";
import { useDeckShortcuts } from "./useDeckShortcuts";

export function DeckBuilder() {
  const selected = useSearchStore((state) => state.selected);
  const load = useDeckStore((state) => state.load);

  useEffect(() => {
    void load();
  }, [load]);
  useDeckShortcuts();

  return (
    <div className={styles.screen} data-fill>
      <DeckBar />
      <div className={styles.columns}>
        <CardDetail id={selected} />
        <DeckColumn />
        <SearchPanel />
      </div>
      <DragLayer />
    </div>
  );
}
