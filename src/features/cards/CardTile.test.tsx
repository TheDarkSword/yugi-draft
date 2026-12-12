import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { mockBackend } from "../../test/backend";
import { CardTile } from "./CardTile";

afterEach(() => {
  cleanup();
  clearMocks();
});

it("shows rarity, banlist status and copies, and dims cards not owned", () => {
  mockBackend({});
  const { container } = render(
    <>
      <CardTile id={1} name="Raigeki" rarity="SR" limit={0} qty={0} dimmed />
      <CardTile id={2} name="Sangan" rarity="R" limit={1} qty={3} />
    </>,
  );
  expect(screen.getByRole("img", { name: "Proibita" })).toBeDefined();
  expect(screen.getByRole("img", { name: "Limitata" }).textContent).toBe("1");
  expect(screen.getByText("×3")).toBeDefined();
  const dimmed = container.querySelector('[data-dimmed="true"]');
  expect(dimmed?.getAttribute("title")).toBeNull();
  expect(dimmed?.querySelector("img")?.getAttribute("alt")).toBe("Raigeki");
});
