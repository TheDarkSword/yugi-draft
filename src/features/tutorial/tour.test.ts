import { clearMocks } from "@tauri-apps/api/mocks";
import type { TutorialState } from "tauri-plugin-tutorial";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Call, mockBackend } from "../../test/backend";

let exit: (() => void) | undefined;

afterEach(() => {
  exit?.();
  clearMocks();
});

async function launch(state: TutorialState) {
  vi.resetModules();
  const calls = mockBackend({
    "plugin:tutorial|load": () => state,
    "plugin:tutorial|save": ({ state }) => state,
  });
  const { offerTutorial, tour } = await import("./tour");
  exit = () => tour.exit();
  await offerTutorial();
  const view = tour.getView();
  const step = view.status === "running" ? view.step : undefined;
  const press = async (label: string) => {
    const action = step?.actions?.find((candidate) => candidate.label === label);
    if (action) await tour.act(action);
  };
  return { tour, step, press, calls };
}

const saved = (calls: Call[]) =>
  calls
    .filter((call) => call.cmd === "plugin:tutorial|save")
    .map((call) => (call.args.state as TutorialState).offer);

describe("the guide at startup", () => {
  it("offers the tutorial on the first launch and remembers a refusal", async () => {
    const { tour, step, press, calls } = await launch({
      offer: "pending",
      completed: [],
      position: null,
    });
    expect(step?.id).toBe("offer");
    expect(step?.actions?.map((action) => action.label)).toEqual(["Sì, mostrami", "No, grazie"]);

    await press("No, grazie");
    expect(saved(calls)).toEqual(["declined"]);
    const view = tour.getView();
    expect(view.status === "running" && view.step.id).toBe("declined");
  });

  it("asks to resume a tutorial left halfway, from the chapter it reached", async () => {
    const { tour, step, press } = await launch({
      offer: "accepted",
      completed: ["welcome", "profiles"],
      position: { chapter: "settings", step: 2 },
    });
    expect(step?.id).toBe("unfinished");
    expect(step?.text).toContain("**Impostazioni**");
    expect(step?.actions?.map((action) => action.label)).toEqual([
      "Riprendi",
      "Ricomincia",
      "Lascia perdere",
    ]);

    await press("Riprendi");
    await vi.waitFor(() => {
      const view = tour.getView();
      expect(view.status === "running" && view.chapter.id).toBe("settings");
    });
  });

  it("only offers to start over when the tutorial stopped in the welcome", async () => {
    const { tour, step, press } = await launch({
      offer: "accepted",
      completed: [],
      position: { chapter: "welcome", step: 1 },
    });
    expect(step?.text).not.toContain("**");
    expect(step?.actions?.map((action) => action.label)).toEqual(["Ricomincia", "Lascia perdere"]);

    await press("Ricomincia");
    await vi.waitFor(() => {
      const view = tour.getView();
      expect(view.status === "running" && view.step.text).toMatch(/^Perfetto, cominciamo!/);
    });
  });

  it("stops asking once the user lets it go", async () => {
    const { press, calls } = await launch({
      offer: "accepted",
      completed: [],
      position: { chapter: "deck", step: 0 },
    });
    await press("Lascia perdere");
    expect(saved(calls)).toEqual(["declined"]);
  });

  it.each([
    ["the tutorial was finished", { offer: "accepted", completed: [], position: null }],
    [
      "the offer was declined",
      { offer: "declined", completed: [], position: { chapter: "deck", step: 0 } },
    ],
  ] as const)("stays silent when %s", async (_, state) => {
    const { step } = await launch({ ...state, completed: [...state.completed] });
    expect(step).toBeUndefined();
  });
});
