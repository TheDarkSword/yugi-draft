import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "../storage";
import { Tour } from "../tour";
import { type GuideVoice, TutorialOverlay } from "./TutorialOverlay";

const labels = { next: "Next", finish: "Finish", skip: "Skip", exit: "Exit" };

function setup() {
  const tour = new Tour({ storage: memoryStorage(), advanceDelay: 0 });
  const guide = vi.fn(({ speaking }: GuideVoice) => (
    <div data-testid="guide" data-speaking={speaking} />
  ));
  render(<TutorialOverlay tour={tour} name="Vael" labels={labels} guide={guide} />);
  return { tour, guide };
}

describe("TutorialOverlay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.insertAdjacentHTML("beforeend", '<button id="target">Import</button>');
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.getElementById("target")?.remove();
  });

  it("types the text, completes it on Next, then moves on", async () => {
    const { tour } = setup();
    act(() =>
      tour.start([
        {
          id: "a",
          title: "A",
          steps: [
            { id: "one", text: "Hello there." },
            { id: "two", text: "Second." },
          ],
        },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(31));
    expect(screen.getByLabelText("Vael").textContent).toContain("Hello there.");
    const next = screen.getByRole("button", { name: "Next" });
    expect(screen.getByTestId("guide").dataset.speaking).toBe("true");
    fireEvent.click(next);
    expect(screen.getByTestId("guide").dataset.speaking).toBe("false");
    fireEvent.click(next);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("button", { name: "Finish" })).toBeTruthy();
  });

  it("offers skip on practical steps and the step's own buttons on questions", async () => {
    const { tour } = setup();
    const yes = vi.fn();
    act(() =>
      tour.start([
        {
          id: "a",
          title: "A",
          steps: [
            { id: "do", text: "Click it", target: "#target", wait: () => undefined },
            {
              id: "ask",
              text: "Ready?",
              closable: false,
              actions: [{ label: "Yes", primary: true, run: yes }],
            },
          ],
        },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(yes).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Exit" })).toBeNull();
  });

  it("joins neighbouring highlights into one figure and lets clicks through only on practical steps", async () => {
    document.body.insertAdjacentHTML("beforeend", '<div id="zone"></div>');
    const box = (id: string, x: number, y: number, width: number, height: number) => {
      const element = document.getElementById(id);
      if (element)
        element.getBoundingClientRect = () =>
          ({
            x,
            y,
            left: x,
            top: y,
            width,
            height,
            right: x + width,
            bottom: y + height,
          }) as DOMRect;
    };
    box("target", 600, 0, 200, 500);
    box("zone", 100, 300, 490, 100);
    const { tour } = setup();
    act(() =>
      tour.start([
        {
          id: "a",
          title: "A",
          steps: [
            { id: "look", text: "Look", target: "#target, #zone" },
            { id: "do", text: "Do", target: "#target, #zone", wait: () => undefined },
          ],
        },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(100));
    const svgs = () => document.querySelectorAll("svg[aria-hidden='true']");
    expect(svgs()).toHaveLength(3);
    const shade = svgs()[0]?.querySelector("path")?.getAttribute("d") ?? "";
    expect(shade.match(/M/g)).toHaveLength(2);
    const blockers = () =>
      document.querySelectorAll("body > div > div:not([class*='stage']):empty");
    const before = blockers().length;
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(blockers().length).toBe(before - 1);
    document.getElementById("zone")?.remove();
  });

  it("travels to the other corner and starts speaking once there", async () => {
    const animate = vi.fn(() => {
      const finished = new Promise<void>((resolve) => setTimeout(resolve, 650));
      return { finished, cancel: vi.fn() } as unknown as Animation;
    });
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const left = this.closest("[data-side='end']") ? 800 : 20;
      return { x: left, y: 400, left, top: 400, width: 100, height: 100 } as DOMRect;
    });
    const { tour } = setup();
    act(() =>
      tour.start([
        {
          id: "a",
          title: "A",
          steps: [
            { id: "one", text: "Hi." },
            { id: "two", text: "A long sentence that keeps the guide talking.", side: "end" },
          ],
        },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(200));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    const stage = () => document.querySelector("[data-side]");
    const typed = () => {
      const all = screen.getByLabelText("Vael").querySelector("p > span[aria-hidden]");
      const hidden = all?.querySelector("[class*='unshown']")?.textContent ?? "";
      return (all?.textContent ?? "").slice(0, -hidden.length || undefined);
    };

    expect(stage()?.getAttribute("data-side")).toBe("end");
    expect(stage()?.getAttribute("data-moving")).not.toBeNull();
    expect(animate).toHaveBeenCalledTimes(2);
    const [trip, fade] = animate.mock.calls.map((call) => (call as unknown[][])[0] ?? []);
    expect(trip?.[0]).toEqual({ offset: 0, transform: "translate(-780px, 0px)" });
    expect(trip?.at(-1)).toEqual({ offset: 1, transform: "translate(0px, 0px)" });
    expect(fade).toEqual([
      { transform: "translate(-780px, 0px)", opacity: 1 },
      { transform: "translate(-780px, 0px)", opacity: 0 },
    ]);
    expect(stage()?.getAttribute("data-heading")).toBe("right");
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(typed()).toBe("");
    await act(() => vi.advanceTimersByTimeAsync(60));
    expect(stage()?.getAttribute("data-moving")).toBeNull();
    expect(stage()?.getAttribute("data-heading")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(typed().length).toBeGreaterThan(0);
    expect(typed().length).toBeLessThan(46);
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("waits for the new highlights and travels once, straight to the right corner", async () => {
    const animate = vi.fn(
      () =>
        ({ finished: new Promise<void>(() => undefined), cancel: vi.fn() }) as unknown as Animation,
    );
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
    document.body.insertAdjacentHTML("beforeend", '<div id="left"></div><div id="right"></div>');
    const box = (x: number, y: number, width: number, height: number) =>
      ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.id === "left") return box(0, 0, 400, 300);
      if (this.id === "right") return box(624, 0, 400, 300);
      const end = this.closest("[data-side='end']") !== null;
      const top = this.closest("[data-edge='top']") !== null;
      return box(end ? 800 : 20, top ? 20 : 500, 100, 100);
    });
    const { tour } = setup();
    act(() =>
      tour.start([
        {
          id: "a",
          title: "A",
          steps: [
            { id: "one", text: "Top left.", target: "#left" },
            { id: "two", text: "Top right.", target: "#right", edge: "top" },
          ],
        },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(400));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await act(() => vi.advanceTimersByTimeAsync(100));

    const trips = animate.mock.calls.filter((call) => ((call as unknown[][])[0]?.length ?? 0) > 2);
    expect(trips).toHaveLength(1);
    expect((trips[0] as unknown[][])[0]?.[0]).toEqual({
      offset: 0,
      transform: "translate(0px, 480px)",
    });
    const stage = document.querySelector("[data-side]");
    expect([stage?.getAttribute("data-side"), stage?.getAttribute("data-edge")]).toEqual([
      "start",
      "top",
    ]);
    document.getElementById("left")?.remove();
    document.getElementById("right")?.remove();
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("scrolls a target back into view when its container has scrolled it under the top", async () => {
    const box = (top: number, bottom: number) => () =>
      ({
        top,
        bottom,
        left: 0,
        right: 200,
        width: 200,
        height: bottom - top,
        x: 0,
        y: top,
      }) as DOMRect;
    document.body.insertAdjacentHTML(
      "beforeend",
      '<main id="scroller" style="overflow: auto"><button id="hidden">Reset</button></main>',
    );
    const scroller = document.getElementById("scroller") as HTMLElement;
    const hidden = document.getElementById("hidden") as HTMLElement;
    scroller.getBoundingClientRect = box(60, 700);
    hidden.getBoundingClientRect = box(30, 62);
    hidden.scrollIntoView = vi.fn();
    const { tour } = setup();
    act(() =>
      tour.start([
        { id: "a", title: "A", steps: [{ id: "one", text: "Here", target: "#hidden" }] },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(hidden.scrollIntoView).toHaveBeenCalledWith({ block: "center", inline: "nearest" });
    scroller.remove();
  });

  it("leaves the screen when the tour ends", async () => {
    const { tour } = setup();
    act(() => tour.start([{ id: "a", title: "A", steps: [{ id: "one", text: "Bye" }] }]));
    await act(() => vi.advanceTimersByTimeAsync(10));
    act(() => tour.exit());
    expect(screen.getByLabelText("Vael")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(screen.queryByLabelText("Vael")).toBeNull();
  });
});
