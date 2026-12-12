import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import type { Section } from "../../shared/bindings/Section";
import type { Slot } from "./deckRules";
import { type DropTarget, useDeckStore } from "./deckStore";

const THRESHOLD = 6;

type Drag = { cardId: number; x: number; y: number };
type Point = { clientX: number; clientY: number };

export const useDragStore = create<{ drag: Drag | null; over: Section | null }>(() => ({
  drag: null,
  over: null,
}));

/** `none`: inside the deck column but off a zone, where a drop changes nothing. */
function targetAt({ clientX, clientY }: Point): {
  target: DropTarget | "none" | null;
  section: Section | null;
} {
  const element = document.elementFromPoint(clientX, clientY);
  const section = element?.closest<HTMLElement>("[data-drop-section]")?.dataset.dropSection;
  if (section === "main" || section === "extra") return { target: "deck", section };
  if (section === "side") return { target: "side", section };
  return { target: element?.closest("[data-deck-area]") ? "none" : null, section: null };
}

function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

/**
 * Dragging driven by pointer events: HTML5 drag and drop never reaches the page on Windows
 * while Tauri listens for dropped files.
 */
export function startCardDrag(
  event: ReactPointerEvent,
  cardId: number,
  from: Slot | null,
  onDropped?: () => void,
) {
  if (event.button !== 0) return;
  const start = { x: event.clientX, y: event.clientY };
  let dragging = false;

  const move = (e: PointerEvent) => {
    if (!dragging) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < THRESHOLD) return;
      dragging = true;
      document.body.dataset.dragging = "true";
      useDeckStore
        .getState()
        .ensureCards([cardId])
        .catch(() => {});
    }
    const { section } = targetAt(e);
    const card = useDeckStore.getState().cards[cardId];
    const deckSection = card?.extraDeck ? "extra" : "main";
    useDragStore.setState({
      drag: { cardId, x: e.clientX, y: e.clientY },
      over: section && section !== "side" && card ? deckSection : section,
    });
  };

  const finish = (point: Point | null) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", onEscape);
    if (!dragging) return;
    delete document.body.dataset.dragging;
    useDragStore.setState({ drag: null, over: null });
    swallowNextClick();
    if (!point) return;
    const { target } = targetAt(point);
    if (target === "none") return;
    onDropped?.();
    void useDeckStore.getState().drop(cardId, from, target);
  };
  const up = (e: PointerEvent) => finish(e);
  const cancel = () => finish(null);
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") finish(null);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", onEscape);
}
