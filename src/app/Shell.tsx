import { Suspense, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AnalysisHeader } from "../features/analysis/AnalysisHeader";
import { CardViewer } from "../features/cards/CardViewer";
import { DeckBuilder } from "../features/decks/DeckBuilder";
import { ProfilesScreen } from "../features/profiles/ProfilesScreen";
import { SyncBadge } from "../features/sync/SyncBadge";
import { TutorialHost, TutorialScreen } from "../features/tutorial/TutorialHost";
import { UpdateDialog } from "../features/updates/UpdateDialog";
import { useUpdateStore } from "../features/updates/updateStore";
import type { SyncStatus } from "../shared/bindings/SyncStatus";
import { usePreferences } from "../shared/preferences";
import { Preloaded, preloadable } from "../shared/ui/preloadable";
import { type Route, useAppStore } from "./appStore";
import styles from "./Shell.module.css";

const AnalysisScreen = preloadable(() =>
  import("../features/analysis/AnalysisScreen").then((m) => m.AnalysisScreen),
);
const CubesScreen = preloadable(() =>
  import("../features/cubes/CubesScreen").then((m) => m.CubesScreen),
);
const DraftScreen = preloadable(() =>
  import("../features/draft/DraftScreen").then((m) => m.DraftScreen),
);
const RulesScreen = preloadable(() =>
  import("../features/rules/RulesScreen").then((m) => m.RulesScreen),
);
const CollectionScreen = preloadable(() =>
  import("../features/collection/CollectionScreen").then((m) => m.CollectionScreen),
);
const ImportScreen = preloadable(() =>
  import("../features/import/ImportScreen").then((m) => m.ImportScreen),
);
const SettingsScreen = preloadable(() =>
  import("../features/settings/SettingsScreen").then((m) => m.SettingsScreen),
);

/** The other screens load in the background once the first one is up, so each opens at once. */
const PRELOAD_MS = 800;

type Tab = Exclude<Route, "import" | "settings" | "analysis">;
const progressionTabs: Tab[] = ["cards", "collection", "profiles"];
const draftTabs: Tab[] = ["draft", "cards", "cubes", "rules", "profiles"];

export function Shell({ status }: { status: SyncStatus }) {
  const { t } = useTranslation();
  const { route, profile, hasProfile, notice, navigate, refresh, showNotice } = useAppStore();
  const draft = profile?.kind === "draft";
  const tabs = draft ? draftTabs : progressionTabs;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = setTimeout(() => {
      for (const screen of [
        AnalysisScreen,
        CollectionScreen,
        CubesScreen,
        DraftScreen,
        RulesScreen,
        ImportScreen,
        SettingsScreen,
        TutorialScreen,
      ])
        void screen.preload();
    }, PRELOAD_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (usePreferences.getState().checkUpdates) void useUpdateStore.getState().offer();
  }, []);

  return (
    <div className={styles.shell}>
      {route === "analysis" && hasProfile ? (
        <AnalysisHeader />
      ) : (
        <header className={styles.header} data-tutorial="header">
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
          {profile && (
            <span className={styles.profile} data-tutorial="profile-current">
              <strong>{profile.name}</strong>
              <span>
                {draft
                  ? t("shell.draftLine", { count: profile.drafts, decks: profile.decks })
                  : t("shell.profileLine", {
                      episode: profile.episodes,
                      cards: profile.cards,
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
                {tab === "profiles" && draft
                  ? t("shell.tabs.draftProfiles")
                  : t(`shell.tabs.${tab}`)}
              </button>
            ))}
          </nav>
          <SyncBadge status={status} />
          {!draft && (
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
          )}
          <button
            type="button"
            className={styles.settingsButton}
            aria-label={t("shell.settings")}
            title={t("shell.settings")}
            aria-current={route === "settings" ? "page" : undefined}
            onClick={() => navigate("settings")}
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
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
            </svg>
          </button>
        </header>
      )}
      {notice && (
        <div className={styles.notice} role="status">
          <span>{notice.text}</span>
          {notice.action && (
            <button type="button" className={styles.noticeAction} onClick={notice.action.run}>
              {notice.action.label}
            </button>
          )}
          <button type="button" onClick={() => showNotice(null)} aria-label={t("common.close")}>
            ×
          </button>
        </div>
      )}
      <main key={profile?.id ?? 0} className={styles.main}>
        <Suspense fallback={null}>
          {route === "settings" ? (
            <Preloaded screen={SettingsScreen} />
          ) : route === "analysis" && hasProfile ? (
            <Preloaded screen={AnalysisScreen} />
          ) : route === "profiles" || hasProfile === false ? (
            <ProfilesScreen firstProfile={hasProfile === false} />
          ) : route === "import" ? (
            <Preloaded screen={ImportScreen} />
          ) : route === "collection" ? (
            <Preloaded screen={CollectionScreen} />
          ) : route === "draft" ? (
            <Preloaded screen={DraftScreen} />
          ) : route === "cubes" ? (
            <Preloaded screen={CubesScreen} />
          ) : route === "rules" ? (
            <Preloaded screen={RulesScreen} />
          ) : (
            <DeckBuilder />
          )}
        </Suspense>
      </main>
      <TutorialHost />
      <UpdateDialog />
      <CardViewer />
    </div>
  );
}
