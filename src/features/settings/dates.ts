import type { TFunction } from "i18next";

const locale = (language: string) => (language === "en" ? "en-GB" : "it-IT");

/** "Oggi 18:41", "Ieri 21:12" or "09/12 20:30", from seconds since the epoch. */
export function shortDate(seconds: number, language: string, t: TFunction): string {
  const date = new Date(seconds * 1000);
  const time = new Intl.DateTimeFormat(locale(language), {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return t("data.today", { time });
  if (date.toDateString() === yesterday.toDateString()) return t("data.yesterday", { time });
  const day = new Intl.DateTimeFormat(locale(language), {
    day: "2-digit",
    month: "2-digit",
  }).format(date);
  return `${day} ${time}`;
}
