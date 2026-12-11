import { useTranslation } from "react-i18next";
import { errorPayload } from "../api/commands";
import styles from "./ErrorMessage.module.css";

export function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (error === undefined || error === null) return null;
  const { kind, message } = errorPayload(error);
  return (
    <p className={styles.error} role="alert">
      {t(`errors.${kind}`, { message })}
    </p>
  );
}
