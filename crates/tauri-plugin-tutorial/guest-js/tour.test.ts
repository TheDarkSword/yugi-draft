import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "./storage";
import { type Chapter, Tour, type TourView } from "./tour";

const chapter = (id: string, steps: Chapter["steps"], enter?: Chapter["enter"]): Chapter => ({
  id,
  title: id,
  steps,
  ...(enter ? { enter } : {}),
});
const say = (id: string) => ({ id, text: id });

function running(view: TourView) {
  if (view.status !== "running") throw new Error("not running");
  return view;
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0);
}

describe("Tour", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("walks every step of every chapter, then records the progress", async () => {
    const storage = memoryStorage();
    const onEnd = vi.fn();
    const tour = new Tour({ storage, onEnd });
    tour.start([chapter("a", [say("a1"), say("a2")]), chapter("b", [say("b1")])]);
    await settle();
    expect(running(tour.getView()).step.id).toBe("a1");
    tour.next();
    await settle();
    expect(running(tour.getView()).step.id).toBe("a2");
    tour.next();
    await settle();
    const view = running(tour.getView());
    expect(view.step.id).toBe("b1");
    expect(view.last).toBe(true);
    expect(tour.state.completed).toEqual(["a"]);
    tour.next();
    await settle();
    expect(tour.getView().status).toBe("idle");
    expect(onEnd).toHaveBeenCalledWith({ finished: true, tracked: true });
    expect(await storage.load()).toEqual({
      offer: "pending",
      completed: ["a", "b"],
      position: null,
      seen: null,
    });
  });

  it("starts from a chapter and can stop after it", async () => {
    const tour = new Tour({ storage: memoryStorage() });
    tour.start([chapter("a", [say("a1")]), chapter("b", [say("b1")]), chapter("c", [say("c1")])], {
      from: "b",
      only: true,
    });
    await settle();
    const view = running(tour.getView());
    expect(view.step.id).toBe("b1");
    expect(view.last).toBe(true);
    expect(view.chapterCount).toBe(1);
    tour.next();
    await settle();
    expect(tour.getView().status).toBe("idle");
    expect(tour.state.completed).toEqual(["b"]);
  });

  it("keeps the position when the user leaves halfway", async () => {
    const onEnd = vi.fn();
    const tour = new Tour({ storage: memoryStorage(), onEnd });
    tour.start([chapter("a", [say("a1"), say("a2")])]);
    await settle();
    tour.next();
    await settle();
    tour.exit();
    expect(tour.state.position).toEqual({ chapter: "a", step: 1 });
    expect(tour.state.completed).toEqual([]);
    expect(onEnd).toHaveBeenCalledWith({ finished: false, tracked: true });
  });

  it("waits for the action of a practical step, then moves on by itself", async () => {
    let done: (() => void) | undefined;
    const cleanup = vi.fn();
    const tour = new Tour({ storage: memoryStorage(), advanceDelay: 100 });
    tour.start([
      chapter("a", [
        {
          id: "click",
          text: "click",
          wait: (finish) => {
            done = finish;
            return cleanup;
          },
        },
        say("after"),
      ]),
    ]);
    await settle();
    expect(running(tour.getView()).waiting).toBe(true);
    done?.();
    done?.();
    await vi.advanceTimersByTimeAsync(99);
    expect(running(tour.getView()).step.id).toBe("click");
    await vi.advanceTimersByTimeAsync(1);
    expect(running(tour.getView()).step.id).toBe("after");
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("lets a practical step be skipped without moving twice", async () => {
    let done: (() => void) | undefined;
    const tour = new Tour({ storage: memoryStorage(), advanceDelay: 100 });
    tour.start([
      chapter("a", [
        {
          id: "click",
          text: "click",
          wait: (finish) => {
            done = finish;
            return undefined;
          },
        },
        say("second"),
        say("third"),
      ]),
    ]);
    await settle();
    done?.();
    tour.next();
    await vi.advanceTimersByTimeAsync(200);
    expect(running(tour.getView()).step.id).toBe("second");
  });

  it("does a skipped practical step for the user, then moves on once", async () => {
    let done: (() => void) | undefined;
    const skip = vi.fn(async () => done?.());
    const tour = new Tour({ storage: memoryStorage(), advanceDelay: 100 });
    tour.start([
      chapter("a", [
        {
          id: "create",
          text: "create",
          wait: (finish) => {
            done = finish;
            return undefined;
          },
          skip,
        },
        say("second"),
        say("third"),
      ]),
    ]);
    await settle();
    await tour.skip();
    await vi.advanceTimersByTimeAsync(200);
    expect(skip).toHaveBeenCalledOnce();
    expect(running(tour.getView()).step.id).toBe("second");
  });

  it("prepares chapters and steps before showing them", async () => {
    const order: string[] = [];
    const tour = new Tour({ storage: memoryStorage() });
    tour.start([
      chapter(
        "a",
        [{ id: "a1", text: "a1", enter: async () => void order.push("step") }],
        async () => void order.push("chapter"),
      ),
    ]);
    expect(running(tour.getView()).ready).toBe(false);
    await settle();
    expect(order).toEqual(["chapter", "step"]);
    expect(running(tour.getView()).ready).toBe(true);
  });

  it("ignores a slow preparation the user already moved past", async () => {
    let release: (() => void) | undefined;
    const tour = new Tour({ storage: memoryStorage() });
    tour.start([
      chapter("a", [
        { id: "slow", text: "slow", enter: () => new Promise<void>((r) => (release = r)) },
      ]),
    ]);
    tour.exit();
    release?.();
    await settle();
    expect(tour.getView().status).toBe("idle");
  });

  it("ends the tour when a preparation fails", async () => {
    const onError = vi.fn();
    const onEnd = vi.fn();
    const tour = new Tour({ storage: memoryStorage(), onError, onEnd });
    tour.start([
      chapter("a", [say("a1")], async () => {
        throw new Error("no profile");
      }),
    ]);
    await settle();
    expect(tour.getView().status).toBe("idle");
    expect(onError).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledWith({ finished: false, tracked: true });
  });

  it("does not record one-off dialogues as progress", async () => {
    const storage = memoryStorage();
    const tour = new Tour({ storage });
    tour.start([chapter("offer", [say("hello")])], { track: false });
    await settle();
    tour.next();
    await settle();
    expect(storage.saved).toEqual([]);
  });

  it("loads the saved state once and remembers the answer to the offer", async () => {
    const storage = memoryStorage({ completed: ["a"] });
    const load = vi.spyOn(storage, "load");
    const tour = new Tour({ storage });
    await Promise.all([tour.load(), tour.load()]);
    expect(load).toHaveBeenCalledOnce();
    await tour.setOffer("declined");
    expect(await storage.load()).toEqual({
      offer: "declined",
      completed: ["a"],
      position: null,
      seen: null,
    });
  });

  it("runs bubble actions with the current step", async () => {
    const run = vi.fn();
    const tour = new Tour({ storage: memoryStorage() });
    tour.start([chapter("a", [{ id: "ask", text: "ask", actions: [{ label: "Yes", run }] }])]);
    await settle();
    await tour.act({ label: "Yes", run });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ tour }));
  });
});
