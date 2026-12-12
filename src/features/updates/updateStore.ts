import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import { useDeckStore } from "../decks/deckStore";

export type UpdateStatus = "idle" | "checking" | "upToDate" | "available" | "installing" | "failed";

type UpdateState = {
  status: UpdateStatus;
  version: string | null;
  checkedAt: number | null;
  progress: number | null;
  check: () => Promise<boolean>;
  install: () => Promise<void>;
};

let pending: Update | null = null;

/** Signed updates from the GitHub releases; installing always waits for the user's confirmation. */
export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: "idle",
  version: null,
  checkedAt: null,
  progress: null,
  check: async () => {
    if (get().status === "checking" || get().status === "installing") return false;
    set({ status: "checking" });
    try {
      pending = await check();
      set({
        status: pending ? "available" : "upToDate",
        version: pending?.version ?? null,
        checkedAt: Date.now(),
      });
      return pending !== null;
    } catch {
      set({ status: "failed", checkedAt: Date.now() });
      return false;
    }
  },
  install: async () => {
    if (!pending) return;
    set({ status: "installing", progress: 0 });
    await useDeckStore.getState().flush();
    let total = 0;
    let done = 0;
    try {
      await pending.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        else if (event.event === "Progress") {
          done += event.data.chunkLength;
          set({ progress: total > 0 ? done / total : null });
        }
      });
      await relaunch();
    } catch {
      set({ status: "failed", progress: null });
    }
  },
}));
