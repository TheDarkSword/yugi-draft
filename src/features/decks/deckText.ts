import type { TFunction } from "i18next";
import type { DeckCheck } from "../../shared/bindings/DeckCheck";
import type { Issue } from "../../shared/bindings/Issue";
import { cardName } from "../cards/cardName";
import type { Blocked, Cards } from "./deckRules";

export function blockedText(blocked: Blocked, t: TFunction): string {
  switch (blocked.kind) {
    case "limited":
      return t(`deck.blocked.limited.${blocked.limit}`);
    case "treatedAs":
      return t("deck.blocked.treatedAs", { max: blocked.max });
    case "allUsed":
      return t("deck.blocked.allUsed", { count: blocked.owned });
    case "full":
      return t(`deck.blocked.full.${blocked.section}`);
    default:
      return t(`deck.blocked.${blocked.kind}`);
  }
}

function nameOf(id: number, cards: Cards, language: string, group = false): string {
  const card =
    cards[id] ?? (group ? Object.values(cards).find((c) => c.duelCode === id) : undefined);
  return card ? cardName(card, language) : `#${id}`;
}

export function issueText(issue: Issue, cards: Cards, t: TFunction, language: string): string {
  switch (issue.kind) {
    case "mainSize":
    case "extraSize":
    case "sideSize":
      return t(`deck.issues.${issue.kind}`, { count: issue.count });
    case "notOwned":
      return t("deck.issues.notOwned", {
        name: nameOf(issue.cardId, cards, language),
        used: issue.used,
        owned: issue.owned,
      });
    case "overLimit":
      return t("deck.issues.overLimit", {
        name: nameOf(issue.cardId, cards, language, true),
        used: issue.used,
        max: issue.max,
      });
    case "wrongSection":
      return t("deck.issues.wrongSection", {
        name: nameOf(issue.cardId, cards, language),
        section: t(`deck.sectionNames.${issue.section}`),
      });
    case "notExportable":
      return t("deck.issues.notExportable", { name: nameOf(issue.cardId, cards, language) });
    case "unknown":
      return t("deck.issues.unknown", { id: issue.cardId });
  }
}

/** The short label of the validity pill, most useful problem first. */
export function validityText(check: DeckCheck, format: string | null, t: TFunction): string {
  if (check.valid) return format ? t("deck.valid", { format }) : t("deck.validPlain");
  const has = (kind: Issue["kind"]) => check.issues.some((issue) => issue.kind === kind);
  if (has("notOwned")) return t("deck.invalid.notOwned");
  if (has("overLimit")) return t("deck.invalid.overLimit");
  const main = check.issues.find((issue) => issue.kind === "mainSize");
  if (main?.kind === "mainSize")
    return t(main.count < 40 ? "deck.invalid.mainShort" : "deck.invalid.mainLong");
  return t("deck.invalid.generic");
}
