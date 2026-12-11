import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { AppInfo } from "../shared/bindings/AppInfo";
import { App } from "./App";

afterEach(() => {
  cleanup();
  clearMocks();
});

it("shows the version returned by the backend", async () => {
  const info: AppInfo = { name: "Yugi-Draft", version: "9.9.9" };
  mockIPC((cmd) => (cmd === "app_info" ? info : undefined));

  render(<App />);

  expect(screen.getByText("Yugi-Draft")).toBeDefined();
  expect(await screen.findByText("v9.9.9")).toBeDefined();
});
