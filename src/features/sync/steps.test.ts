import { describe, expect, it } from "vitest";
import type { ImageProgress } from "../../shared/bindings/ImageProgress";
import type { Stage } from "../../shared/bindings/Stage";
import type { SyncStatus } from "../../shared/bindings/SyncStatus";
import { deriveSteps } from "./steps";

const images: ImageProgress = {
  total: 0,
  ready: 0,
  unavailable: 0,
  resumedFrom: 0,
  bytesReady: 0,
  bytesPerSecond: 0,
  etaSeconds: null,
  checking: false,
  offline: false,
  recent: [],
};

const status = (stage: Stage, catalogCards: number | null = null): SyncStatus => ({
  catalogCards,
  dbVersion: null,
  stage,
  images,
  boot: "preparation",
  startupError: null,
});

describe("deriveSteps", () => {
  it("marks earlier files done while a later one downloads", () => {
    const steps = deriveSteps(
      status({
        kind: "downloading",
        progress: { file: "cardsIt", received: 10, total: 20, reused: false },
      }),
    );
    expect(steps.mdpro3).toEqual({ kind: "done" });
    expect(steps.cards).toEqual({ kind: "done" });
    expect(steps.italian).toEqual({ kind: "downloading", received: 10, total: 20 });
    expect(steps.sets).toEqual({ kind: "waiting" });
  });

  it("shows files kept from an interrupted run as reused", () => {
    const steps = deriveSteps(
      status({
        kind: "downloading",
        progress: { file: "cardsEn", received: 0, total: null, reused: true },
      }),
    );
    expect(steps.cards).toEqual({ kind: "reused" });
  });

  it("completes every step once the catalog is ready", () => {
    const steps = deriveSteps(status({ kind: "upToDate" }, 14724));
    expect(Object.values(steps).every((step) => step.kind === "done")).toBe(true);
  });

  it("builds the catalog after all downloads", () => {
    const steps = deriveSteps(status({ kind: "building" }));
    expect(steps.sets).toEqual({ kind: "done" });
    expect(steps.catalog).toEqual({ kind: "building" });
  });
});
