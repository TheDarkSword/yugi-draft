import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ResizableColumns } from "./ResizableColumns";

class FixedObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe() {
    this.callback(
      [{ contentRect: { width: 1400, height: 700 } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", FixedObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const columns = () =>
  render(
    <ResizableColumns
      id="test"
      left={{ min: 240, max: 420, initial: 300 }}
      right={{ min: 320, max: 960, initial: 430 }}
      centerMin={480}
      autoRight={(space, left) => space.width - left - 32 - 600}
      labels={{ left: "Sinistra", right: "Destra" }}
    >
      <div />
      <div />
      <div />
    </ResizableColumns>,
  );

const width = (name: string) =>
  screen.getByRole("separator", { name }).getAttribute("aria-valuenow");
const saved = () => JSON.parse(localStorage.getItem("layout:test") ?? "null") as unknown;

it("resizes within the limits, remembers the widths and resets them with a double click", () => {
  columns();
  expect(width("Sinistra")).toBe("300");
  expect(width("Destra")).toBe("468");

  fireEvent.keyDown(screen.getByRole("separator", { name: "Sinistra" }), { key: "ArrowRight" });
  expect(width("Sinistra")).toBe("316");
  expect(width("Destra")).toBe("452");
  expect(saved()).toEqual({ left: 316 });

  fireEvent.keyDown(screen.getByRole("separator", { name: "Destra" }), { key: "End" });
  expect(width("Destra")).toBe("572");
  fireEvent.keyDown(screen.getByRole("separator", { name: "Sinistra" }), { key: "End" });
  expect(width("Sinistra")).toBe("316");
  fireEvent.keyDown(screen.getByRole("separator", { name: "Sinistra" }), {
    key: "ArrowLeft",
    shiftKey: true,
  });
  expect(width("Sinistra")).toBe("252");
  expect(saved()).toEqual({ left: 252, right: 572 });

  fireEvent.doubleClick(screen.getByRole("separator", { name: "Destra" }));
  expect(width("Destra")).toBe("516");
  expect(saved()).toEqual({ left: 252 });
});

it("starts from the widths remembered last time", () => {
  localStorage.setItem("layout:test", JSON.stringify({ left: 400, right: 2000 }));
  columns();
  expect(width("Sinistra")).toBe("400");
  expect(width("Destra")).toBe("488");
});
