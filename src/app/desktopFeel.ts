const editable = "input, textarea, [contenteditable='true']";

/** Reload, print and find-next belong to a browser, not to the program. */
const browserKeys = (event: KeyboardEvent) => {
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  return (
    key === "f5" || key === "f3" || key === "f7" || (mod && ["r", "p", "g", "u"].includes(key))
  );
};

/** No browser context menu (only text fields keep it, for copy and paste) and no browser shortcuts. */
export function disableBrowserBehaviour() {
  document.addEventListener("contextmenu", (event) => {
    if (!(event.target instanceof Element && event.target.closest(editable)))
      event.preventDefault();
  });
  document.addEventListener("keydown", (event) => {
    if (browserKeys(event)) event.preventDefault();
  });
}
