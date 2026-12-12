import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Query } from "../../shared/bindings/Query";
import { mockBackend } from "../../test/backend";
import { SearchPanel } from "./SearchPanel";
import { emptyQuery, useSearchStore } from "./searchStore";

afterEach(() => {
  cleanup();
  clearMocks();
  useSearchStore.setState({ query: emptyQuery(), result: null, selected: null });
});

const lastQuery = (calls: { cmd: string; args: Record<string, unknown> }[]) =>
  calls.filter((c) => c.cmd === "search").at(-1)?.args.query as Query | undefined;

it("searches as the user types, filters and removes filters", async () => {
  const calls = mockBackend({
    search: () => ({
      hits: [{ id: 1, qty: 2, rarity: "UR", limit: 1, isNew: true }],
      copies: 2,
      micros: 900,
    }),
    search_facets: () => ({
      monsterRaces: ["Dragon"],
      spellTrapTypes: ["Quick-Play"],
      archetypes: ["Blue-Eyes"],
      imports: [],
    }),
  });
  render(<SearchPanel />);

  expect(await screen.findByText("1 carte · 2 copie")).toBeDefined();
  fireEvent.change(screen.getByLabelText("Cerca per nome…"), { target: { value: "drago" } });
  await waitFor(() => expect(lastQuery(calls)?.text).toBe("drago"));

  fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
  fireEvent.click(await screen.findByRole("button", { name: "Drago" }));
  fireEvent.click(screen.getByRole("button", { name: "Limitata" }));
  await waitFor(() => expect(lastQuery(calls)?.races).toEqual(["Dragon"]));
  expect(lastQuery(calls)?.limits).toEqual([1]);

  fireEvent.click(screen.getByRole("button", { name: "Mostra 1 carte" }));
  fireEvent.click(screen.getByRole("button", { name: "Togli filtro Drago" }));
  await waitFor(() => expect(lastQuery(calls)?.races).toEqual([]));
  expect(lastQuery(calls)?.limits).toEqual([1]);

  fireEvent.click(screen.getByRole("switch", { name: "Mostra tutto il formato" }));
  await waitFor(() => expect(lastQuery(calls)?.wholeFormat).toBe(true));
});
