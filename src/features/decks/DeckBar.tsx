import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { useDraftProfile } from "../../app/profileKind";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { Popover } from "../../shared/ui/Popover";
import { formatName } from "../profiles/banlists";
import styles from "./DeckBar.module.css";
import { DeckMenu } from "./DeckMenu";
import { useDeckStore } from "./deckStore";
import { issueText, validityText } from "./deckText";
import { ExportButton } from "./ExportButton";

export function DeckBar() {
  const { t } = useTranslation();
  const { deckId, past, future, save, undo, redo } = useDeckStore();
  const openAnalysis = useAppStore((state) => state.openAnalysis);

  return (
    <div className={styles.bar}>
      <DeckMenu />
      {deckId !== null && (
        <>
          <Validity />
          <span className={styles.saved} data-state={save} role="status">
            {t(
              save === "saved"
                ? "deck.saved"
                : save === "saving"
                  ? "deck.saving"
                  : "deck.saveFailed",
            )}
          </span>
          <div className={styles.actions}>
            <Button
              className={styles.icon}
              aria-label={t("deck.undo")}
              title={t("deck.undo")}
              data-tutorial="deck-history"
              disabled={past.length === 0}
              onClick={undo}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M9 14L4 9l5-5" />
                <path d="M4 9h10a6 6 0 010 12h-3" />
              </svg>
            </Button>
            <Button
              className={styles.icon}
              aria-label={t("deck.redo")}
              title={t("deck.redo")}
              data-tutorial="deck-history"
              disabled={future.length === 0}
              onClick={redo}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M15 14l5-5-5-5" />
                <path d="M20 9H10a6 6 0 000 12h3" />
              </svg>
            </Button>
            <Button onClick={() => openAnalysis("hand")} data-tutorial="deck-hand">
              {t("analysis.testHand")}
            </Button>
            <Button onClick={() => openAnalysis("stats")}>{t("analysis.stats")}</Button>
            <ExportButton />
          </div>
        </>
      )}
    </div>
  );
}

function Validity() {
  const { t, i18n } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const check = useDeckStore((state) => state.check);
  const cards = useDeckStore((state) => state.cards);
  const banlist = useAppStore((state) => state.profile?.banlist ?? null);
  const draft = useDraftProfile();
  const [open, setOpen] = useState(false);
  if (!check) return null;
  const format = draft ? null : formatName(banlist, i18n.language, t);

  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      label={t("deck.issuesTitle")}
      className={styles.issues}
      trigger={
        <button
          type="button"
          className={styles.pill}
          data-valid={check.valid}
          data-tutorial="deck-check"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className={styles.dot} />
          {validityText(check, format, t)}
        </button>
      }
    >
      <h3>{t("deck.issuesTitle")}</h3>
      {check.valid ? (
        <p>{t("deck.noIssues")}</p>
      ) : (
        <ul>
          {check.issues.map((issue) => (
            <li key={JSON.stringify(issue)}>{issueText(issue, cards, t, cardsLanguage)}</li>
          ))}
        </ul>
      )}
    </Popover>
  );
}
