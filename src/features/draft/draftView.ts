import { create } from "zustand";

/** Bumped when something outside the Draft screen changes the Draft in progress. */
export const useDraftView = create<{ generation: number; reload: () => void }>((set) => ({
  generation: 0,
  reload: () => set((state) => ({ generation: state.generation + 1 })),
}));
