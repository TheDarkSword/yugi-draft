import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { TextField } from "../../shared/ui/TextField";
import styles from "./Cubes.module.css";

const MAX_DESCRIPTION = 500;

/** Name and description of one of the user's cubes. */
export function CubeEditDialog({
  open,
  summary,
  onCancel,
  onSave,
}: {
  open: boolean;
  summary: CubeSummary;
  onCancel: () => void;
  onSave: (name: string, description: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(summary.name);
  const [description, setDescription] = useState(summary.description);

  useEffect(() => {
    if (!open) return;
    setName(summary.name);
    setDescription(summary.description);
  }, [open, summary]);

  return (
    <ConfirmDialog
      open={open}
      wide
      title={t("cubes.editTitle")}
      confirmLabel={t("common.save")}
      cancelLabel={t("common.cancel")}
      canConfirm={name.trim().length > 0}
      onCancel={onCancel}
      onConfirm={() => onSave(name, description)}
    >
      <div className={styles.dialog}>
        <div className={styles.field}>
          <span>{t("cubes.name")}</span>
          <TextField value={name} maxLength={60} aria-label={t("cubes.name")} onChange={setName} />
        </div>
        <label className={styles.field}>
          <span>{t("cubes.description")}</span>
          <textarea
            className={styles.textarea}
            value={description}
            maxLength={MAX_DESCRIPTION}
            rows={4}
            placeholder={t("cubes.descriptionPlaceholder")}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
      </div>
    </ConfirmDialog>
  );
}
