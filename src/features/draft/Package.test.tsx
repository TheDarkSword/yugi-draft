import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import { mockBackend } from "../../test/backend";
import { PackageButtons } from "./Package";

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(async () => "/home/rick/sfida.yugidraft"),
  save: vi.fn(async () => "/home/fierik/sfida"),
}));

const mine: CubeSummary = {
  key: "3",
  name: "Cubo della sfida",
  description: "",
  fixed: null,
  coverCardId: null,
  cards: 120,
  main: 100,
  extra: 20,
  rarity: { ur: 10, sr: 20, r: 40, n: 50 },
  unexportable: 0,
  withoutRarity: 0,
  updatedAt: 1,
};

const goat: CubeSummary = {
  ...mine,
  key: "fixed-goat",
  name: "Goat Cube",
  fixed: { title: "Goat Arena Cube", format: "Goat", source: "" },
};

afterEach(() => {
  cleanup();
  clearMocks();
});

const dialog = (label: string) => {
  const found = document.querySelector<HTMLElement>(`dialog[aria-label="${label}"]`);
  if (!found) throw new Error(`missing dialog ${label}`);
  return found;
};

it("exports the user's own cubes with the profile's rarities and rules", async () => {
  const calls = mockBackend({ package_export: () => "/home/fierik/sfida.yugidraft" });
  render(<PackageButtons cubes={[goat, mine]} rarities={4} onImported={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Esporta pacchetto" }));
  const shown = dialog("Esportare un pacchetto?");
  expect(within(shown).queryByText(/Goat Cube/)).toBeNull();
  expect(within(shown).getByText("Cubo della sfida · 120 carte")).toBeDefined();
  fireEvent.click(within(shown).getByRole("button", { name: "Esporta", hidden: true }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "package_export")?.args).toEqual({
      path: "/home/fierik/sfida",
      cubes: ["3"],
      rarities: true,
      rules: true,
    }),
  );
});

it("imports a package choosing what to do with a clashing cube and the rarities", async () => {
  const imported = vi.fn();
  const calls = mockBackend({
    package_preview: () => ({
      cubes: [{ index: 0, name: "Cubo della sfida", cards: 120, clash: true }],
      rarities: { cards: 6, clashes: 2 },
      rules: null,
    }),
    package_import: () => undefined,
  });
  render(<PackageButtons cubes={[mine]} rarities={0} onImported={imported} />);
  fireEvent.click(screen.getByRole("button", { name: "Importa pacchetto" }));
  const shown = dialog("Importare il pacchetto?");
  await waitFor(() => expect(within(shown).getByText(/Cubo della sfida/)).toBeDefined());
  expect(within(shown).getByText("hai già un cubo con questo nome")).toBeDefined();
  expect(within(shown).getByText(/vince il pacchetto \(2 in conflitto\)/)).toBeDefined();
  fireEvent.click(within(shown).getByRole("radio", { name: /Sostituisci tutte/, hidden: true }));
  fireEvent.click(within(shown).getByRole("button", { name: "Importa", hidden: true }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "package_import")?.args).toEqual({
      path: "/home/rick/sfida.yugidraft",
      choices: { cubes: ["copy"], rarities: "replace", rules: false },
    }),
  );
  await waitFor(() => expect(imported).toHaveBeenCalled());
});
