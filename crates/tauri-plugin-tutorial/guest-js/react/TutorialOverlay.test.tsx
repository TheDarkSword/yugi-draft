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
