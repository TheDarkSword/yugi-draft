import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { DraftRules } from "../../shared/bindings/DraftRules";
import { mockBackend } from "../../test/backend";
import { RulesScreen } from "./RulesScreen";

const rules: DraftRules = {
  weights: { n: 35, r: 45, sr: 15, ur: 5 },
  urLimit: 5,
  mainPicks: 40,
  extraPicks: 15,
  highlander: false,
  offerSize: 3,
};

afterEach(() => {
  cleanup();
  clearMocks();
});

it("says how far the weights are from 100 and saves only valid rules", async () => {
  const calls = mockBackend({
    rarity_view: () => [],
    cubes_list: () => [],
    draft_rules: () => rules,
    draft_rules_check: ({ rules: checked }) => {
      const { n, r, sr, ur } = (checked as DraftRules).weights;
      const total = n + r + sr + ur;
      return total === 100 ? [] : [{ kind: "weightsTotal", total }];
    },
    draft_rules_save: () => undefined,
  });
  render(<RulesScreen />);
  const average = async () =>
    (await screen.findByText("In media per Draft, con queste regole:")).parentElement?.textContent;
  expect(await average()).toContain("N19,3R24,8SR8,3UR2,7");
  fireEvent.click(await screen.findByRole("button", { name: "Peso di N +" }));
  expect(
    await screen.findByText("I pesi fanno 101: ce ne sono 1 di troppo per stare a 100."),
  ).toBeDefined();
  const save = screen.getByRole("button", { name: "Salva le regole" });
  expect(save).toHaveProperty("disabled", true);
  expect(screen.queryByText("In media per Draft, con queste regole:")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Peso di R −" }));
  await waitFor(() => expect(save).toHaveProperty("disabled", false));
  fireEvent.click(screen.getByRole("switch", { name: "Highlander" }));
  const more = screen.getByRole("button", { name: "Carte offerte a ogni scelta +" });
  fireEvent.click(more);
  fireEvent.click(more);
  expect(more).toHaveProperty("disabled", true);
  expect(screen.getByText(/A ogni scelta escono fino a 5 carte della stessa rarità/)).toBeDefined();
  fireEvent.click(save);
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "draft_rules_save")?.args).toEqual({
      rules: {
        ...rules,
        weights: { n: 36, r: 44, sr: 15, ur: 5 },
        highlander: true,
        offerSize: 5,
      },
    }),
  );
  expect(screen.getByText("Nessuna rarità modificata: cerca una carta qui sopra.")).toBeDefined();
});
