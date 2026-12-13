import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import styles from "./UpdateDialog.module.css";
import { notesFor, useUpdateStore } from "./updateStore";

/** Tells about the new version found at startup; installing shows its progress in Settings. */
export function UpdateDialog() {
  const { t, i18n } = useTranslation();
  const { offered, version, notes, dismiss, install } = useUpdateStore();

  return (
    <ConfirmDialog
      open={offered}
      title={t("updates.dialogTitle")}
      confirmLabel={t("updates.install")}
      cancelLabel={t("updates.later")}
      onCancel={dismiss}
      onConfirm={() => {
        useAppStore.getState().navigate("settings");
        void install();
      }}
    >
      <p className={styles.lead}>{t("updates.dialogBody", { version })}</p>
      {notes && <p className={styles.notes}>{notesFor(notes, i18n.language)}</p>}
    </ConfirmDialog>
  );
}
