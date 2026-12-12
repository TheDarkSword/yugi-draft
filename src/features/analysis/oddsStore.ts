import { create } from "zustand";

export type OddsRow = { cards: number[]; min: number };

const key = (deckId: number) => `yugi-draft:odds:${deckId}`;

function read(deckId: number): OddsRow[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key(deckId)) ?? "[]") as unknown;
    return Array.isArray(stored) ? (stored as OddsRow[]) : [];
  } catch {
    return [];
  }
}

/** The cards and groups whose odds the user follows, kept per deck on this computer. */
export const useOddsStore = create<{
  rows: Record<number, OddsRow[]>;
  load: (deckId: number) => OddsRow[];
  ensure: (deckId: number) => void;
  add: (deckId: number, row: OddsRow) => void;
  remove: (deckId: number, index: number) => void;
}>((set, get) => {
  const save = (deckId: number, rows: OddsRow[]) => {
    localStorage.setItem(key(deckId), JSON.stringify(rows));
    set((state) => ({ rows: { ...state.rows, [deckId]: rows } }));
  };
  return {
    rows: {},
    load: (deckId) => get().rows[deckId] ?? read(deckId),
    ensure: (deckId) => {
      if (!(deckId in get().rows))
        set((state) => ({ rows: { ...state.rows, [deckId]: read(deckId) } }));
    },
    add: (deckId, row) => save(deckId, [...get().load(deckId), row]),
    remove: (deckId, index) =>
      save(
        deckId,
        get()
          .load(deckId)
          .filter((_, i) => i !== index),
      ),
  };
});
