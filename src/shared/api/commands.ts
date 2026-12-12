import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppInfo } from "../bindings/AppInfo";
import type { CardEntry } from "../bindings/CardEntry";
import type { CollectionOverview } from "../bindings/CollectionOverview";
import type { DeckImpact } from "../bindings/DeckImpact";
import type { ErrorPayload } from "../bindings/ErrorPayload";
import type { FormatPreset } from "../bindings/FormatPreset";
import type { HistoryEntry } from "../bindings/HistoryEntry";
import type { ImportPreview } from "../bindings/ImportPreview";
import type { ImportRequest } from "../bindings/ImportRequest";
import type { OwnedCard } from "../bindings/OwnedCard";
import type { Profile } from "../bindings/Profile";
import type { Query } from "../bindings/Query";
import type { SearchFacets } from "../bindings/SearchFacets";
import type { SearchResult } from "../bindings/SearchResult";
import type { SyncStatus } from "../bindings/SyncStatus";
import type { VerifyReport } from "../bindings/VerifyReport";

export const commands = {
  appInfo: () => invoke<AppInfo>("app_info"),
  syncStatus: () => invoke<SyncStatus>("sync_status"),
  verifyImages: () => invoke<VerifyReport>("verify_images"),

  profilesList: () => invoke<Profile[]>("profiles_list"),
  profileCreate: (name: string, preset: FormatPreset) =>
    invoke<Profile>("profile_create", { name, preset }),
  profileRename: (id: number, name: string) => invoke<void>("profile_rename", { id, name }),
  profileSetArchived: (id: number, archived: boolean) =>
    invoke<void>("profile_set_archived", { id, archived }),
  profileDelete: (id: number) => invoke<void>("profile_delete", { id }),
  profileActivate: (id: number) => invoke<void>("profile_activate", { id }),

  collectionOverview: () => invoke<CollectionOverview>("collection_overview"),
  collectionHistory: () => invoke<HistoryEntry[]>("collection_history"),
  importCards: (importId: number) => invoke<CardEntry[]>("import_cards", { importId }),
  importPreview: (path: string) => invoke<ImportPreview>("import_preview", { path }),
  importConfirm: (request: ImportRequest) => invoke<number>("import_confirm", { request }),
  importUndoImpact: (importId: number) => invoke<DeckImpact[]>("import_undo_impact", { importId }),
  importUndo: (importId: number) => invoke<void>("import_undo", { importId }),
  manualChange: (cardId: number, qty: number, reason: string | null) =>
    invoke<void>("manual_change", { cardId, qty, reason }),
  manualUndo: (movementId: number) => invoke<void>("manual_undo", { movementId }),
  cardsFind: (query: string) => invoke<CardEntry[]>("cards_find", { query }),
  cardsLookup: (ids: number[]) => invoke<CardEntry[]>("cards_lookup", { ids }),

  search: (query: Query) => invoke<SearchResult>("search", { query }),
  searchFacets: () => invoke<SearchFacets>("search_facets"),
  cardDetail: (id: number) => invoke<OwnedCard>("card_detail", { id }),
} as const;

export const events = {
  onSyncStatus: (handler: (status: SyncStatus) => void): Promise<UnlistenFn> =>
    listen<SyncStatus>("sync-status", (event) => handler(event.payload)),
} as const;

export function errorPayload(error: unknown): ErrorPayload {
  if (typeof error === "object" && error !== null && "kind" in error && "message" in error) {
    return error as ErrorPayload;
  }
  return { kind: "invalidData", message: String(error) };
}
