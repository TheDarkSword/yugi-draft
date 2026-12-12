import { useTranslation } from "react-i18next";
import styles from "./cards.module.css";

/** The red banlist circle: a crossed one for forbidden cards, the number of copies otherwise. */
export function LimitBadge({ limit, inline = false }: { limit: number; inline?: boolean }) {
  const { t } = useTranslation();
  return (
    <span
      className={styles.limit}
      data-limit={limit}
      data-inline={inline}
      role="img"
      aria-label={t(`search.limit.${limit}`)}
    >
      {limit === 0 ? "" : limit}
    </span>
  );
}
