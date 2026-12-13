import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../../app/appStore";
import { UpdateDialog } from "./UpdateDialog";
import { notesFor, useUpdateStore } from "./updateStore";

const updater = vi.hoisted(() => ({
  downloadAndInstall: vi.fn(() => new Promise<void>(() => undefined)),
}));
vi.mock("@tauri-apps/plugin-updater", () => ({
  check: async () => ({
    version: "1.0.2",
    body: "Yugi-Draft 1.0.2\n\n- Un solo download.\n\n---\n\nOne download only.",
    downloadAndInstall: updater.downloadAndInstall,
  }),
}));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));

beforeEach(() => {
  useUpdateStore.setState({ status: "idle", offered: false, version: null, notes: null });
  useAppStore.setState({ route: "cards" });
  updater.downloadAndInstall.mockClear();
});
afterEach(cleanup);

it("shows the new version with its notes as soon as it is found at startup", async () => {
  render(<UpdateDialog />);
  await act(() => useUpdateStore.getState().offer());
  expect(screen.getByText(/È disponibile Yugi-Draft 1\.0\.2/)).toBeTruthy();
  expect(screen.getByText("- Un solo download.")).toBeTruthy();
});

it("goes to Settings and downloads the update only once, however many times it is pressed", async () => {
  render(<UpdateDialog />);
  await act(() => useUpdateStore.getState().offer());
  const button = screen.getByRole("button", { name: "Aggiorna ora", hidden: true });
  await act(async () => {
    fireEvent.click(button);
    fireEvent.click(button);
  });
  await act(() => useUpdateStore.getState().install());
  expect(useAppStore.getState().route).toBe("settings");
  expect(useUpdateStore.getState()).toMatchObject({ status: "installing", offered: false });
  expect(updater.downloadAndInstall).toHaveBeenCalledOnce();
});

it("lets the user put it off", async () => {
  render(<UpdateDialog />);
  await act(() => useUpdateStore.getState().offer());
  fireEvent.click(screen.getByRole("button", { name: "Più tardi", hidden: true }));
  expect(useUpdateStore.getState().offered).toBe(false);
  expect(updater.downloadAndInstall).not.toHaveBeenCalled();
});

it("picks the notes in the interface language", () => {
  const notes = "Yugi-Draft 1.0.2\n\n- Italiano.\n\n---\n\nEnglish.";
  expect(notesFor(notes, "it")).toBe("- Italiano.");
  expect(notesFor(notes, "en")).toBe("English.");
  expect(notesFor("Yugi-Draft 1.0.2\n\nSolo italiano.", "en")).toBe("Solo italiano.");
});
