import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useAppStore } from "../../app/appStore";
import type { HistoryEntry } from "../../shared/bindings/HistoryEntry";
import { card, mockBackend, overview } from "../../test/backend";
import { CollectionScreen } from "./CollectionScreen";

const history: HistoryEntry[] = [
  { kind: "manual", id: 3, cardId: 5, qty: 1, reason: "premio", at: 1_765_100_000 },
  {
    kind: "import",
    id: 7,
    episode: 1,
    setName: "Legend of Blue Eyes White Dragon",
    setCode: "LOB",
    note: null,
    cards: 216,
    distinct: 97,
    newCards: 97,
    at: 1_765_000_000,
  },
];

afterEach(() => {
  cleanup();
  clearMocks();
});

it("shows the history and undoes an import after warning about decks", async () => {
  useAppStore.setState({ overview });
  const calls = mockBackend({
    collection_history: () => history,
    cards_lookup: () => [card(5, { nameIt: "Guardiano Celtico" })],
    import_cards: () => [card(1, { isNew: true })],
    import_undo_impact: () => [{ id: 4, name: "Drago Bianco", missing: 14 }],
    collection_overview: () => overview,
  });
  render(<CollectionScreen />);

  expect(await screen.findByText(/\+1 Guardiano Celtico/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Annulla import" }));
  expect(await screen.findByText("Drago Bianco: 14 carte mancanti")).toBeDefined();

  const dialog = document.querySelector('dialog[aria-label^="Annullare l\'import"]') as HTMLElement;
  fireEvent.click(dialog.querySelectorAll("button")[1] as HTMLButtonElement);

  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "import_undo")?.args).toEqual({ importId: 7 }),
  );
});

it("deletes the whole collection and its decks only after the confirmation word", async () => {
  useAppStore.setState({ overview });
  const calls = mockBackend({
    collection_history: () => history,
    cards_lookup: () => [card(5, { nameIt: "Guardiano Celtico" })],
    import_cards: () => [],
    collection_clear_impact: () => ({
      episodes: 1,
      manual: 1,
      cards: 217,
      decks: ["Drago Bianco"],
    }),
    collection_clear: () => undefined,
    collection_overview: () => overview,
    decks_list: () => [],
  });
  render(<CollectionScreen />);

  fireEvent.click(await screen.findByRole("button", { name: "Elimina collezione" }));
  const dialog = document.querySelector(
    'dialog[aria-label="Eliminare tutta la collezione?"]',
  ) as HTMLElement;
  expect(
    await within(dialog).findByText(
      "Tolgo 1 episodio e 1 modifica a mano: in tutto 217 carte. Si riparte dall'episodio 1.",
    ),
  ).toBeDefined();
  expect(
    within(dialog).getByText("Elimino anche il deck del profilo: Drago Bianco."),
  ).toBeDefined();
  const confirm = within(dialog).getByRole("button", { name: "Elimina collezione", hidden: true });
  const word = within(dialog).getByRole("textbox", { hidden: true });
  expect(confirm).toHaveProperty("disabled", true);
  fireEvent.change(word, { target: { value: "CONFERM" } });
  expect(confirm).toHaveProperty("disabled", true);
  fireEvent.change(word, { target: { value: " conferma " } });
  expect(confirm).toHaveProperty("disabled", false);
  fireEvent.click(confirm);

  await waitFor(() => expect(calls.some((c) => c.cmd === "decks_list")).toBe(true));
  expect(calls.filter((c) => c.cmd === "collection_clear")).toHaveLength(1);
});
