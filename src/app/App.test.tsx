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

function backend(status: SyncStatus) {
  mockIPC((cmd) => {
    switch (cmd) {
      case "sync_status":
        return status;
      case "collection_overview":
        return overview;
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
  backend({ catalogCards: null, dbVersion: null, stage: { kind: "checking" }, images });
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Preparazione dei dati" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Vai al programma" })).toHaveProperty("disabled", true);
});

it("opens the download screen while images are missing, until the user moves on", async () => {
  backend({
    catalogCards: 14724,
    dbVersion: "148.25",
    stage: { kind: "upToDate" },
    images: { ...images, ready: 4 },
  });
  render(<App />);
  const goOn = await screen.findByRole("button", { name: "Vai al programma" });
  expect(goOn).toHaveProperty("disabled", false);
  fireEvent.click(goOn);
  expect(await screen.findByText("Progression Edison")).toBeDefined();
});

it("goes straight to the program when everything is on disk", async () => {
  backend({ catalogCards: 14724, dbVersion: "148.25", stage: { kind: "upToDate" }, images });
  render(<App />);
  expect(await screen.findByText("Progression Edison")).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Preparazione dei dati" })).toBeNull();
});

it("waits while the local catalog is read instead of showing the download screen", async () => {
  backend({ catalogCards: null, dbVersion: null, stage: { kind: "starting" }, images });
  render(<App />);
  await waitFor(() => expect(useSyncStore.getState().status).not.toBeNull());
  expect(screen.queryByRole("heading", { name: "Preparazione dei dati" })).toBeNull();

  act(() =>
    useSyncStore
      .getState()
      .apply({ catalogCards: 14724, dbVersion: "148.25", stage: { kind: "upToDate" }, images }),
  );
  expect(await screen.findByText("Progression Edison")).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Preparazione dei dati" })).toBeNull();
});
