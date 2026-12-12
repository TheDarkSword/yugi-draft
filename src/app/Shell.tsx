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
        <div className={styles.brand}>
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <rect x="5" y="2.5" width="14" height="19" rx="2" />
            <path d="M12 7l3.5 5L12 17l-3.5-5z" />
          </svg>
          <span>YUGI-DRAFT</span>
        </div>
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
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
          </svg>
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
