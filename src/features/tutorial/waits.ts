type Store<S> = { getState(): S; subscribe(listener: (state: S) => void): () => void };

export const whenStore =
  <S>(store: Store<S>, test: (state: S) => boolean) =>
  (done: () => void): (() => void) | undefined => {
    if (test(store.getState())) {
      done();
      return undefined;
    }
    return store.subscribe((state) => {
      if (test(state)) done();
    });
  };

export const whenElement =
  (selector: string) =>
  (done: () => void): (() => void) | undefined => {
    if (document.querySelector(selector)) {
      done();
      return undefined;
    }
    const observer = new MutationObserver(() => {
      if (document.querySelector(selector)) done();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    return () => observer.disconnect();
  };

export const whenClick =
  (selector: string) =>
  (done: () => void): (() => void) => {
    const listener = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(selector)) done();
    };
    document.addEventListener("click", listener, true);
    return () => document.removeEventListener("click", listener, true);
  };

/** Presses a control for the user, the way a click would. */
export const press = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();

/** Resolves once the element is on screen, or after a while anyway so the tour never hangs. */
export function elementReady(selector: string, timeout = 4000): Promise<void> {
  if (document.querySelector(selector)) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      stop?.();
      resolve();
    };
    const timer = setTimeout(finish, timeout);
    const stop = whenElement(selector)(finish);
  });
}
