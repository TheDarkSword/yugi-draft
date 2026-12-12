import { useEffect } from "react";
import { useSearchStore } from "../search/searchStore";
import { useDeckStore } from "./deckStore";

export const SEARCH_INPUT_ID = "card-search";

function focusSearch() {
  const input = document.getElementById(SEARCH_INPUT_ID);
  if (input instanceof HTMLInputElement) {
    input.focus();
    input.select();
  }
}

/** Ctrl+Z / Ctrl+Y, Ctrl+F or / for the search, A / S / Canc on the selected card. */
export function useDeckShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const key = event.key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;
      if (mod && key === "f") {
        event.preventDefault();
        focusSearch();
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      const deck = useDeckStore.getState();
      const { selected, selectedFrom } = useSearchStore.getState();
      if (mod && !event.shiftKey && key === "z") deck.undo();
      else if (mod && (key === "y" || (event.shiftKey && key === "z"))) deck.redo();
      else if (!mod && !event.altKey && key === "/") focusSearch();
      else if (!mod && !event.altKey && selected !== null && (key === "a" || key === "+"))
        void deck.add(selected);
      else if (!mod && !event.altKey && selected !== null && key === "s")
        void deck.moveSide(selected, selectedFrom);
      else if (!mod && selected !== null && (key === "delete" || key === "-"))
        deck.removeCopy(selected, selectedFrom);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
