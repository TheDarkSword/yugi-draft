import { create } from "zustand";
import { commands } from "../../shared/api/commands";
import type { Query } from "../../shared/bindings/Query";
import type { SearchResult } from "../../shared/bindings/SearchResult";
import type { Section } from "../../shared/bindings/Section";

const RUN_DELAY_MS = 60;

export type ListKey =
  | "categories"
  | "monsterTypes"
  | "abilities"
  | "attributes"
  | "races"
  | "spellTrapTypes"
  | "rarities"
  | "limits"
  | "archetypes"
  | "imports";

export type ListValue<K extends ListKey> = Query[K][number];

const noRange = { min: null, max: null };

export const emptyQuery = (language: Query["language"] = "it"): Query => ({
  text: "",
  inEffect: false,
  categories: [],
  monsterTypes: [],
  abilities: [],
  attributes: [],
  races: [],
  spellTrapTypes: [],
  level: noRange,
  atk: noRange,
  def: noRange,
  rarities: [],
  limits: [],
  archetypes: [],
  imports: [],
  onlyNew: false,
  owned: noRange,
  wholeFormat: false,
  sort: "default",
  descending: false,
  language,
  deck: null,
});

type SearchState = {
  query: Query;
  result: SearchResult | null;
  error: unknown;
  selected: number | null;
  /** The deck section the selected card was clicked in; `null` for the results. */
  selectedFrom: Section | null;
  update: (patch: Partial<Query>) => void;
  toggle: <K extends ListKey>(key: K, value: ListValue<K>) => void;
  clearFilters: () => void;
  select: (id: number | null, from?: Section | null) => void;
  refresh: () => void;
};

let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;

export const useSearchStore = create<SearchState>((set, get) => {
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const current = ++generation;
      commands
        .search(get().query)
        .then((result) => {
          if (current === generation) set({ result, error: undefined });
        })
        .catch((error: unknown) => {
          if (current === generation) set({ error });
        });
    }, RUN_DELAY_MS);
  };

  return {
    query: emptyQuery(),
    result: null,
    error: undefined,
    selected: null,
    selectedFrom: null,
    update: (patch) => {
      set((state) => ({ query: { ...state.query, ...patch } }));
      schedule();
    },
    toggle: (key, value) => {
      set((state) => {
        const list = state.query[key] as ListValue<typeof key>[];
        const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
        return { query: { ...state.query, [key]: next } };
      });
      schedule();
    },
    clearFilters: () => {
      set((state) => ({
        query: {
          ...emptyQuery(state.query.language),
          text: state.query.text,
          sort: state.query.sort,
          descending: state.query.descending,
          wholeFormat: state.query.wholeFormat,
        },
      }));
      schedule();
    },
    select: (selected, from = null) => set({ selected, selectedFrom: from }),
    refresh: schedule,
  };
});
