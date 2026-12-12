import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import { useAsync } from "../../shared/hooks/useAsync";
import styles from "./SettingsScreen.module.css";

export function InfoSection() {
  const { t } = useTranslation();
  const info = useAsync(() => commands.appInfo(), []);
  return (
    <section className={styles.section} aria-labelledby="settings-info">
      <h2 id="settings-info">{t("info.title")}</h2>
      <div className={styles.brand}>
        <span>YUGI-DRAFT</span>
        <span className={styles.muted}>
          {t("info.version", { version: info.data?.version ?? "" })}
        </span>
      </div>
      <p className={styles.lead}>{t("info.description")}</p>
      <p className={styles.hint}>{t("info.credits")}</p>
    </section>
  );
}
