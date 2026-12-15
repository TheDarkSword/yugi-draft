import { useMemo } from "react";
import { create } from "zustand";
import { isDraftProfile } from "../../app/profileKind";
import { commands } from "../../shared/api/commands";
import type { DeckCard } from "../../shared/bindings/DeckCard";
import type { DeckCheck } from "../../shared/bindings/DeckCheck";
import type { DeckImported } from "../../shared/bindings/DeckImported";
import type { DeckListItem } from "../../shared/bindings/DeckListItem";
import type { Section } from "../../shared/bindings/Section";
import type { Sections } from "../../shared/bindings/Sections";
import { i18n } from "../../shared/i18n";
import { cardLanguage } from "../../shared/preferences";
import {
  type Blocked,
  type Cards,
  emptySections,
  SECTION_MAX,
  type Slot,
  sideMove,
  slotToRemove,
  sortIds,
  targetSection,
  usage,
  whyNot,
  withCard,
  withoutSlot,
} from "./deckRules";

const HISTORY = 100;

export type DropTarget = "deck" | "side";
export type SaveState = "saved" | "saving" | "failed";

type DeckState = {
  list: DeckListItem[] | null;
  deckId: number | null;
  name: string;
  coverCardId: number | null;
  sections: Sections;
  cards: Cards;
  check: DeckCheck | null;
  past: Sections[];
  future: Sections[];
  save: SaveState;
  error: unknown;
  load: () => Promise<void>;
  open: (id: number) => Promise<void>;
  create: (name: string) => Promise<void>;
  duplicate: (id: number, name: string) => Promise<void>;
  rename: (id: number, name: string) => Promise<void>;
  remove: (id: number) => Promise<void>;
  setCover: (cardId: number | null) => Promise<void>;
  importYdk: (path: string) => Promise<DeckImported>;
  ensureCards: (ids: number[]) => Promise<void>;
  flush: () => Promise<void>;
  add: (id: number, side?: boolean) => Promise<Blocked | null>;
  removeSlot: (slot: Slot) => void;
  removeCopy: (id: number, from?: Section | null) => void;
  moveSide: (id: number, from: Section | null) => Promise<void>;
  drop: (id: number, from: Slot | null, target: DropTarget | null) => Promise<void>;
  undo: () => void;
  redo: () => void;
};

const indexCards = (cards: DeckCard[]): Cards =>
  Object.fromEntries(cards.map((card) => [card.id, card]));

const sorted = (sections: Sections, cards: Cards): Sections => ({
  main: sortIds(sections.main, cards, cardLanguage()),
  extra: sortIds(sections.extra, cards, cardLanguage()),
  side: sortIds(sections.side, cards, cardLanguage()),
});

let saving: Promise<unknown> = Promise.resolve();
let saveGeneration = 0;

