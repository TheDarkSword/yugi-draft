import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CollectionScreen } from "../features/collection/CollectionScreen";
import { ImportScreen } from "../features/import/ImportScreen";
import { ProfilesScreen } from "../features/profiles/ProfilesScreen";
import { CardsScreen } from "../features/search/CardsScreen";
import { SyncBadge } from "../features/sync/SyncBadge";
import type { SyncStatus } from "../shared/bindings/SyncStatus";
import { type Route, useAppStore } from "./appStore";
import styles from "./Shell.module.css";

const tabs: Exclude<Route, "import">[] = ["cards", "collection", "profiles"];

export function Shell({ status }: { status: SyncStatus }) {
  const { t } = useTranslation();
  const { route, overview, hasProfile, notice, navigate, refresh, showNotice } = useAppStore();

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>Yugi-Draft</span>
        {overview && (
          <span className={styles.profile}>
            <strong>{overview.profile.name}</strong>
            <span>
              {t("shell.profileLine", {
                episode: overview.profile.episodes,
                cards: overview.total,
              })}
            </span>
          </span>
        )}
        <nav className={styles.tabs} aria-label={t("shell.navigation")}>
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              className={styles.tab}
              aria-current={route === tab ? "page" : undefined}
              disabled={!hasProfile && tab !== "profiles"}
              onClick={() => navigate(tab)}
            >
              {t(`shell.tabs.${tab}`)}
            </button>
          ))}
        </nav>
        <SyncBadge status={status} />
        <button
          type="button"
          className={styles.importButton}
          aria-current={route === "import" ? "page" : undefined}
          disabled={!hasProfile}
          onClick={() => navigate("import")}
        >
          {t("shell.tabs.import")}
        </button>
      </header>
      {notice && (
        <div className={styles.notice} role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => showNotice(null)} aria-label={t("common.close")}>
            ×
          </button>
        </div>
      )}
      <main className={styles.main}>
        {route === "profiles" || hasProfile === false ? (
          <ProfilesScreen firstProfile={hasProfile === false} />
        ) : route === "import" ? (
          <ImportScreen />
        ) : route === "collection" ? (
          <CollectionScreen />
        ) : (
          <CardsScreen />
        )}
      </main>
    </div>
  );
}
