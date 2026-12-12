import { create } from "zustand";
import { commands } from "./api/commands";
import type { Language } from "./bindings/Language";
import type { Preferences } from "./bindings/Preferences";
import { i18n } from "./i18n";

type PreferencesState = Preferences & {
  loaded: boolean;
  load: () => Promise<void>;
  change: (patch: Partial<Preferences>) => Promise<void>;
};

/** Saved in the user database; loaded before the first screen so the language never flips. */
export const usePreferences = create<PreferencesState>((set, get) => ({
  ui: "it",
  cards: "it",
  checkUpdates: true,
  loaded: false,
  load: async () => {
    try {
      const preferences = await commands.preferences();
      await i18n.changeLanguage(preferences.ui);
      set({ ...preferences, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  change: async (patch) => {
    const { ui, cards, checkUpdates } = get();
    const next = { ui, cards, checkUpdates, ...patch };
    await commands.preferencesSet(next);
    if (next.ui !== ui) await i18n.changeLanguage(next.ui);
    set(next);
  },
}));

export const useCardLanguage = (): Language => usePreferences((state) => state.cards);

export const cardLanguage = (): Language => usePreferences.getState().cards;
