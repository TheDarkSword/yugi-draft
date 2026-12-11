import type { CardEntry } from "../../shared/bindings/CardEntry";

export function cardName(card: Pick<CardEntry, "nameIt" | "nameEn">, language: string): string {
  return language === "en" ? card.nameEn : (card.nameIt ?? card.nameEn);
}
