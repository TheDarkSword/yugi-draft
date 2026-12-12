import { useEffect } from "react";
import { create } from "zustand";
import { commands } from "../../shared/api/commands";
import { useCardLanguage } from "../../shared/i18n/languageStore";

const FLUSH_DELAY_MS = 30;

type Names = Record<number, { it: string | null; en: string }>;

const useNames = create<{ names: Names }>(() => ({ names: {} }));
const pending = new Set<number>();
let timer: ReturnType<typeof setTimeout> | undefined;

function request(id: number) {
  if (id in useNames.getState().names || pending.has(id)) return;
  pending.add(id);
  clearTimeout(timer);
  timer = setTimeout(() => {
    const ids = [...pending];
    pending.clear();
    commands
      .cardsLookup(ids)
      .then((cards) =>
        useNames.setState((state) => {
          const names = { ...state.names };
          for (const card of cards) names[card.id] = { it: card.nameIt, en: card.nameEn };
          return { names };
        }),
      )
      .catch(() => {});
  }, FLUSH_DELAY_MS);
}

/** Card names arrive in batches for the tiles on screen, instead of with every search result. */
export function useCardName(id: number): string | undefined {
  const language = useCardLanguage();
  const entry = useNames((state) => state.names[id]);
  useEffect(() => request(id), [id]);
  if (!entry) return undefined;
  return language === "en" ? entry.en : (entry.it ?? entry.en);
}
