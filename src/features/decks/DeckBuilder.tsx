import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { useDraftProfile } from "../../app/profileKind";
import { Button } from "../../shared/ui/Button";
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
  const { t } = useTranslation();
  const selected = useSearchStore((state) => state.selected);
  const load = useDeckStore((state) => state.load);
  const deckId = useDeckStore((state) => state.deckId);
  const list = useDeckStore((state) => state.list);
  const draft = useDraftProfile();

  useEffect(() => {
    void load();
  }, [load]);
  useDeckShortcuts();

  useEffect(() => {
    const deck = draft ? deckId : null;
    if (useSearchStore.getState().query.deck !== deck) useSearchStore.getState().update({ deck });
  }, [draft, deckId]);

  if (draft && list?.length === 0)
    return (
      <div className={styles.empty}>
        <h2>{t("deck.draftEmptyTitle")}</h2>
        <p>{t("deck.draftEmptyBody")}</p>
        <Button variant="primary" onClick={() => useAppStore.getState().navigate("draft")}>
          {t("deck.draftEmptyAction")}
        </Button>
      </div>
    );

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
