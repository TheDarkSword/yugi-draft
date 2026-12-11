import { convertFileSrc } from "@tauri-apps/api/core";

export type CardImageKind = "thumb" | "full";

export function cardImageUrl(cardId: number, kind: CardImageKind = "thumb"): string {
  return convertFileSrc(`${kind}/${cardId}`, "card");
}
