import { useEffect } from "react";
import { PreparationScreen } from "../features/sync/PreparationScreen";
import { startSync, useSyncStore } from "../features/sync/syncStore";
import { commands } from "../shared/api/commands";
import { usePreferences } from "../shared/preferences";
import { Shell } from "./Shell";
import { StartupErrorScreen } from "./StartupErrorScreen";

export function App() {
  const status = useSyncStore((state) => state.status);
  const screen = useSyncStore((state) => state.screen);
  const languagesLoaded = usePreferences((state) => state.loaded);

  useEffect(() => {
    void usePreferences.getState().load();
  }, []);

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

  const decided =
    status !== null && languagesLoaded && (screen !== "pending" || status.startupError !== null);
  useEffect(() => {
    if (decided) commands.appReady().catch(() => {});
  }, [decided]);

  if (status?.startupError && languagesLoaded)
    return <StartupErrorScreen error={status.startupError} />;
  if (!status || screen === "pending" || !languagesLoaded) return null;
  if (screen === "preparation") return <PreparationScreen status={status} />;
  return <Shell status={status} />;
}
