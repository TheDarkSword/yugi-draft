import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { BanlistRow } from "../../shared/bindings/BanlistRow";
import { banlists, type Call, edison, mockBackend } from "../../test/backend";
import { BanlistPanel } from "./BanlistPanel";

const row = (
  cardId: number,
  nameIt: string,
  limit: number | null,
  template: number | null,
): BanlistRow => ({
  cardId,
  nameIt,
  nameEn: nameIt,
  rarity: "N",
  limit,
  template,
});

let calls: Call[];

const dialogNamed = (label: string) => {
  const dialog = document.querySelector<HTMLElement>(`dialog[aria-label="${label}"]`);
  if (!dialog) throw new Error(`missing dialog ${label}`);
  return dialog;
};

beforeEach(() => {
  calls = mockBackend({
    banlist_view: () => ({
      profileName: "Progression Edison",
      banlist: edison,
      mode: "forced",
      traditional: false,
      rows: [
        row(1, "Sangan", 1, 1),
        row(2, "Raigeki", 0, 0),
        row(3, "Tifone Spaziale Mistico", 2, 1),
        row(4, "Distruggi-Carte", null, 1),
        row(5, "Scettro", 1, null),
      ],
    }),
    banlist_candidates: () => [row(9, "Sanga del Tuono", null, null), row(1, "Sangan", 1, 1)],
    banlist_lists: () => banlists,
  });
});

afterEach(() => {
  cleanup();
  clearMocks();
});

const names = () => screen.getAllByRole("rowheader").map((cell) => cell.textContent);

it("lists changes first with their origin, then the official list by status", async () => {
  render(<BanlistPanel />);
  expect(await screen.findByText("BANLIST · PROGRESSION EDISON")).toBeDefined();
  expect(screen.getByText("Marzo 2010 · Edison · Dal 1 marzo 2010 · 3 modifiche")).toBeDefined();
  expect(names()).toEqual([
    "Scettro",
    "Tifone Spaziale Mistico",
    "Distruggi-Carte",
    "Raigeki",
    "Sangan",
  ]);
  expect(screen.getByText("Aggiunta")).toBeDefined();
  expect(screen.getAllByText("Modificata · era Limitata")).toHaveLength(2);
  expect(screen.getAllByText("Banlist ufficiale")).toHaveLength(2);
  expect(screen.getByText("Limitate 2")).toBeDefined();
});

it("changes a status, adds a card found by name and restores the official list", async () => {
  render(<BanlistPanel />);
  await screen.findByText("BANLIST · PROGRESSION EDISON");
  const raigeki = screen.getByRole("group", { name: "Stato in banlist di Raigeki" });
  fireEvent.click(within(raigeki).getByRole("button", { name: "1" }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "banlist_set")?.args).toEqual({ cardId: 2, limit: 1 }),
  );

  fireEvent.change(screen.getByLabelText("Cerca una carta da aggiungere o modificare…"), {
    target: { value: "sanga" },
  });
  const thunder = await screen.findByRole("group", { name: "Stato in banlist di Sanga del Tuono" });
  expect(screen.getByText("Non in lista")).toBeDefined();
  expect(names()).toEqual(["Sangan", "Sanga del Tuono"]);
  fireEvent.click(within(thunder).getByRole("button", { name: "Proibita" }));
  await waitFor(() =>
    expect(calls.filter((c) => c.cmd === "banlist_set").at(-1)?.args).toEqual({
      cardId: 9,
      limit: 0,
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Ripristina la banlist" }));
  const dialog = dialogNamed("Ripristinare la banlist?");
  fireEvent.click(within(dialog).getByRole("button", { name: "Ripristina", hidden: true }));
  await waitFor(() => expect(calls.some((c) => c.cmd === "banlist_reset")).toBe(true));
});

it("switches the profile to another list, telling how many edits are lost", async () => {
  render(<BanlistPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Cambia banlist" }));
  const dialog = dialogNamed("Cambiare la banlist?");
  expect(dialog.textContent).toContain("Le 3 modifiche fatte a mano si perdono.");
  const confirm = within(dialog).getByRole("button", { name: "Cambia banlist", hidden: true });
  expect(confirm).toHaveProperty("disabled", true);
  await waitFor(() =>
    expect(within(dialog).getAllByRole("radio", { hidden: true })).toHaveLength(4),
  );
  const radios = within(dialog).getAllByRole("radio", { hidden: true });
  expect(radios.map((radio) => radio.parentElement?.textContent?.split("Dal")[0])).toEqual([
    "Nessuna banlistQualsiasi carta, fino a 3 copie",
    "Ottobre 2026",
    "Marzo 2010 Edison",
    "Aprile 2005 Goat",
  ]);

  fireEvent.click(within(dialog).getByRole("radio", { name: /Aprile 2005/, hidden: true }));
  expect(confirm).toHaveProperty("disabled", false);
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "banlist_change")?.args).toEqual({ banlist: "2005-04-01" }),
  );
});

it("makes the banlist visual only and turns Traditional on", async () => {
  render(<BanlistPanel />);
  expect(
    await screen.findByText("Il deck builder non ti fa superare i limiti della banlist."),
  ).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Visiva" }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "banlist_set_mode")?.args).toEqual({ mode: "visual" }),
  );
  fireEvent.click(screen.getByRole("switch", { name: "Traditional" }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "banlist_set_traditional")?.args).toEqual({
      traditional: true,
    }),
  );
});
