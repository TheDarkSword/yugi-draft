import { invoke } from "@tauri-apps/api/core";
import type { AppInfo } from "../bindings/AppInfo";

export const commands = {
  appInfo: () => invoke<AppInfo>("app_info"),
} as const;
