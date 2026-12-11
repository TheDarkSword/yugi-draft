import { useEffect, useState } from "react";
import { PreparationScreen } from "../features/sync/PreparationScreen";
import { SyncBadge } from "../features/sync/SyncBadge";
import { startSync, useSyncStore } from "../features/sync/syncStore";
import { commands } from "../shared/api/commands";
import type { AppInfo } from "../shared/bindings/AppInfo";
import type { SyncStatus } from "../shared/bindings/SyncStatus";
import styles from "./App.module.css";

export function App() {
  const status = useSyncStore((state) => state.status);
  const screen = useSyncStore((state) => state.screen);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    startSync()
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  if (!status || screen === "pending") return null;
  if (screen === "preparation") return <PreparationScreen status={status} />;
  return <Shell status={status} />;
}

function Shell({ status }: { status: SyncStatus }) {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    commands
      .appInfo()
      .then(setInfo)
      .catch(() => {});
  }, []);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>Yugi-Draft</span>
        {info && <span className={styles.version}>v{info.version}</span>}
        <SyncBadge status={status} />
      </header>
      <main className={styles.main} />
    </div>
  );
}
