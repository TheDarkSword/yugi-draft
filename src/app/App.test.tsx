import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useSyncStore } from "../features/sync/syncStore";
import type { SyncStatus } from "../shared/bindings/SyncStatus";
import { overview } from "../test/backend";
import { App } from "./App";

const images = {
  total: 10,
  ready: 10,
  unavailable: 0,
  resumedFrom: 0,
  bytesReady: 0,
  bytesPerSecond: 0,
  etaSeconds: null,
  checking: false,
  offline: false,
  recent: [],
};

const empty = { catalogCards: null, dbVersion: null, images, startupError: null };
const ready = {
  catalogCards: 14724,
  dbVersion: "148.25",
  stage: { kind: "upToDate" },
  images,
  startupError: null,
} as const;

function backend(status: SyncStatus, calls: string[] = []) {
  mockIPC((cmd) => {
    calls.push(cmd);
    switch (cmd) {
      case "sync_status":
        return status;
      case "collection_overview":
        return overview;
      case "profiles_list":
        return [overview.profile];
      case "decks_list":
        return [];
      case "plugin:event|listen":
        return 1;
      default:
        return undefined;
    }
  });
}

afterEach(() => {
  cleanup();
  clearMocks();
  useSyncStore.setState({ status: null, screen: "pending" });
});

it("shows the preparation screen until the first catalog is ready", async () => {
  backend({ ...empty, stage: { kind: "checking" }, boot: "preparation" });
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Preparazione dei dati" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Vai al programma" })).toHaveProperty("disabled", true);
});

it("opens the download screen while images are missing, until the user moves on", async () => {
  backend({
    ...ready,
    images: { ...images, ready: 4 },
    boot: "preparation",
  });
  render(<App />);
  const goOn = await screen.findByRole("button", { name: "Vai al programma" });
  expect(goOn).toHaveProperty("disabled", false);
  fireEvent.click(goOn);
  expect(await screen.findByText("Progression Edison")).toBeDefined();
});

it("goes straight to the program when everything is on disk", async () => {
  backend({ ...ready, boot: "program" });
  render(<App />);
  expect(await screen.findByText("Progression Edison")).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Preparazione dei dati" })).toBeNull();
});

it("opens the program at once while the local catalog is still being read", async () => {
  const calls: string[] = [];
  backend({ ...empty, stage: { kind: "starting" }, boot: "program" }, calls);
  render(<App />);
  expect(await screen.findByText("Progression Edison")).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Preparazione dei dati" })).toBeNull();
  await waitFor(() => expect(calls).toContain("app_ready"));
  act(() => useSyncStore.getState().apply({ ...ready, boot: "program" }));
  expect(screen.getByText("Progression Edison")).toBeDefined();
});

it("stops at a clear message when the data comes from a newer version", async () => {
  backend({
    ...empty,
    stage: { kind: "starting" },
    boot: "program",
    startupError: { kind: "newerData" },
  });
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Impossibile aprire i dati" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Apri la cartella dei dati" })).toBeDefined();
  expect(screen.queryByText("Progression Edison")).toBeNull();
});
