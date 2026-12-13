import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import { useDeckStore } from "../decks/deckStore";

export type UpdateStatus = "idle" | "checking" | "upToDate" | "available" | "installing" | "failed";

type UpdateState = {
  status: UpdateStatus;
  version: string | null;
  notes: string | null;
  checkedAt: number | null;
  progress: number | null;
  /** The dialog that tells about a new version found at startup. */
  offered: boolean;
  check: () => Promise<boolean>;
  offer: () => Promise<void>;
  dismiss: () => void;
  install: () => Promise<void>;
};

let pending: Update | null = null;

/** Signed updates from the GitHub releases; installing always waits for the user's confirmation. */
export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: "idle",
  version: null,
  notes: null,
  checkedAt: null,
  progress: null,
  offered: false,
  check: async () => {
    if (get().status === "checking" || get().status === "installing") return false;
    set({ status: "checking" });
    try {
      pending = await check();
      set({
        status: pending ? "available" : "upToDate",
        version: pending?.version ?? null,
        notes: pending?.body?.trim() || null,
        checkedAt: Date.now(),
      });
      return pending !== null;
    } catch {
      set({ status: "failed", checkedAt: Date.now() });
      return false;
    }
  },
  offer: async () => {
    if (await get().check()) set({ offered: true });
  },
  dismiss: () => set({ offered: false }),
  install: async () => {
    if (!pending || get().status === "installing") return;
    set({ status: "installing", progress: 0, offered: false });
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

/** The release notes are written in Italian, then English after a `---` line. */
export function notesFor(notes: string, language: string): string {
  const [italian = "", english] = notes.split(/\n-{3,}\n/);
  const text = (language === "en" && english ? english : italian).trim();
  return text.replace(/^Yugi-Draft \S+\n+/, "");
}
