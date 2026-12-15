import { clearMocks } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useAppStore } from "../../app/appStore";
import { mockBackend, overview, profile } from "../../test/backend";
import { TutorialSection } from "./TutorialSection";
import { tour } from "./tour";

afterEach(() => {
  act(() => tour.exit());
  cleanup();
  clearMocks();
});

it("lists the chapters, marks the finished ones and starts one on its own", async () => {
  const calls = mockBackend({
    "plugin:tutorial|load": () => ({
      offer: "accepted",
      completed: ["welcome", "profiles"],
      position: { chapter: "deck", step: 3 },
    }),
    profiles_list: () => [profile],
    collection_overview: () => overview,
    tutorial_sandbox: () => ({ profileId: 2, deckId: null, showcase: "/data/tutorial/draft.ydk" }),
    decks_list: () => [],
  });
  render(<TutorialSection />);

  expect(await screen.findByRole("button", { name: "Riprendi da «Deck builder»" })).toBeTruthy();
  expect(screen.getAllByText("Completato")).toHaveLength(2);
  expect(screen.getAllByRole("listitem")).toHaveLength(8);

  fireEvent.click(screen.getByRole("button", { name: "Avvia il capitolo «Impostazioni»" }));
  await waitFor(() => expect(tour.getView().status).toBe("running"));
  expect(useAppStore.getState().route).toBe("settings");
  expect(screen.getByRole("button", { name: "Avvia il tutorial" })).toHaveProperty(
    "disabled",
    true,
  );
  await waitFor(() => expect(calls.some((call) => call.cmd === "plugin:tutorial|save")).toBe(true));
});
