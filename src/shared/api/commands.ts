import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppInfo } from "../bindings/AppInfo";
import type { BackupFile } from "../bindings/BackupFile";
import type { BanlistInfo } from "../bindings/BanlistInfo";
import type { BanlistMode } from "../bindings/BanlistMode";
import type { BanlistRow } from "../bindings/BanlistRow";
import type { BanlistView } from "../bindings/BanlistView";
import type { CardEntry } from "../bindings/CardEntry";
import type { CollectionOverview } from "../bindings/CollectionOverview";
import type { DataInfo } from "../bindings/DataInfo";
import type { DeckCard } from "../bindings/DeckCard";
import type { DeckCheck } from "../bindings/DeckCheck";
import type { DeckImpact } from "../bindings/DeckImpact";
import type { DeckImported } from "../bindings/DeckImported";
import type { DeckListItem } from "../bindings/DeckListItem";
import type { DeckView } from "../bindings/DeckView";
import type { ErrorPayload } from "../bindings/ErrorPayload";
import type { ExportResult } from "../bindings/ExportResult";
import type { ExportSettings } from "../bindings/ExportSettings";
import type { HistoryEntry } from "../bindings/HistoryEntry";
import type { ImportPreview } from "../bindings/ImportPreview";
import type { ImportRequest } from "../bindings/ImportRequest";
import type { OwnedCard } from "../bindings/OwnedCard";
import type { Preferences } from "../bindings/Preferences";
import type { Profile } from "../bindings/Profile";
import type { Query } from "../bindings/Query";
import type { Sandbox } from "../bindings/Sandbox";
import type { SandboxNames } from "../bindings/SandboxNames";
import type { SandboxStage } from "../bindings/SandboxStage";
import type { SearchFacets } from "../bindings/SearchFacets";
import type { SearchResult } from "../bindings/SearchResult";
import type { Sections } from "../bindings/Sections";
import type { SyncStatus } from "../bindings/SyncStatus";
import type { VerifyReport } from "../bindings/VerifyReport";

export const commands = {
  appInfo: () => invoke<AppInfo>("app_info"),
  appReady: () => invoke<void>("app_ready"),
  syncStatus: () => invoke<SyncStatus>("sync_status"),
  verifyImages: () => invoke<VerifyReport>("verify_images"),
  lastVerify: () => invoke<VerifyReport | null>("last_verify"),
  repairImages: () => invoke<VerifyReport | null>("repair_images"),
  dataInfo: () => invoke<DataInfo>("data_info"),
  backupsList: () => invoke<BackupFile[]>("backups_list"),
  backupCreate: () => invoke<void>("backup_create"),
  backupRestore: (name: string) => invoke<void>("backup_restore", { name }),

  profilesList: () => invoke<Profile[]>("profiles_list"),
  profileCreate: (name: string, banlist: string | null) =>
    invoke<Profile>("profile_create", { name, banlist }),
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

  banlistView: () => invoke<BanlistView>("banlist_view"),
  banlistCandidates: (query: string) => invoke<BanlistRow[]>("banlist_candidates", { query }),
  banlistSet: (cardId: number, limit: number | null) =>
    invoke<void>("banlist_set", { cardId, limit }),
  banlistReset: () => invoke<void>("banlist_reset"),
  banlistLists: () => invoke<BanlistInfo[]>("banlist_lists"),
  banlistChange: (banlist: string | null) => invoke<void>("banlist_change", { banlist }),
  banlistSetMode: (mode: BanlistMode) => invoke<void>("banlist_set_mode", { mode }),
  banlistSetTraditional: (traditional: boolean) =>
    invoke<void>("banlist_set_traditional", { traditional }),

  decksList: () => invoke<DeckListItem[]>("decks_list"),
  deckOpen: (deckId: number) => invoke<DeckView>("deck_open", { deckId }),
  deckCards: (ids: number[]) => invoke<DeckCard[]>("deck_cards", { ids }),
  deckSave: (deckId: number, sections: Sections) =>
    invoke<DeckCheck>("deck_save", { deckId, sections }),
  deckCreate: (name: string) => invoke<number>("deck_create", { name }),
  deckDuplicate: (deckId: number, name: string) =>
    invoke<number>("deck_duplicate", { deckId, name }),
  deckRename: (deckId: number, name: string) => invoke<void>("deck_rename", { deckId, name }),
  deckDelete: (deckId: number) => invoke<void>("deck_delete", { deckId }),
  deckSetCover: (deckId: number, cardId: number | null) =>
    invoke<void>("deck_set_cover", { deckId, cardId }),
  deckImport: (path: string) => invoke<DeckImported>("deck_import", { path }),
  deckExport: (deckId: number, overwrite: boolean) =>
    invoke<ExportResult>("deck_export", { deckId, overwrite }),
  deckExportTo: (deckId: number, path: string) =>
    invoke<string>("deck_export_to", { deckId, path }),

  tutorialSandbox: (stage: SandboxStage, names: SandboxNames) =>
    invoke<Sandbox>("tutorial_sandbox", { until: stage, names }),
  tutorialSandboxClose: () => invoke<void>("tutorial_sandbox_close"),

  exportSettings: () => invoke<ExportSettings>("export_settings"),
  exportFolderSet: (folder: string | null) =>
    invoke<ExportSettings>("export_folder_set", { folder }),
  revealExport: (path: string | null) => invoke<void>("reveal_export", { path }),
  preferences: () => invoke<Preferences>("preferences"),
  preferencesSet: (preferences: Preferences) => invoke<void>("preferences_set", { preferences }),
  revealDataFolder: () => invoke<void>("reveal_data_folder"),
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
