import { create } from "zustand";
import { commands, events } from "../../shared/api/commands";
import type { SyncStatus } from "../../shared/bindings/SyncStatus";

export type Screen = "pending" | "preparation" | "program";

type SyncState = {
  status: SyncStatus | null;
  screen: Screen;
  apply: (status: SyncStatus) => void;
  enterProgram: () => void;
};

// Decided once, from the first status: the backend knows at startup whether the local catalog and
// all its images are there, so the right screen shows at once and never flashes.
function chooseScreen(current: Screen, status: SyncStatus): Screen {
  if (current !== "pending") return current;
  return status.boot === "program" ? "program" : "preparation";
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
