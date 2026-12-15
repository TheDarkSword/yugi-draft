import { mockConvertFileSrc, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { BanlistInfo } from "../shared/bindings/BanlistInfo";
import type { CardEntry } from "../shared/bindings/CardEntry";
import type { CollectionOverview } from "../shared/bindings/CollectionOverview";
import type { Profile } from "../shared/bindings/Profile";

type Handler = (args: Record<string, unknown>) => unknown;

export type Call = { cmd: string; args: Record<string, unknown> };

/** Fakes the Rust side: unknown commands answer `undefined`, every call is recorded. */
export function mockBackend(handlers: Record<string, Handler>): Call[] {
  const calls: Call[] = [];
  mockWindows("main");
  mockConvertFileSrc("linux");
  mockIPC((cmd, args) => {
    const payload = (args ?? {}) as Record<string, unknown>;
    calls.push({ cmd, args: payload });
    if (cmd === "plugin:event|listen") return 1;
    return handlers[cmd]?.(payload);
  });
  return calls;
}

export const goat: BanlistInfo = {
  date: "2005-04-01",
  format: "Goat",
  cardsUntil: "2005-08-20",
  forbidden: 17,
  limited: 41,
  semiLimited: 15,
};

export const edison: BanlistInfo = {
  date: "2010-03-01",
  format: "Edison",
  cardsUntil: "2010-04-24",
  forbidden: 43,
  limited: 70,
  semiLimited: 19,
};

export const latest: BanlistInfo = {
  date: "2026-10-19",
  format: null,
  cardsUntil: null,
  forbidden: 156,
  limited: 93,
  semiLimited: 7,
};

/** The bundled lists as the backend sends them, oldest first. */
export const banlists = [goat, edison, latest];

export const profile: Profile = {
  id: 1,
  name: "Progression Edison",
  kind: "progression",
  banlist: edison,
  banlistMode: "forced",
  traditional: false,
  createdAt: 1_765_000_000,
  lastUsedAt: 1_765_000_000,
  archived: false,
  active: true,
  episodes: 1,
  cards: 216,
  decks: 0,
  drafts: 0,
};

export const overview: CollectionOverview = {
  profile,
  total: 216,
  distinct: 97,
  imports: 1,
  rarity: { ur: 4, sr: 0, r: 14, n: 198 },
  latestImport: 7,
};

export const card = (id: number, extra: Partial<CardEntry> = {}): CardEntry => ({
  id,
  nameIt: `Carta ${id}`,
  nameEn: `Card ${id}`,
  rarity: "N",
  frameType: "normal",
  qty: 1,
  isNew: false,
  ...extra,
});
