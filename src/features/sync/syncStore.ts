import { create } from "zustand";
import { commands, events } from "../../shared/api/commands";
import type { ImageProgress } from "../../shared/bindings/ImageProgress";
import type { SyncStatus } from "../../shared/bindings/SyncStatus";

export type Screen = "pending" | "preparation" | "program";

type SyncState = {
  status: SyncStatus | null;
  screen: Screen;
  apply: (status: SyncStatus) => void;
  enterProgram: () => void;
};

export const imagesIncomplete = (images: ImageProgress) =>
  images.ready + images.unavailable < images.total;

// Decided once at startup, after the local catalog is read and the quick image check is done, so
// the screens never flash: the download screen while anything is missing (until the user moves
// on), otherwise the program. While the stage is still "starting", a missing catalog only means
// it is being read from disk.
function chooseScreen(current: Screen, status: SyncStatus): Screen {
  if (current !== "pending") return current;
  if (status.catalogCards === null)
    return status.stage.kind === "starting" ? "pending" : "preparation";
  if (status.images.checking || status.images.total === 0) return "pending";
  return imagesIncomplete(status.images) ? "preparation" : "program";
}

export const useSyncStore = create<SyncState>((set) => ({
  status: null,
  screen: "pending",
  apply: (status) => set((state) => ({ status, screen: chooseScreen(state.screen, status) })),
  enterProgram: () => set({ screen: "program" }),
}));

export async function startSync(): Promise<() => void> {
  const { apply } = useSyncStore.getState();
  const unlisten = await events.onSyncStatus(apply);
  apply(await commands.syncStatus());
  return unlisten;
}
