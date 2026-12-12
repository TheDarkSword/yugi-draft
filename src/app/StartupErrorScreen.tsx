import { useTranslation } from "react-i18next";
import { commands } from "../shared/api/commands";
import type { StartupError } from "../shared/bindings/StartupError";
import { Button } from "../shared/ui/Button";
import styles from "./StartupErrorScreen.module.css";

/** Data the program cannot use: nothing is touched, and the user learns what to do. */
export function StartupErrorScreen({ error }: { error: StartupError }) {
  const { t } = useTranslation();
  return (
    <div className={styles.screen} role="alert">
      <div className={styles.panel}>
        <h1>{t("startup.title")}</h1>
        <p>
          {error.kind === "newerData"
            ? t("startup.newerData")
            : t("startup.unreadable", { message: error.message })}
        </p>
        <Button variant="primary" onClick={() => void commands.revealDataFolder().catch(() => {})}>
          {t("startup.openFolder")}
        </Button>
      </div>
    </div>
  );
}
