import { create } from "zustand";
import { commands, errorPayload } from "../shared/api/commands";
import type { CollectionOverview } from "../shared/bindings/CollectionOverview";
import type { Profile } from "../shared/bindings/Profile";

export type Route =
  | "cards"
  | "collection"
  | "import"
  | "profiles"
  | "settings"
  | "analysis"
  | "draft"
  | "cubes"
  | "rules";

const PROGRESSION_ONLY: Route[] = ["collection", "import"];
const DRAFT_ONLY: Route[] = ["draft", "cubes", "rules"];

/** A screen of the other kind of profile gives way to the first screen of this one. */
function fitting(route: Route, profile: Profile): Route {
  if (profile.kind === "draft") return PROGRESSION_ONLY.includes(route) ? "draft" : route;
  return DRAFT_ONLY.includes(route) ? "cards" : route;
}

export type Notice = { text: string; action?: { label: string; run: () => void } };

type AppState = {
  route: Route;
  profile: Profile | null;
  overview: CollectionOverview | null;
  hasProfile: boolean | null;
  notice: Notice | null;
  pendingImport: string | null;
  analysisFocus: "hand" | "stats";
  openAnalysis: (focus: "hand" | "stats") => void;
  navigate: (route: Route) => void;
  requestImport: (path: string) => void;
  refresh: () => Promise<void>;
  showNotice: (text: string | null, action?: Notice["action"]) => void;
};

export const useAppStore = create<AppState>((set) => ({
  route: "cards",
  profile: null,
  overview: null,
  hasProfile: null,
  notice: null,
  pendingImport: null,
  analysisFocus: "hand",
  openAnalysis: (analysisFocus) => set({ route: "analysis", analysisFocus, notice: null }),
  navigate: (route) => set({ route, notice: null }),
  requestImport: (pendingImport) => set({ pendingImport, route: "import", notice: null }),
  showNotice: (text, action) =>
    set({ notice: text === null ? null : action ? { text, action } : { text } }),
  refresh: async () => {
    try {
      const profile = (await commands.profilesList()).find((p) => p.active) ?? null;
      if (!profile) {
        set({ profile: null, overview: null, hasProfile: false, route: "profiles" });
        return;
      }
      set((state) => ({
        profile,
        hasProfile: true,
        route:
          state.profile === null && state.route === "cards" && profile.kind === "draft"
            ? "draft"
            : fitting(state.route, profile),
      }));
      const overview = await commands.collectionOverview();
      set({ overview, profile: overview.profile });
    } catch (error) {
      if (errorPayload(error).kind === "notFound") {
        set({ profile: null, overview: null, hasProfile: false, route: "profiles" });
      }
    }
  },
}));
