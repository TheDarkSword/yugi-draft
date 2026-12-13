import { type ComponentType, type LazyExoticComponent, lazy, useMemo } from "react";

export interface Preloadable {
  preload: () => Promise<ComponentType>;
  ready?: ComponentType;
  lazy: LazyExoticComponent<ComponentType>;
}

/** A screen loaded on demand, which `preload` can fetch ahead of time. */
export function preloadable(load: () => Promise<ComponentType>): Preloadable {
  const entry: Preloadable = {
    preload: () =>
      load().then((component) => {
        entry.ready = component;
        return component;
      }),
    lazy: lazy(() => entry.preload().then((component) => ({ default: component }))),
  };
  return entry;
}

/**
 * Renders the screen straight away once it is preloaded: React suspends a lazy component the first
 * time it renders and then holds its content back for a moment, an empty screen for no reason. The
 * choice is made again only when the screen changes, so a screen never swaps under itself.
 */
export function Preloaded({ screen }: { screen: Preloadable }) {
  const Component = useMemo<ComponentType>(() => screen.ready ?? screen.lazy, [screen]);
  return <Component />;
}
