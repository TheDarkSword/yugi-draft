import { useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { VerifyReport } from "../../shared/bindings/VerifyReport";
import { formatBytes, formatNumber } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { useSyncStore } from "../sync/syncStore";
import { shortDate } from "./dates";
import styles from "./SettingsScreen.module.css";

const CHECK = "M5 12l5 5 9-10";
const DOWNLOAD = "M12 4v12M7 11l5 5 5-5M4 20h16";
const WARNING =
  "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z";

function Icon({ path, tone }: { path: string; tone: "ok" | "busy" | "warn" }) {
  return (
    <svg
      className={styles.icon}
      data-tone={tone}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

export function DataSection() {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const status = useSyncStore((state) => state.status);
  const info = useAsync(() => commands.dataInfo(), []);
  const stored = useAsync(() => commands.lastVerify(), []);
  const [report, setReport] = useState<VerifyReport | null>();
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<unknown>();
  const last = report === undefined ? (stored.data ?? null) : report;

  const images = status?.images;
  const complete = images ? images.ready + images.unavailable >= images.total : false;
  const missing = images ? Math.max(0, images.total - images.ready - images.unavailable) : 0;
  const share = images && images.total > 0 ? (images.ready / images.total) * 100 : 0;
  const damaged = last?.damaged.length ?? 0;

  const verify = async () => {
    setVerifying(true);
    try {
      setReport(await commands.verifyImages());
      setError(undefined);
    } catch (reason) {
      setError(reason);
    } finally {
      setVerifying(false);
    }
  };
  const repair = async () => {
    try {
      setReport(await commands.repairImages());
    } catch (reason) {
      setError(reason);
    }
  };
  const size = (bytes: number | undefined) => formatBytes(bytes ?? 0, language);

  return (
    <section className={styles.section} aria-labelledby="settings-data">
      <h2 id="settings-data">{t("data.title")}</h2>
      <p className={styles.lead}>{t("data.intro")}</p>
      <ul className={styles.checks}>
        <li className={styles.check}>
          <Icon
            path={status?.catalogCards ? CHECK : DOWNLOAD}
            tone={status?.catalogCards ? "ok" : "busy"}
          />
          <span className={styles.checkText}>
            <strong>{t("data.catalog")}</strong>
            <span>
              {status?.catalogCards
                ? t("data.catalogLine", {
                    cards: formatNumber(status.catalogCards, language),
                    version: status.dbVersion ?? "",
                  })
                : t("data.catalogMissing")}
            </span>
          </span>
        </li>
        <li className={styles.check} data-column="true">
          <div className={styles.checkRow}>
            <Icon path={complete ? CHECK : DOWNLOAD} tone={complete ? "ok" : "busy"} />
            <strong className={styles.grow}>{t("data.images")}</strong>
            <span className={styles.figure}>
              {formatNumber(images?.ready ?? 0, language)} /{" "}
              {formatNumber(images?.total ?? 0, language)}
            </span>
          </div>
          <div
            className={styles.progress}
            role="progressbar"
            aria-label={t("data.images")}
            aria-valuemin={0}
            aria-valuemax={images?.total ?? 0}
            aria-valuenow={images?.ready ?? 0}
          >
            <div style={{ width: `${share}%` }} data-complete={complete} />
          </div>
          <div className={styles.checkFoot}>
            <span>{t("data.imagesLine", { size: size(info.data?.images) })}</span>
            <span className={styles.muted}>
              {complete ? t("data.allPresent") : t("data.missing", { count: missing })}
            </span>
          </div>
        </li>
      </ul>

      <div className={styles.verify}>
        <div className={styles.checkText}>
          <strong>{t("data.verifyTitle")}</strong>
          <span>{t("data.verifyBody")}</span>
        </div>
        {last && (
          <div
            role="status"
            className={styles.verifyStatus}
            data-damaged={damaged > 0 && !last.repaired}
          >
            <Icon
              path={damaged > 0 ? WARNING : CHECK}
              tone={damaged > 0 && !last.repaired ? "warn" : "ok"}
            />
            {t(last.repaired ? "data.lastVerifyRepaired" : "data.lastVerify", {
              date: shortDate(last.at, language, t),
              ok: formatNumber(last.checked - damaged, language),
              count: damaged,
            })}
          </div>
        )}
        <div className={styles.buttons}>
          <Button variant="primary" disabled={verifying} onClick={() => void verify()}>
            {verifying ? t("data.verifying") : t("data.verifyNow")}
          </Button>
          {last && damaged > 0 && !last.repaired && (
            <Button onClick={() => void repair()}>{t("data.repair", { count: damaged })}</Button>
          )}
        </div>
      </div>

      <div className={styles.field}>
        <label htmlFor="data-folder">{t("data.folder")}</label>
        <div className={styles.inline}>
          <input
            id="data-folder"
            className={styles.input}
            readOnly
            value={info.data?.folder ?? ""}
          />
          <Button onClick={() => void commands.revealDataFolder().catch(setError)}>
            {t("settings.open")}
          </Button>
        </div>
      </div>
      <div className={styles.sizes}>
        <span>
          <b>{t("data.sizeImages")}</b> {size(info.data?.images)}
        </span>
        <span>
          <b>{t("data.sizeThumbnails")}</b> {size(info.data?.thumbnails)}
        </span>
        <span>
          <b>{t("data.sizeCatalog")}</b> {size(info.data?.catalog)}
        </span>
        <span>
          <b>{t("data.sizeUser")}</b> {size(info.data?.user)}
        </span>
      </div>
      <p className={styles.hint}>{t("data.offline")}</p>
      <ErrorMessage error={error ?? info.error} />
    </section>
  );
}
