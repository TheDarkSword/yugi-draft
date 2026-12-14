import { create } from "zustand";

type Viewing = { ids: readonly number[]; index: number };

/** The card shown large over the screen, among the list it was opened from. */
export const useCardViewer = create<{
  viewing: Viewing | null;
  show: (ids: readonly number[], index: number) => void;
  step: (delta: number) => void;
  close: () => void;
}>((set, get) => ({
  viewing: null,
  show: (ids, index) => set({ viewing: { ids, index } }),
  step: (delta) => {
    const viewing = get().viewing;
    if (!viewing) return;
    const index = viewing.index + delta;
    if (index >= 0 && index < viewing.ids.length) set({ viewing: { ...viewing, index } });
  },
  close: () => set({ viewing: null }),
}));
