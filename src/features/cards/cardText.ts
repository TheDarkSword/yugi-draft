import type { TFunction } from "i18next";
import type { CardDetail as Detail } from "../../shared/bindings/CardDetail";

const abilities = ["Tuner", "Flip", "Gemini", "Spirit", "Toon", "Union"];

export function typeText(card: Detail, t: TFunction): string {
  if (card.frameType === "spell" || card.frameType === "trap") {
    const kind = t(`search.categories.${card.frameType}`);
    return card.race
      ? `${kind} / ${t(`values.spellTrap.${card.race}`, { defaultValue: card.race })}`
      : kind;
  }
  const parts: string[] = [];
  if (card.race) parts.push(t(`values.race.${card.race}`, { defaultValue: card.race }));
  const frame = card.frameType.replace("_pendulum", "");
  parts.push(t(`search.monsterTypes.${frame}`, { defaultValue: frame }));
  if (card.frameType.endsWith("_pendulum")) parts.push(t("search.monsterTypes.pendulum"));
  for (const ability of abilities)
    if (card.typeLine.includes(ability)) parts.push(t(`search.abilities.${ability.toLowerCase()}`));
  return parts.join(" / ");
}

export function levelText(card: Detail): string | null {
  if (card.linkVal !== null) return `LINK-${card.linkVal}`;
  if (card.level === null) return null;
  return `${card.frameType.startsWith("xyz") ? "☆" : "★"} ${card.level}`;
}

export function statsText(card: Detail): string {
  const atk = card.atk === -1 ? "?" : card.atk;
  if (card.linkVal !== null) return `ATK ${atk}`;
  const def = card.def === -1 ? "?" : card.def;
  return `ATK ${atk} · DEF ${def}`;
}
