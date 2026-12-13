import { invoke } from "@tauri-apps/api/core";
import type { TutorialState, TutorialStorage } from "./types";

export const emptyState = (): TutorialState => ({
  offer: "pending",
  completed: [],
  position: null,
  seen: null,
});

export const tauriStorage: TutorialStorage = {
  load: () => invoke<TutorialState>("plugin:tutorial|load"),
  save: (state) => invoke<void>("plugin:tutorial|save", { state }),
  reset: () => invoke<TutorialState>("plugin:tutorial|reset"),
};

export function memoryStorage(initial: Partial<TutorialState> = {}): TutorialStorage & {
  saved: TutorialState[];
} {
  let current: TutorialState = { ...emptyState(), ...initial };
  const saved: TutorialState[] = [];
  return {
    saved,
    load: async () => current,
    save: async (state) => {
      current = state;
      saved.push(state);
    },
    reset: async () => {
      current = emptyState();
      return current;
    },
  };
}
