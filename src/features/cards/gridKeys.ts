import type { KeyboardEvent } from "react";

const steps = (columns: number): Record<string, number> => ({
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -columns,
  ArrowDown: columns,
});

/**
 * Arrow keys between the cards of a grid: returns the index to move to, or `null` when the key is
 * not an arrow or focus is not on a card (cards carry `data-index`).
 */
export function arrowTarget(event: KeyboardEvent, columns: number, count: number): number | null {
  const step = steps(columns)[event.key];
  if (step === undefined || count === 0) return null;
  const card = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
  if (!card) return null;
  event.preventDefault();
  const current = Number(card.dataset.index);
  return Math.min(count - 1, Math.max(0, current + step));
}

export function focusCard(container: HTMLElement | null, index: number) {
  requestAnimationFrame(() =>
    container?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus(),
  );
}
