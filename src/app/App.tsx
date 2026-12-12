import { useEffect } from "react";
import { PreparationScreen } from "../features/sync/PreparationScreen";
import { startSync, useSyncStore } from "../features/sync/syncStore";
import { commands } from "../shared/api/commands";
import { useLanguageStore } from "../shared/i18n/languageStore";
import { Shell } from "./Shell";

export function App() {
  const status = useSyncStore((state) => state.status);
  const screen = useSyncStore((state) => state.screen);
  const languagesLoaded = useLanguageStore((state) => state.loaded);

  useEffect(() => {
    void useLanguageStore.getState().load();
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

  const decided = status !== null && screen !== "pending" && languagesLoaded;
  useEffect(() => {
    if (decided) commands.appReady().catch(() => {});
  }, [decided]);

  if (!status || screen === "pending" || !languagesLoaded) return null;
  if (screen === "preparation") return <PreparationScreen status={status} />;
  return <Shell status={status} />;
}
