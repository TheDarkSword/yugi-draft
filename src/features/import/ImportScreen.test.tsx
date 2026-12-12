import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useAppStore } from "../../app/appStore";
import type { ImportPreview } from "../../shared/bindings/ImportPreview";
import { card, mockBackend, overview } from "../../test/backend";
import { ImportScreen } from "./ImportScreen";

const preview: ImportPreview = {
  fileHash: "abc",
  copies: 216,
  main: 207,
  extra: 9,
  side: 0,
  unknownCodes: [],
  invalidLines: 0,
  alternativeCopies: 1,
  alternativeExample: 2,
  sets: [
    { name: "Legend of Blue Eyes White Dragon", code: "LOB", tcgDate: "2002-03-08", covered: 216 },
    { name: "Magic Ruler", code: "MRL", tcgDate: "2002-09-16", covered: 43 },
  ],
  suggestedEpisode: 2,
  alreadyImported: null,
  cards: [card(1, { rarity: "UR", isNew: true }), card(2, { qty: 3 })],
  newCards: 1,
  collectionAfter: 432,
  rarity: { ur: 1, sr: 0, r: 0, n: 3 },
  missingImages: 0,
};

afterEach(() => {
  cleanup();
  clearMocks();
});

it("previews a chosen file and confirms it with the selected set and episode", async () => {
  useAppStore.setState({ overview, profile: overview.profile, route: "import" });
  const calls = mockBackend({
    "plugin:dialog|open": () => "/home/rick/Scaricati/draft.ydk",
    import_preview: () => preview,
    import_confirm: () => 9,
    collection_overview: () => overview,
  });
  render(<ImportScreen />);

  fireEvent.click(screen.getByRole("button", { name: "Scegli il file" }));
  expect(await screen.findByText("draft.ydk")).toBeDefined();
  expect(screen.getByText(/216 carte su 216/)).toBeDefined();
  expect(screen.getByText(/ricondotto alla carta base \(Carta 2\)/)).toBeDefined();

  fireEvent.click(screen.getByLabelText(/Magic Ruler/));
  fireEvent.change(screen.getByLabelText("Nota (facoltativa)"), { target: { value: "live" } });
  fireEvent.click(screen.getByRole("button", { name: "Conferma import · 216 carte" }));

  await waitFor(() => expect(useAppStore.getState().route).toBe("collection"));
  expect(calls.find((c) => c.cmd === "import_confirm")?.args).toEqual({
    request: {
      path: "/home/rick/Scaricati/draft.ydk",
      fileHash: "abc",
      setName: "Magic Ruler",
      episode: 2,
      note: "live",
    },
  });
});
