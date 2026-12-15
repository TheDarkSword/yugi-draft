import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import { useAsync } from "../../shared/hooks/useAsync";
import { Button } from "../../shared/ui/Button";
import dialogStyles from "../../shared/ui/ConfirmDialog.module.css";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Tabs } from "../../shared/ui/Tabs";
import { Composition, StatsDetails } from "../analysis/StatsView";
import { CardTile } from "../cards/CardTile";
import { useCardName } from "../cards/cardNames";
import { useCardViewer } from "../cards/viewerStore";
import styles from "./Draft.module.css";
import { usePickCards } from "./pickCards";

const NO_PICKS: never[] = [];

/** A finished Draft pick by pick: the cards offered, with the one taken lit. */
export function ReviewDialog({
  draftId,
  onClose,
}: {
  draftId: number | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const review = useAsync(
    () => (draftId === null ? Promise.resolve(null) : commands.draftReview(draftId)),
    [draftId],
  );

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (draftId !== null && !node.open) node.showModal?.();
    if (draftId === null && node.open) node.close?.();
  }, [draftId]);

  const data = review.data;
  const [view, setView] = useState<"picks" | "stats">("picks");
  const { stats } = usePickCards(data?.picks ?? NO_PICKS);
  useEffect(() => {
    if (draftId !== null) setView("picks");
  }, [draftId]);
  return (
    <dialog
      ref={dialog}
      className={`${dialogStyles.dialog} ${styles.review}`}
      aria-label={t("draft.reviewTitle")}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {draftId !== null && (
        <>
          <h2 className={dialogStyles.title}>
            {data ? t("draft.reviewOf", { name: data.summary.cubeName }) : t("draft.reviewTitle")}
          </h2>
          <ErrorMessage error={review.error} />
          {data && (
            <Tabs
              label={t("draft.reviewTabs")}
              value={view}
              options={[
                { value: "picks", label: t("draft.reviewPicksTab"), count: data.picks.length },
                { value: "stats", label: t("draft.statsTab") },
              ]}
              onChange={setView}
            />
          )}
          {data && view === "stats" && (
            <div className={styles.reviewStats}>
              <Composition stats={stats} title={t("draft.balance")} />
              <StatsDetails stats={stats} />
            </div>
          )}
          {data && view === "picks" && (
            <ol className={styles.reviewList}>
              {data.picks.map((pick) => (
                <li key={pick.pick} className={styles.reviewPick}>
                  <span className={styles.reviewLabel}>
                    {t("draft.reviewPick", { pick: pick.pick + 1 })}
                    <small>{pick.extra ? t("draft.extraPick") : t("draft.mainPick")}</small>
                  </span>
                  <ul className={styles.reviewOffer}>
                    {pick.offered.map((id) => (
                      <ReviewCard
                        key={id}
                        id={id}
                        rarity={pick.rarity}
                        taken={id === pick.cardId}
                        onView={() =>
                          useCardViewer.getState().show(pick.offered, pick.offered.indexOf(id))
                        }
                      />
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
          <div className={dialogStyles.actions}>
            <Button variant="primary" onClick={onClose}>
              {t("common.close")}
            </Button>
          </div>
        </>
      )}
    </dialog>
  );
}

function ReviewCard({
  id,
  rarity,
  taken,
  onView,
}: {
  id: number;
  rarity: "N" | "R" | "SR" | "UR";
  taken: boolean;
  onView: () => void;
}) {
  const name = useCardName(id);
  return (
    <li className={styles.reviewCard} data-taken={taken}>
      <CardTile id={id} name={name} rarity={rarity} onClick={onView} />
    </li>
  );
}
