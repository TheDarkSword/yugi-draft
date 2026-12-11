import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { mockBackend, profile } from "../../test/backend";
import { ProfilesScreen } from "./ProfilesScreen";

afterEach(() => {
  cleanup();
  clearMocks();
});

it("creates the first profile with the chosen banlist", async () => {
  const calls = mockBackend({ profiles_list: () => [], profile_create: () => profile });
  render(<ProfilesScreen firstProfile />);

  fireEvent.change(screen.getByLabelText("Nome della serie"), {
    target: { value: "Goat con Fire" },
  });
  fireEvent.click(screen.getByLabelText(/Goat/));
  fireEvent.click(screen.getByRole("button", { name: "Crea profilo" }));

  await waitFor(() => expect(calls.some((c) => c.cmd === "profile_create")).toBe(true));
  expect(calls.find((c) => c.cmd === "profile_create")?.args).toEqual({
    name: "Goat con Fire",
    preset: "goat",
  });
});

it("lists profiles and opens another one", async () => {
  const other = {
    ...profile,
    id: 2,
    name: "Goat con Fire",
    active: false,
    preset: "goat" as const,
  };
  const calls = mockBackend({ profiles_list: () => [profile, other] });
  render(<ProfilesScreen firstProfile={false} />);

  expect(await screen.findByText("IN USO")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));

  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "profile_activate")?.args).toEqual({ id: 2 }),
  );
});
