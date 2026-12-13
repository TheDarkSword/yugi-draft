import { type ComponentType, type LazyExoticComponent, lazy, useState } from "react";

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
 * time it renders and then holds its content back for a moment, an empty screen for no reason.
 */
export function Preloaded({ screen }: { screen: Preloadable }) {
  const [Component] = useState<ComponentType>(() => screen.ready ?? screen.lazy);
  return <Component />;
}