export const useDeckStore = create<DeckState>((set, get) => {
  const persist = () => {
    const { deckId, sections } = get();
    if (deckId === null) return;
    const generation = ++saveGeneration;
    set({ save: "saving" });
    saving = saving
      .catch(() => {})
      .then(() => commands.deckSave(deckId, sections))
      .then((check) => {
        set((state) => ({
          list: (state.list ?? []).map((item) =>
            item.id === deckId
              ? {
                  ...item,
                  valid: check.valid,
                  main: sections.main.length,
                  extra: sections.extra.length,
                  side: sections.side.length,
                  coverCardId: state.coverCardId ?? sections.main[0] ?? null,
                }
              : item,
          ),
        }));
        if (generation === saveGeneration && get().deckId === deckId)
          set({ check, save: "saved", error: undefined });
      })
      .catch((error: unknown) => {
        if (generation === saveGeneration) set({ save: "failed", error });
      });
  };

  const commit = (next: Sections) => {
    set((state) => ({
      past: [...state.past, state.sections].slice(-HISTORY),
      future: [],
      sections: next,
    }));
    persist();
  };

  const refreshList = async () => set({ list: await commands.decksList() });

  const reset = () =>
    set({
      deckId: null,
      name: "",
      coverCardId: null,
      sections: emptySections(),
      cards: {},
      check: null,
      past: [],
      future: [],
      save: "saved",
    });

  return {
    list: null,
    deckId: null,
    name: "",
    coverCardId: null,
    sections: emptySections(),
    cards: {},
    check: null,
    past: [],
    future: [],
    save: "saved",
    error: undefined,

    load: async () => {
      try {
        await saving.catch(() => {});
        const list = await commands.decksList();
        set({ list, error: undefined });
        const current = get().deckId;
        const target = list.find((deck) => deck.id === current)?.id ?? list[0]?.id;
        if (target === undefined) reset();
        else await get().open(target);
      } catch (error) {
        set({ error });
      }
    },

    open: async (id) => {
      await saving.catch(() => {});
      const view = await commands.deckOpen(id);
      const cards = indexCards(view.cards);
      set({
        deckId: id,
        name: view.deck.name,
        coverCardId: view.deck.coverCardId,
        sections: sorted(view.deck.sections, cards),
        cards,
        check: view.check,
        past: [],
        future: [],
        save: "saved",
        error: undefined,
      });
    },

    create: async (name) => {
      const id = await commands.deckCreate(name);
      await refreshList();
      await get().open(id);
    },

    duplicate: async (id, name) => {
      await saving.catch(() => {});
      const copy = await commands.deckDuplicate(id, name);
      await refreshList();
      await get().open(copy);
    },

    rename: async (id, name) => {
      await commands.deckRename(id, name);
      await refreshList();
      if (get().deckId === id) set({ name: name.trim() });
    },

    remove: async (id) => {
      await saving.catch(() => {});
      await commands.deckDelete(id);
      if (get().deckId === id) reset();
      await get().load();
    },

    setCover: async (cardId) => {
      const { deckId, sections } = get();
      if (deckId === null) return;
      await commands.deckSetCover(deckId, cardId);
      set((state) => ({
        coverCardId: cardId,
        list: (state.list ?? []).map((item) =>
          item.id === deckId ? { ...item, coverCardId: cardId ?? sections.main[0] ?? null } : item,
        ),
      }));
    },

    importYdk: async (path) => {
      const imported = await commands.deckImport(path);
      await refreshList();
      await get().open(imported.id);
      return imported;
    },

    flush: async () => {
      await saving.catch(() => {});
    },

    ensureCards: async (ids) => {
      const known = get().cards;
      const missing = [...new Set(ids)].filter((id) => !(id in known));
      if (missing.length === 0) return;
      const fetched = await commands.deckCards(missing, isDraftProfile() ? get().deckId : null);
      set((state) => ({ cards: { ...state.cards, ...indexCards(fetched) } }));
    },

    add: async (id, side = false) => {
      if (get().deckId === null) {
        if (isDraftProfile()) return { kind: "notOwned" };
        await get().create(i18n.t("deck.defaultName"));
      }
      await get().ensureCards([id]);
      const { sections, cards } = get();
      const card = cards[id];
      if (!card) return { kind: "notOwned" };
      const section = targetSection(card, side);
      const blocked = whyNot(sections, cards, card, section);
      if (blocked) return blocked;
      commit(withCard(sections, section, id, cards, cardLanguage()));
      return null;
    },

    removeSlot: (slot) => {
      if (get().sections[slot.section][slot.index] === undefined) return;
      commit(withoutSlot(get().sections, slot));
    },

    removeCopy: (id, from = null) => {
      const slot = slotToRemove(get().sections, id, from);
      if (slot) get().removeSlot(slot);
    },

    moveSide: async (id, from) => {
      const move = sideMove(get().sections, id, from);
      if (move.kind === "addSide") await get().add(id, true);
      else await get().drop(id, move.slot, move.kind === "toSide" ? "side" : "deck");
    },

    drop: async (id, from, target) => {
      if (!from) {
        if (target) await get().add(id, target === "side");
        return;
      }
      if (!target) {
        get().removeSlot(from);
        return;
      }
      const { sections, cards } = get();
      const card = cards[id];
      const section = card ? targetSection(card, target === "side") : null;
      if (!card || !section || section === from.section) return;
      const without = withoutSlot(sections, from);
      if (without[section].length >= SECTION_MAX[section]) return;
      commit(withCard(without, section, id, cards, cardLanguage()));
    },

    undo: () => {
      const { past, sections, future } = get();
      const previous = past.at(-1);
      if (!previous) return;
      set({ past: past.slice(0, -1), future: [sections, ...future], sections: previous });
      persist();
    },

    redo: () => {
      const { past, sections, future } = get();
      const next = future[0];
      if (!next) return;
      set({ past: [...past, sections], future: future.slice(1), sections: next });
      persist();
    },
  };
});

export function useDeckUsage(): Map<number, number> {
  const sections = useDeckStore((state) => state.sections);
  return useMemo(() => usage(sections), [sections]);
}
