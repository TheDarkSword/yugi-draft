import type { SourceFile } from "../../shared/bindings/SourceFile";
import type { SourceProgress } from "../../shared/bindings/SourceProgress";
import type { SyncStatus } from "../../shared/bindings/SyncStatus";

export type StepId = "mdpro3" | "cards" | "italian" | "sets" | "catalog";
export type StepState =
  | { kind: "waiting" }
  | { kind: "checking" }
  | { kind: "downloading"; received: number; total: number | null }
  | { kind: "reused" }
  | { kind: "building" }
  | { kind: "done" };

const downloadOrder: SourceFile[] = ["cdb", "cardsEn", "cardsIt", "sets"];
const stepOfFile: Record<SourceFile, StepId> = {
  cdb: "mdpro3",
  cardsEn: "cards",
  cardsIt: "italian",
  sets: "sets",
};
export const stepIds: StepId[] = ["mdpro3", "cards", "italian", "sets", "catalog"];

export function deriveSteps(status: SyncStatus): Record<StepId, StepState> {
  const steps: Record<StepId, StepState> = {
    mdpro3: { kind: "waiting" },
    cards: { kind: "waiting" },
    italian: { kind: "waiting" },
    sets: { kind: "waiting" },
    catalog: { kind: "waiting" },
  };
  const { stage } = status;
  if (status.catalogCards !== null && stage.kind !== "downloading" && stage.kind !== "building") {
    for (const id of stepIds) steps[id] = { kind: "done" };
    return steps;
  }
  switch (stage.kind) {
    case "checking":
      steps.mdpro3 = { kind: "checking" };
      break;
    case "downloading":
      markDownloads(steps, stage.progress);
      break;
    case "building":
      for (const file of downloadOrder) steps[stepOfFile[file]] = { kind: "done" };
      steps.catalog = { kind: "building" };
      break;
    default:
      break;
  }
  return steps;
}

function markDownloads(steps: Record<StepId, StepState>, progress: SourceProgress) {
  const current = downloadOrder.indexOf(progress.file);
  downloadOrder.forEach((file, index) => {
    if (index < current) steps[stepOfFile[file]] = { kind: "done" };
  });
  steps[stepOfFile[progress.file]] = progress.reused
    ? { kind: "reused" }
    : { kind: "downloading", received: progress.received, total: progress.total };
}
