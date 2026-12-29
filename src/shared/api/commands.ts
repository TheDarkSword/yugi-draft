import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppInfo } from "../bindings/AppInfo";
import type { BackupFile } from "../bindings/BackupFile";
import type { BanlistInfo } from "../bindings/BanlistInfo";
import type { BanlistMode } from "../bindings/BanlistMode";
import type { BanlistRow } from "../bindings/BanlistRow";
import type { BanlistView } from "../bindings/BanlistView";
import type { CardEntry } from "../bindings/CardEntry";
import type { ClearImpact } from "../bindings/ClearImpact";
import type { CollectionOverview } from "../bindings/CollectionOverview";
import type { CsvPreview } from "../bindings/CsvPreview";
import type { CubeCard } from "../bindings/CubeCard";
import type { CubeSummary } from "../bindings/CubeSummary";
import type { CubeView } from "../bindings/CubeView";
import type { DataInfo } from "../bindings/DataInfo";
import type { DeckCard } from "../bindings/DeckCard";
import type { DeckCheck } from "../bindings/DeckCheck";
import type { DeckImpact } from "../bindings/DeckImpact";
import type { DeckImported } from "../bindings/DeckImported";
import type { DeckListItem } from "../bindings/DeckListItem";
import type { DeckView } from "../bindings/DeckView";
import type { DraftReview } from "../bindings/DraftReview";
import type { DraftRules } from "../bindings/DraftRules";
import type { DraftState } from "../bindings/DraftState";
import type { DraftSummary } from "../bindings/DraftSummary";
import type { ErrorPayload } from "../bindings/ErrorPayload";
import type { ExportResult } from "../bindings/ExportResult";
import type { ExportSettings } from "../bindings/ExportSettings";
import type { HistoryEntry } from "../bindings/HistoryEntry";
import type { ImportChoices } from "../bindings/ImportChoices";
import type { ImportPreview } from "../bindings/ImportPreview";
import type { ImportRequest } from "../bindings/ImportRequest";
import type { OwnedCard } from "../bindings/OwnedCard";
import type { PackagePreview } from "../bindings/PackagePreview";
import type { PoolProblem } from "../bindings/PoolProblem";
import type { Preferences } from "../bindings/Preferences";
import type { Profile } from "../bindings/Profile";
import type { ProfileKind } from "../bindings/ProfileKind";
import type { Query } from "../bindings/Query";
import type { Rarity } from "../bindings/Rarity";
import type { RarityRow } from "../bindings/RarityRow";
import type { RulesProblem } from "../bindings/RulesProblem";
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
  profileCreate: (name: string, kind: ProfileKind, banlist: string | null) =>
    invoke<Profile>("profile_create", { name, kind, banlist }),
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
  collectionClearImpact: () => invoke<ClearImpact>("collection_clear_impact"),
  collectionClear: () => invoke<void>("collection_clear"),
  manualChange: (cardId: number, qty: number, reason: string | null) =>
    invoke<void>("manual_change", { cardId, qty, reason }),
  manualUndo: (movementId: number) => invoke<void>("manual_undo", { movementId }),
  cardsFind: (query: string) => invoke<CardEntry[]>("cards_find", { query }),
  cardsLookup: (ids: number[]) => invoke<CardEntry[]>("cards_lookup", { ids }),

  search: (query: Query) => invoke<SearchResult>("search", { query }),
  searchFacets: () => invoke<SearchFacets>("search_facets"),
  cardDetail: (id: number, deck: number | null = null) =>
    invoke<OwnedCard>("card_detail", { id, deck }),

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
  deckCards: (ids: number[], deck: number | null = null) =>
    invoke<DeckCard[]>("deck_cards", { ids, deck }),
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

  cubesList: () => invoke<CubeSummary[]>("cubes_list"),
  cubeOpen: (key: string) => invoke<CubeView>("cube_open", { key }),
  cubeCreate: (name: string, description: string, cards: number[]) =>
    invoke<string>("cube_create", { name, description, cards }),
  cubeClone: (key: string, name: string) => invoke<string>("cube_clone", { key, name }),
  cubeUpdate: (key: string, name: string, description: string, coverCardId: number | null) =>
    invoke<void>("cube_update", { key, name, description, coverCardId }),
  cubeAdd: (key: string, ids: number[]) => invoke<void>("cube_add", { key, ids }),
  cubeRemove: (key: string, ids: number[]) => invoke<void>("cube_remove", { key, ids }),
  cubeDelete: (key: string) => invoke<void>("cube_delete", { key }),
  cubeCandidates: (query: string) => invoke<CubeCard[]>("cube_candidates", { query }),
  cubeImportPreview: (path: string) => invoke<CsvPreview>("cube_import_preview", { path }),
  cubeExport: (key: string, path: string) => invoke<string>("cube_export", { key, path }),

  rarityView: () => invoke<RarityRow[]>("rarity_view"),
  rarityCandidates: (query: string) => invoke<RarityRow[]>("rarity_candidates", { query }),
  raritySet: (cardId: number, rarity: Rarity | null) =>
    invoke<void>("rarity_set", { cardId, rarity }),
  rarityCopyFrom: (from: number, replace: boolean) =>
    invoke<void>("rarity_copy_from", { from, replace }),
  draftRules: () => invoke<DraftRules>("draft_rules"),
  draftRulesCheck: (rules: DraftRules) => invoke<RulesProblem[]>("draft_rules_check", { rules }),
  draftRulesSave: (rules: DraftRules) => invoke<void>("draft_rules_save", { rules }),

  draftCurrent: () => invoke<DraftState | null>("draft_current"),
  draftCheck: (key: string) => invoke<PoolProblem[]>("draft_check", { key }),
  draftStart: (key: string) => invoke<DraftState>("draft_start", { key }),
  draftPick: (cardId: number) => invoke<DraftState>("draft_pick", { cardId }),
  draftAbandon: () => invoke<void>("draft_abandon"),
  draftFinish: (name: string) => invoke<number>("draft_finish", { name }),
  draftsHistory: () => invoke<DraftSummary[]>("drafts_history"),
  draftReview: (draftId: number) => invoke<DraftReview>("draft_review", { draftId }),
  draftDelete: (draftId: number, withDecks: boolean) =>
    invoke<void>("draft_delete", { draftId, withDecks }),

  packageExport: (path: string, cubes: string[], rarities: boolean, rules: boolean) =>
    invoke<string>("package_export", { path, cubes, rarities, rules }),
  packagePreview: (path: string) => invoke<PackagePreview>("package_preview", { path }),
  packageImport: (path: string, choices: ImportChoices) =>
    invoke<void>("package_import", { path, choices }),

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
