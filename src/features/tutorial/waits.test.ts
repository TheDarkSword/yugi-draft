import { afterEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import { elementReady, whenClick, whenElement, whenStore } from "./waits";

describe("tutorial waits", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("is ready at once when the element is already there", async () => {
    document.body.innerHTML = '<div data-tutorial="preview"></div>';
    await expect(elementReady('[data-tutorial="preview"]')).resolves.toBeUndefined();
  });

  it("waits for the element to appear, or gives up after a while", async () => {
    const ready = elementReady("#late");
    document.body.insertAdjacentHTML("beforeend", '<p id="late"></p>');
    await expect(ready).resolves.toBeUndefined();
    vi.useFakeTimers();
    const never = elementReady("#never", 100);
    vi.advanceTimersByTime(100);
    await expect(never).resolves.toBeUndefined();
  });

  it("notices an attribute change", async () => {
    document.body.innerHTML = '<div data-card="1" data-changed="false"></div>';
    const done = vi.fn();
    const stop = whenElement('[data-card="1"][data-changed="true"]')(done);
    document.querySelector("[data-card]")?.setAttribute("data-changed", "true");
    await Promise.resolve();
    expect(done).toHaveBeenCalled();
    stop?.();
  });

  it("follows a store and clicks", () => {
    const store = create(() => ({ route: "cards" }));
    const moved = vi.fn();
    const stop = whenStore(store, (s) => s.route === "analysis")(moved);
    store.setState({ route: "analysis" });
    expect(moved).toHaveBeenCalledOnce();
    stop?.();

    document.body.innerHTML = '<button data-tutorial="shuffle"><span>Go</span></button>';
    const clicked = vi.fn();
    const off = whenClick('[data-tutorial="shuffle"]')(clicked);
    document.querySelector("span")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicked).toHaveBeenCalledOnce();
    off();
  });
});
