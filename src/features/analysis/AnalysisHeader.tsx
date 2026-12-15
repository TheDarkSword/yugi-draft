import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { useDraftProfile } from "../../app/profileKind";
import { useDeckStore } from "../decks/deckStore";
import { validityText } from "../decks/deckText";
import { formatName } from "../profiles/banlists";
import styles from "./Analysis.module.css";

/** The header of the test hand and statistics page, as in the mockup: back to the deck and its name. */
export function AnalysisHeader() {
  const { t, i18n } = useTranslation();
  const navigate = useAppStore((state) => state.navigate);
  const banlist = useAppStore((state) => state.profile?.banlist ?? null);
  const draft = useDraftProfile();
  const { name, sections, check } = useDeckStore();

  return (
    <header className={styles.header}>
      <button type="button" className={styles.back} onClick={() => navigate("cards")}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M15 18l-6-6 6-6" />
        </svg>
        {t("analysis.back")}
      </button>
      <div className={styles.title}>
        <h1>{name}</h1>
        <span>
          {t("analysis.summary", {
            main: sections.main.length,
            extra: sections.extra.length,
            side: sections.side.length,
            validity: !check
              ? ""
              : check.valid
                ? draft
                  ? t("analysis.validPlain")
                  : t("analysis.valid", { format: formatName(banlist, i18n.language, t) })
                : validityText(check, "", t),
          })}
        </span>
      </div>
    </header>
  );
}
