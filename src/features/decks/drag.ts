import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import type { Section } from "../../shared/bindings/Section";
import type { Slot } from "./deckRules";
import { type DropTarget, useDeckStore } from "./deckStore";

const THRESHOLD = 6;
export const GHOST_WIDTH = 92;

type Point = { clientX: number; clientY: number };

/** What is being dragged; the pointer position never goes through React. */
export const useDragStore = create<{
  drag: { cardId: number; from: Slot | null } | null;
  over: Section | null;
}>(() => ({ drag: null, over: null }));

let ghost: HTMLElement | null = null;
let pointer: Point = { clientX: 0, clientY: 0 };

function place() {
  if (ghost)
    ghost.style.transform = `translate(${pointer.clientX - GHOST_WIDTH / 2}px, ${
      pointer.clientY - GHOST_WIDTH * 0.7
    }px) rotate(-4deg)`;
}

/** The drag layer hands over its image, which is then moved directly, once per frame. */
export function attachGhost(element: HTMLElement | null) {
  ghost = element;
  place();
}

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
 * while Tauri listens for dropped files. However often the mouse reports, the page does the work
 * of one move per frame: the image follows the pointer on its own layer and the zone under it is
 * looked up once.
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
  let frame = 0;

  const update = () => {
    frame = 0;
    place();
    const { section } = targetAt(pointer);
    const card = useDeckStore.getState().cards[cardId];
    const over =
      section && section !== "side" && card ? (card.extraDeck ? "extra" : "main") : section;
    if (useDragStore.getState().over !== over) useDragStore.setState({ over });
  };

  const move = (e: PointerEvent) => {
    pointer = { clientX: e.clientX, clientY: e.clientY };
    if (!dragging) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < THRESHOLD) return;
      dragging = true;
      document.body.dataset.dragging = "true";
      useDragStore.setState({ drag: { cardId, from }, over: null });
      useDeckStore
        .getState()
        .ensureCards([cardId])
        .catch(() => {});
    }
    if (!frame) frame = requestAnimationFrame(update);
  };

  const finish = (point: Point | null) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", onEscape);
    cancelAnimationFrame(frame);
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
