import { clearMocks } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { OwnedCard } from "../../shared/bindings/OwnedCard";
import { mockBackend } from "../../test/backend";
import { CardViewer } from "./CardViewer";
import { useCardViewer } from "./viewerStore";

const owned = (id: number): OwnedCard => ({
  detail: {
    id,
    nameIt: `Carta ${id}`,
    nameEn: `Card ${id}`,
    descIt: `Effetto ${id}.`,
    descEn: `Effect ${id}.`,
    typeLine: "Effect Monster",
    frameType: "effect",
    race: "Dragon",
    attribute: "DARK",
    archetype: null,
    level: 7,
    atk: 2500,
    def: 2100,
    scale: null,
    linkVal: null,
    linkMarkers: [],
    rarity: "UR",
    treatedAsIt: null,
    treatedAsEn: null,
    exportable: true,
  },
  owned: id === 2 ? 0 : 3,
  limit: id === 2 ? 1 : null,
  obtained: { id: 1, episode: 2, setCode: "MRD" },
  byHand: false,
});

afterEach(() => {
  act(() => useCardViewer.getState().close());
  cleanup();
  clearMocks();
});

it("shows a card large with all it says, and the next ones with the arrow keys", async () => {
  mockBackend({ card_detail: ({ id }) => owned(id as number) });
  render(<CardViewer />);
  act(() => useCardViewer.getState().show([1, 2, 3], 0));

  expect(await screen.findByRole("heading", { name: "Carta 1", hidden: true })).toBeTruthy();
  const dialog = document.querySelector("dialog");
  if (!dialog) throw new Error("missing dialog");
  expect(dialog.textContent).toContain("Effetto 1.");
  expect(dialog.textContent).toContain("ATK 2500 · DEF 2100");
  expect(dialog.textContent).toContain("3 copie possedute");
  expect(dialog.textContent).toContain("1 / 3");

  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  expect(await screen.findByRole("heading", { name: "Carta 2", hidden: true })).toBeTruthy();
  expect(dialog.textContent).toContain("Non posseduta");
  expect(dialog.textContent).toContain("Limitata · 1 copia");

  fireEvent.keyDown(dialog, { key: "ArrowLeft" });
  fireEvent.keyDown(dialog, { key: "ArrowLeft" });
  expect(useCardViewer.getState().viewing?.index).toBe(0);

  fireEvent.click(screen.getByRole("button", { name: "Chiudi", hidden: true }));
  expect(useCardViewer.getState().viewing).toBeNull();
});

it("keeps the arrow keys working once the last card disables the next button", async () => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  mockBackend({ card_detail: ({ id }) => owned(id as number) });
  render(<CardViewer />);
  act(() => useCardViewer.getState().show([1, 2], 0));
  await screen.findByRole("heading", { name: "Carta 1", hidden: true });

  const next = screen.getByRole("button", { name: "Carta successiva", hidden: true });
  next.focus();

  fireEvent.keyDown(next, { key: "ArrowRight" });
  await screen.findByRole("heading", { name: "Carta 2", hidden: true });
  expect(next).toHaveProperty("disabled", true);
  expect(document.activeElement).toBe(document.querySelector("dialog"));
  fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
  expect(await screen.findByRole("heading", { name: "Carta 1", hidden: true })).toBeTruthy();
});
