import { useEffect } from "react";
import { PreparationScreen } from "../features/sync/PreparationScreen";
import { startSync, useSyncStore } from "../features/sync/syncStore";
import { commands } from "../shared/api/commands";
import { Shell } from "./Shell";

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

  const decided = status !== null && screen !== "pending";
  useEffect(() => {
    if (decided) commands.appReady().catch(() => {});
  }, [decided]);

  if (!status || screen === "pending") return null;
  if (screen === "preparation") return <PreparationScreen status={status} />;
  return <Shell status={status} />;
}
