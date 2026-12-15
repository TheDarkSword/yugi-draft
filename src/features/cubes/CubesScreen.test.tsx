import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CubeCard } from "../../shared/bindings/CubeCard";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import { mockBackend } from "../../test/backend";
import { CubesScreen } from "./CubesScreen";

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(async () => "/home/rick/yugioh-cube.csv"),
  save: vi.fn(async () => null),
}));

const goat: CubeSummary = {
  key: "fixed-goat",
  name: "Goat Cube",
  description: "",
  fixed: { title: "Goat Arena Cube", format: "Goat", source: "" },
  coverCardId: 73915051,
  cards: 303,
  main: 279,
  extra: 24,
  rarity: { ur: 19, sr: 33, r: 143, n: 108 },
  unexportable: 0,
  withoutRarity: 0,
  updatedAt: null,
};

afterEach(() => {
  cleanup();
  clearMocks();
});

it("imports a YGOProDeck CSV, listing the lines it could not match", async () => {
  const calls = mockBackend({
    cubes_list: () => [goat],
    rarity_view: () => [],
    cube_open: () => ({ summary: goat, cards: [] }),
    cube_import_preview: () => ({
      name: "yugioh-cube",
      cards: [1, 2, 3],
      byName: 1,
      unknown: ["Carta Futura"],
    }),
    cube_create: () => "9",
  });
  render(<CubesScreen />);
  expect(
    await screen.findByText(/Il cubo «Goat Arena Cube» che la Master Duel Arena/),
  ).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Importa CSV" }));
  const dialog = document.querySelector<HTMLElement>(
    'dialog[aria-label="Importare il cubo dal CSV?"]',
  ) as HTMLElement;
  await waitFor(() => expect(within(dialog).getByText("Carta Futura")).toBeDefined());
  expect(within(dialog).getByText(/Trovate 3 carte\. 1 riconosciuta dal nome/)).toBeDefined();
  fireEvent.change(within(dialog).getByLabelText("Nome del cubo"), {
    target: { value: "Cubo di Rick" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Crea il cubo", hidden: true }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "cube_create")?.args).toEqual({
      name: "Cubo di Rick",
      description: "",
      cards: [1, 2, 3],
    }),
  );
});

const card = (id: number, nameIt: string): CubeCard => ({
  id,
  nameIt,
  nameEn: nameIt,
  frameType: "effect",
  rarity: "UR",
  masterDuel: null,
  changed: false,
  extra: false,
  exportable: true,
});

it("adds a card found with one click and shows the one already in the cube", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const mine: CubeSummary = { ...goat, key: "4", name: "Cubo di Rick", fixed: null, cards: 1 };
  const calls = mockBackend({
    cubes_list: () => [mine],
    rarity_view: () => [],
    cube_open: () => ({ summary: mine, cards: [card(1, "Stregone del Chaos")] }),
    cube_candidates: () => [card(1, "Stregone del Chaos"), card(2, "Strega del Chaos")],
    cube_add: () => undefined,
  });
  render(<CubesScreen />);
  fireEvent.change(await screen.findByLabelText("Cerca una carta da aggiungere al cubo…"), {
    target: { value: "chaos" },
  });
  fireEvent.click(await screen.findByRole("button", { name: /Nel cubo/ }));
  expect(await screen.findByRole("button", { name: "Usa come copertina" })).toBeDefined();
  fireEvent.click(screen.getByText("Strega del Chaos"));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "cube_add")?.args).toEqual({ key: "4", ids: [2] }),
  );
});
