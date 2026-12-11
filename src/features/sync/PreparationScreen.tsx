import { useTranslation } from "react-i18next";
import type { ImageProgress } from "../../shared/bindings/ImageProgress";
import type { SyncStatus } from "../../shared/bindings/SyncStatus";
import { cardImageUrl } from "../../shared/cardImage";
import { formatBytes, formatDuration, formatNumber } from "../../shared/format";
import styles from "./PreparationScreen.module.css";
import { deriveSteps, type StepState, stepIds } from "./steps";
import { useSyncStore } from "./syncStore";

const averageImageBytes = 130_000;

type Props = { status: SyncStatus };

export function PreparationScreen({ status }: Props) {
  const { t } = useTranslation();
  const enterProgram = useSyncStore((state) => state.enterProgram);
  const steps = deriveSteps(status);
  const { stage } = status;

  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="prep-title">
        <h1 id="prep-title" className={styles.title}>
          {t("prep.title")}
        </h1>
        <p className={styles.subtitle}>{t("prep.subtitle")}</p>

        <ol className={styles.steps}>
          {stepIds.map((id) => (
            <li key={id} className={styles.step} data-state={steps[id].kind}>
              <span className={styles.marker} aria-hidden="true" />
              <span className={styles.stepLabel}>{t(`prep.steps.${id}`)}</span>
              <span className={styles.stepDetail}>
                {id === "catalog" && steps[id].kind === "done" && status.catalogCards !== null ? (
                  t("prep.catalogReady", { count: status.catalogCards, version: status.dbVersion })
                ) : (
                  <StepDetail state={steps[id]} />
                )}
              </span>
            </li>
          ))}
        </ol>

        {status.catalogCards !== null && <Images progress={status.images} />}

        {stage.kind === "failed" && (
          <p className={styles.alert} role="alert">
            {t("prep.failed", { message: stage.message, seconds: stage.retryInSeconds })}
          </p>
        )}
        {(stage.kind === "offline" || status.images.offline) && (
          <p className={styles.alert}>{t("prep.offline")}</p>
        )}

        <footer className={styles.footer}>
          <p>{t("prep.canUse")}</p>
          <button
            type="button"
            className={styles.primary}
            disabled={status.catalogCards === null}
            onClick={enterProgram}
          >
            {t("prep.goToApp")}
          </button>
        </footer>
      </section>
    </main>
  );
}

function StepDetail({ state }: { state: StepState }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  switch (state.kind) {
    case "downloading":
      return state.total === null
        ? t("prep.receivedUnknown", { received: formatBytes(state.received, language) })
        : t("prep.received", {
            received: formatBytes(state.received, language),
            total: formatBytes(state.total, language),
          });
    default:
      return t(`prep.state.${state.kind}`);
  }
}

function Images({ progress }: { progress: ImageProgress }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const { total, ready } = progress;
  const percent = total > 0 ? Math.floor((ready / total) * 100) : 0;
  const average = ready > 0 ? progress.bytesReady / ready : averageImageBytes;

  return (
    <section className={styles.images} aria-label={t("prep.steps.images")}>
      <header className={styles.imagesHeader}>
        <span className={styles.stepLabel}>{t("prep.steps.images")}</span>
        <span className={styles.count}>
          {formatNumber(ready, language)} / {formatNumber(total, language)}
        </span>
      </header>

      {progress.checking ? (
        <p className={styles.note}>{t("prep.checkingImages")}</p>
      ) : (
        progress.resumedFrom > 0 &&
        progress.resumedFrom < total && (
          <p className={styles.note}>{t("prep.resumed", { count: progress.resumedFrom })}</p>
        )
      )}

      <div
        className={styles.bar}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className={styles.fill} style={{ width: `${percent}%` }} />
      </div>

      <p className={styles.stats}>
        <span>
          {t("prep.imageStats", {
            percent,
            size: formatBytes(progress.bytesReady, language),
            totalSize: formatBytes(average * total, language),
          })}
        </span>
        {progress.etaSeconds !== null && (
          <span>{t("prep.eta", { time: formatDuration(progress.etaSeconds, t) })}</span>
        )}
        {progress.bytesPerSecond > 0 && (
          <span>{t("prep.speed", { speed: formatBytes(progress.bytesPerSecond, language) })}</span>
        )}
      </p>

      {progress.recent.length > 0 && (
        <ul className={styles.recent} aria-hidden="true">
          {progress.recent.map((id) => (
            <li key={id}>
              <img src={cardImageUrl(id)} alt="" width={54} height={79} />
            </li>
          ))}
        </ul>
      )}

      {progress.unavailable > 0 && (
        <p className={styles.note}>{t("prep.unavailable", { count: progress.unavailable })}</p>
      )}
    </section>
  );
}
