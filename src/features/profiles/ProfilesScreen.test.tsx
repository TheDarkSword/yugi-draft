import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { banlists, goat, mockBackend, profile } from "../../test/backend";
import { ProfilesScreen } from "./ProfilesScreen";

afterEach(() => {
  cleanup();
  clearMocks();
});

it("creates the first profile with the chosen banlist", async () => {
  const calls = mockBackend({
    profiles_list: () => [],
    profile_create: () => profile,
    banlist_lists: () => banlists,
  });
  render(<ProfilesScreen firstProfile />);

  fireEvent.change(screen.getByLabelText("Nome della serie"), {
    target: { value: "Goat con Fire" },
  });
  expect(await screen.findByRole("radio", { name: /Marzo 2010 Edison/ })).toHaveProperty(
    "checked",
    true,
  );
  fireEvent.change(screen.getByLabelText("Cerca per mese, anno o formato…"), {
    target: { value: "goat" },
  });
  expect(within(screen.getByRole("group", { name: "Banlist" })).getAllByRole("radio")).toHaveLength(
    1,
  );
  fireEvent.click(screen.getByRole("radio", { name: /Aprile 2005 Goat/ }));
  fireEvent.click(screen.getByRole("button", { name: "Crea profilo" }));

  await waitFor(() => expect(calls.some((c) => c.cmd === "profile_create")).toBe(true));
  expect(calls.find((c) => c.cmd === "profile_create")?.args).toEqual({
    name: "Goat con Fire",
    kind: "progression",
    banlist: "2005-04-01",
  });
});

it("creates a Draft profile, which has no banlist", async () => {
  const calls = mockBackend({
    profiles_list: () => [],
    profile_create: () => ({ ...profile, kind: "draft", banlist: null }),
    banlist_lists: () => banlists,
  });
  render(<ProfilesScreen firstProfile />);
  fireEvent.change(screen.getByLabelText("Nome della serie"), {
    target: { value: "Draft con Rick" },
  });
  fireEvent.click(screen.getByRole("radio", { name: /^Draft/ }));
  expect(screen.queryByRole("group", { name: "Banlist" })).toBeNull();
  expect(screen.getByText(/Non ha banlist/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Crea profilo" }));
  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "profile_create")?.args).toEqual({
      name: "Draft con Rick",
      kind: "draft",
      banlist: null,
    }),
  );
});

it("lists profiles and opens another one", async () => {
  const other = {
    ...profile,
    id: 2,
    name: "Goat con Fire",
    active: false,
    banlist: goat,
  };
  const calls = mockBackend({ profiles_list: () => [profile, other] });
  render(<ProfilesScreen firstProfile={false} />);

  expect(await screen.findByText("IN USO")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));

  await waitFor(() =>
    expect(calls.find((c) => c.cmd === "profile_activate")?.args).toEqual({ id: 2 }),
  );
});
