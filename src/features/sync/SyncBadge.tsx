import { useTranslation } from "react-i18next";
import type { SyncStatus } from "../../shared/bindings/SyncStatus";
import styles from "./SyncBadge.module.css";

export function SyncBadge({ status }: { status: SyncStatus }) {
  const { t } = useTranslation();
  const { images, stage } = status;
  const updating = stage.kind === "downloading" || stage.kind === "building";
  const offline = stage.kind === "offline" || images.offline;
  const remaining = images.total - images.ready - images.unavailable;

  if (updating) return <span className={styles.badge}>{t("header.updating")}</span>;
  if (offline)
    return (
      <span className={styles.badge} data-tone="warning">
        {t("header.offline")}
      </span>
    );
  if (images.total === 0 || remaining <= 0) return null;
  return (
    <span className={styles.badge}>
      {t("header.images", { ready: images.ready, total: images.total })}
    </span>
  );
}
