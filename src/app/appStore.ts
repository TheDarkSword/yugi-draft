import { create } from "zustand";
import { commands, errorPayload } from "../shared/api/commands";
import type { CollectionOverview } from "../shared/bindings/CollectionOverview";

export type Route = "cards" | "collection" | "import" | "profiles";

type AppState = {
  route: Route;
  overview: CollectionOverview | null;
  hasProfile: boolean | null;
  notice: string | null;
  navigate: (route: Route) => void;
  refresh: () => Promise<void>;
  showNotice: (notice: string | null) => void;
};

export const useAppStore = create<AppState>((set) => ({
  route: "cards",
  overview: null,
  hasProfile: null,
  notice: null,
  navigate: (route) => set({ route, notice: null }),
  showNotice: (notice) => set({ notice }),
  refresh: async () => {
    try {
      const overview = await commands.collectionOverview();
      set({ overview, hasProfile: true });
    } catch (error) {
      if (errorPayload(error).kind === "notFound") {
        set({ overview: null, hasProfile: false, route: "profiles" });
      }
    }
  },
}));
