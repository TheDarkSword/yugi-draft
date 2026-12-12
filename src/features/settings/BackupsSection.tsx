import { useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { BackupFile } from "../../shared/bindings/BackupFile";
import { formatBytes } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { Button } from "../../shared/ui/Button";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { useDeckStore } from "../decks/deckStore";
import { shortDate } from "./dates";
import styles from "./SettingsScreen.module.css";

const SHOWN = 4;

export function BackupsSection() {
  const { t, i18n } = useTranslation();
  const list = useAsync(() => commands.backupsList(), []);
  const [all, setAll] = useState(false);
  const [restoring, setRestoring] = useState<BackupFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const backups = list.data ?? [];
  const rows = all ? backups : backups.slice(0, SHOWN);
  const reason = (tag: string) => t(`backups.reasons.${tag}`, { defaultValue: tag });

  const create = async () => {
    setBusy(true);
    try {
      await commands.backupCreate();
      list.reload();
      setError(undefined);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const restore = async (backup: BackupFile) => {
    setRestoring(null);
    setBusy(true);
    try {
      await useDeckStore.getState().flush();
      await commands.backupRestore(backup.name);
      window.location.reload();
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="settings-backups">
      <h2 id="settings-backups">{t("backups.title")}</h2>
      <p className={styles.lead}>{t("backups.intro")}</p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("backups.backup")}</th>
            <th scope="col">{t("backups.size")}</th>
            <th scope="col">{t("backups.action")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((backup) => (
            <tr key={backup.name}>
              <th scope="row">
                <span className={styles.backupWhen}>{shortDate(backup.at, i18n.language, t)}</span>
                <span className={styles.backupWhy}>{reason(backup.reason)}</span>
              </th>
              <td>{formatBytes(backup.bytes, i18n.language)}</td>
              <td>
                <Button
                  className={styles.small}
                  disabled={busy}
                  onClick={() => setRestoring(backup)}
                >
                  {t("backups.restore")}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.buttons}>
        <Button disabled={busy} onClick={() => void create()}>
          {t("backups.create")}
        </Button>
        {backups.length > SHOWN && (
          <span className={styles.shown}>
            {t("backups.shown", { shown: rows.length, total: backups.length })}
            <Button variant="ghost" onClick={() => setAll(!all)}>
              {all ? t("backups.showFewer") : t("backups.showAll")}
            </Button>
          </span>
        )}
      </div>
      <p className={styles.hint}>{t("backups.hint")}</p>
      <ErrorMessage error={error ?? list.error} />
      <ConfirmDialog
        open={restoring !== null}
        title={t("backups.confirmTitle")}
        confirmLabel={t("backups.restore")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setRestoring(null)}
        onConfirm={() => restoring && void restore(restoring)}
      >
        {restoring &&
          t("backups.confirmBody", {
            when: shortDate(restoring.at, i18n.language, t).toLowerCase(),
          })}
      </ConfirmDialog>
    </section>
  );
}
