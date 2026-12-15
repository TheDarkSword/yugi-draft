import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { Profile } from "../../shared/bindings/Profile";
import { useAsync } from "../../shared/hooks/useAsync";
import { Button } from "../../shared/ui/Button";
import { Panel, Stat } from "../../shared/ui/Panel";
import styles from "./ProfilesScreen.module.css";

/** Where the banlist panel goes for a Progression profile: what this Draft profile holds. */
export function DraftProfilePanel({ profile }: { profile: Profile }) {
  const { t } = useTranslation();
  const navigate = useAppStore((state) => state.navigate);
  const rarities = useAsync(() => commands.rarityView(), []);
  return (
    <Panel title={t("profiles.draftPanel", { name: profile.name })} className={styles.draftPanel}>
      <p className={styles.intro}>{t("profiles.draftIntro")}</p>
      <div className={styles.stats}>
        <Stat value={profile.drafts} label={t("profiles.draftStats.drafts")} />
        <Stat value={profile.decks} label={t("profiles.draftStats.decks")} />
        <Stat value={rarities.data?.length ?? 0} label={t("profiles.draftStats.rarities")} />
      </div>
      <div className={styles.draftActions}>
        <Button variant="primary" onClick={() => navigate("draft")}>
          {t("profiles.draftGo")}
        </Button>
        <Button onClick={() => navigate("cubes")}>{t("shell.tabs.cubes")}</Button>
        <Button onClick={() => navigate("rules")}>{t("shell.tabs.rules")}</Button>
      </div>
    </Panel>
  );
}
