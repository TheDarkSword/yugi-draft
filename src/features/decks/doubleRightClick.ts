import type { MouseEvent } from "react";

const WINDOW_MS = 450;

let last: { key: string; at: number } | null = null;

/** Browsers send no double-click for the right button: two right clicks on the same card count as one. */
export function onRightClick(event: MouseEvent, key: string, action: () => void) {
  event.preventDefault();
  const at = event.timeStamp;
  if (last && last.key === key && at - last.at < WINDOW_MS) {
    last = null;
    action();
  } else {
    last = { key, at };
  }
}
