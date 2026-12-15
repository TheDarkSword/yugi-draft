import type { TFunction } from "i18next";
import { commands } from "../../shared/api/commands";
import type { BanlistInfo } from "../../shared/bindings/BanlistInfo";
import { formatMonth } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";

export const EDISON = "2010-03-01";

let lists: Promise<BanlistInfo[]> | undefined;

/** The bundled lists, newest first; they never change while the program runs. */
export function loadBanlists(): Promise<BanlistInfo[]> {
  lists ??= commands.banlistLists().then((found) => [...found].reverse());
  return lists;
}

export function useBanlists(): BanlistInfo[] | undefined {
  return useAsync(loadBanlists, []).data;
}

/** The list by the month it took effect: «Marzo 2010». */
export function banlistName(list: BanlistInfo, language: string): string {
  const month = formatMonth(list.date, language);
  return month.charAt(0).toUpperCase() + month.slice(1);
}

/** The list with its format, when players named one: «Marzo 2010 · Edison». */
export function banlistTitle(list: BanlistInfo | null, language: string, t: TFunction): string {
  if (!list) return t("banlists.none");
  const name = banlistName(list, language);
  return list.format ? `${name} · ${list.format}` : name;
}

/** What a deck is legal for: the format's name, or else the list's. */
export function formatName(list: BanlistInfo | null, language: string, t: TFunction): string {
  if (!list) return t("banlists.none");
  return list.format ?? banlistName(list, language);
}
