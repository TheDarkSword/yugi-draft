import { create } from "zustand";
import { commands } from "../api/commands";
import type { Language } from "../bindings/Language";
import type { LanguageSettings } from "../bindings/LanguageSettings";
import { i18n } from "./index";

type LanguageState = LanguageSettings & {
  loaded: boolean;
  load: () => Promise<void>;
  change: (languages: LanguageSettings) => Promise<void>;
};

/** Interface and card texts can be in different languages, as in the settings mockup. */
export const useLanguageStore = create<LanguageState>((set) => ({
  ui: "it",
  cards: "it",
  loaded: false,
  load: async () => {
    try {
      const languages = await commands.languageSettings();
      await i18n.changeLanguage(languages.ui);
      set({ ...languages, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  change: async (languages) => {
    await commands.languageSettingsSet(languages);
    await i18n.changeLanguage(languages.ui);
    set(languages);
  },
}));

export const useCardLanguage = (): Language => useLanguageStore((state) => state.cards);

export const cardLanguage = (): Language => useLanguageStore.getState().cards;
