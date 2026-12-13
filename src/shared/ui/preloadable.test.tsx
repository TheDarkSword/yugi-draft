import { cleanup, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, expect, it } from "vitest";
import { Preloaded, preloadable } from "./preloadable";

afterEach(cleanup);

const show = (page: ReturnType<typeof preloadable>) =>
  render(
    <Suspense fallback={<p>loading</p>}>
      <Preloaded screen={page} />
    </Suspense>,
  );

it("shows a preloaded screen in the very first render, without waiting", async () => {
  const page = preloadable(async () => () => <p>ready</p>);
  await page.preload();
  show(page);
  expect(screen.getByText("ready")).toBeTruthy();
  expect(screen.queryByText("loading")).toBeNull();
});

it("still loads a screen on demand when it was not preloaded", async () => {
  const page = preloadable(async () => () => <p>later</p>);
  show(page);
  expect(screen.getByText("loading")).toBeTruthy();
  expect(await screen.findByText("later")).toBeTruthy();
});

it("shows the screen asked for when it changes in the same place", async () => {
  const first = preloadable(async () => () => <p>collection</p>);
  const second = preloadable(async () => () => <p>settings</p>);
  await Promise.all([first.preload(), second.preload()]);
  const view = show(first);
  expect(screen.getByText("collection")).toBeTruthy();
  view.rerender(
    <Suspense fallback={<p>loading</p>}>
      <Preloaded screen={second} />
    </Suspense>,
  );
  expect(screen.getByText("settings")).toBeTruthy();
  expect(screen.queryByText("collection")).toBeNull();
});
