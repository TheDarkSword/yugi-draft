import { clearMocks } from "@tauri-apps/api/mocks";
import type { Chapter, TutorialState } from "tauri-plugin-tutorial";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Call, mockBackend } from "../../test/backend";

let exit: (() => void) | undefined;

afterEach(() => {
  exit?.();
  clearMocks();
});

type Launch = Partial<TutorialState> & { version?: string; chapters?: Chapter[] };

async function launch({ version = "1.0.2", chapters, ...stored }: Launch) {
  vi.resetModules();
  if (chapters) vi.doMock("./chapters", () => ({ buildChapters: () => chapters }));
  else vi.doUnmock("./chapters");
  const state: TutorialState = {
    offer: "accepted",
    completed: [],
    position: null,
    seen: null,
    ...stored,
  };
  const calls = mockBackend({
    "plugin:tutorial|load": () => state,
    "plugin:tutorial|save": ({ state }) => state,
    "plugin:app|version": () => version,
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

const states = (calls: Call[]) =>
  calls
    .filter((call) => call.cmd === "plugin:tutorial|save")
    .map((call) => call.args.state as TutorialState);
const saved = (calls: Call[]) => states(calls).map((state) => state.offer);

const say = (id: string, since?: string) => ({ id, text: id, ...(since ? { since } : {}) });
const withNews: Chapter[] = [
  {
    id: "collection",
    title: "Collezione e storico",
    steps: [say("stats"), say("folders", "1.1.0")],
  },
  { id: "deck", title: "Deck builder", steps: [say("search"), say("tags", "1.2.0")] },
];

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
    expect(saved(calls)).toEqual(["pending", "declined"]);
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

  it("remembers on the first launch the version installed, so its steps are no news", async () => {
    const { step, calls } = await launch({ offer: "pending", version: "1.0.2" });
    expect(step?.id).toBe("offer");
    expect(states(calls)[0]?.seen).toBe("1.0.2");
  });

  it("offers the news of every skipped release after an update and shows only those steps", async () => {
    const { tour, step, press, calls } = await launch({
      seen: "1.0.2",
      version: "1.2.0",
      chapters: withNews,
      position: { chapter: "deck", step: 3 },
    });
    expect(step?.id).toBe("news");
    expect(step?.text).toContain("1.2.0");
    expect(step?.actions?.map((action) => action.label)).toEqual(["Sì, mostramele", "No, grazie"]);

    await press("Sì, mostramele");
    expect(states(calls).at(-1)?.seen).toBe("1.2.0");
    await vi.waitFor(() => {
      const view = tour.getView();
      expect(view.status === "running" && [view.chapter.id, view.step.id]).toEqual([
        "collection",
        "folders",
      ]);
    });
    const view = tour.getView();
    expect(view.status === "running" && view.chapterCount).toBe(2);
  });

  it("does not ask again about news the user turned down", async () => {
    const { tour, press, calls } = await launch({
      seen: "1.0.2",
      version: "1.1.0",
      chapters: withNews,
    });
    await press("No, grazie");
    expect(states(calls).at(-1)).toMatchObject({ seen: "1.1.0", offer: "accepted" });
    const view = tour.getView();
    expect(view.status === "running" && view.step.id).toBe("declined");

    const again = await launch({ seen: "1.1.0", version: "1.1.0", chapters: withNews });
    expect(again.step).toBeUndefined();
  });

  it("treats data from before the news existed as seen up to the first release", async () => {
    const { step } = await launch({ seen: null, version: "1.1.0", chapters: withNews });
    expect(step?.id).toBe("news");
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
