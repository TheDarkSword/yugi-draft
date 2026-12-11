import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppInfo } from "../bindings/AppInfo";
import type { SyncStatus } from "../bindings/SyncStatus";
import type { VerifyReport } from "../bindings/VerifyReport";

export const commands = {
  appInfo: () => invoke<AppInfo>("app_info"),
  syncStatus: () => invoke<SyncStatus>("sync_status"),
  verifyImages: () => invoke<VerifyReport>("verify_images"),
} as const;

export const events = {
  onSyncStatus: (handler: (status: SyncStatus) => void): Promise<UnlistenFn> =>
    listen<SyncStatus>("sync-status", (event) => handler(event.payload)),
} as const;
