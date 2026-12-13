import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { sameRects } from "../placement";
import type { Tour, TourView } from "../tour";
import type { Rect, Size, Target } from "../types";
import { pauseBefore, type TypingOptions } from "../typing";

export function useTour(tour: Tour): TourView {
  return useSyncExternalStore(tour.subscribe, tour.getView, tour.getView);
}

const REDUCED = "(prefers-reduced-motion: reduce)";

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia?.(REDUCED);
      query?.addEventListener("change", listener);
      return () => query?.removeEventListener("change", listener);
    },
    () => window.matchMedia?.(REDUCED).matches ?? false,
    () => false,
  );
}

const viewport = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

export function useViewport(): Size {
  const [size, setSize] = useState(viewport);
  useEffect(() => {
    const update = () => setSize(viewport());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

export function useSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setSize({ width: node.offsetWidth, height: node.offsetHeight }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function resolve(target: Target): Element[] {
  if (typeof target === "string") return Array.from(document.querySelectorAll(target));
  const element = target();
  return element ? [element] : [];
}

function rects(elements: readonly Element[]): Rect[] {
  const found: Rect[] = [];
  for (const element of elements) {
    const r = element.getBoundingClientRect();
    if (r.width > 0 || r.height > 0)
      found.push({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  return found;
}

const NONE: Rect[] = [];
const FOLLOW_MS = 500;
const CHECK_MS = 1000;

/** The overlay's own updates, such as the typing, never count as the page changing. */
const outsideOverlay = (record: MutationRecord) => {
  const node = record.target instanceof Element ? record.target : record.target.parentElement;
  return !node?.closest("[data-tutorial-overlay]");
};

export interface Measured {
  /** The target these boxes belong to: until it is the current one, they are not measured yet. */
  target: Target | undefined;
  rects: Rect[];
}

/**
 * The boxes of every element the target matches, measured before the first frame that shows them.
 * They are measured again, frame by frame for a moment, whenever the page changes, scrolls or
 * resizes, and once a second anyway, so the highlights follow the page without keeping the browser
 * busy while nothing moves. An element hidden off screen or in the bottom band where the guide
 * stands is scrolled into view first.
 */
export function useTargetRects(target: Target | undefined, bottomBand = 0): Measured {
  const [found, setFound] = useState<Measured>({ target: undefined, rects: NONE });
  useLayoutEffect(() => {
    if (!target) {
      setFound({ target: undefined, rects: NONE });
      return;
    }
    let frame = 0;
    let until = 0;
    let last: Rect[] | null = null;
    let scrolled = false;
    const measure = () => {
      const elements = resolve(target);
      const first = elements[0];
      if (!scrolled && first) {
        const r = first.getBoundingClientRect();
        const hidden = r.top < 0 || r.left < 0 || r.right > window.innerWidth;
        const room = window.innerHeight - bottomBand;
        if (hidden || r.bottom > room) {
          first.scrollIntoView?.({
            block: r.height > room ? "start" : "center",
            inline: "nearest",
          });
        }
        scrolled = true;
      }
      const next = rects(elements);
      if (last === null ? next.length > 0 : !sameRects(next, last)) {
        last = next;
        setFound({ target, rects: next });
      }
    };
    const follow = () => {
      measure();
      frame = performance.now() < until ? requestAnimationFrame(follow) : 0;
    };
    const wake = () => {
      until = performance.now() + FOLLOW_MS;
      if (!frame) frame = requestAnimationFrame(follow);
    };
    const changes = new MutationObserver((records) => {
      if (records.some(outsideOverlay)) wake();
    });
    changes.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener("resize", wake);
    window.addEventListener("scroll", wake, { capture: true, passive: true });
    const check = setInterval(measure, CHECK_MS);
    measure();
    wake();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      window.removeEventListener("resize", wake);
      window.removeEventListener("scroll", wake, { capture: true });
      clearInterval(check);
    };
  }, [target, bottomBand]);
  return found;
}

export interface Typewriter {
  shown: number;
  typing: boolean;
  paused: boolean;
  complete: () => void;
}

/**
 * Reveals `text` letter by letter, briefly holding after punctuation that ends a phrase. While
 * `hold` is set it waits at the first letter, already laid out, for the guide to be in place.
 */
export function useTypewriter(
  text: string,
  enabled: boolean,
  options: TypingOptions,
  hold = false,
): Typewriter {
  const [shown, setShown] = useState(enabled ? 0 : text.length);
  const [paused, setPaused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settings = useRef(options);
  settings.current = options;

  useLayoutEffect(() => {
    clearTimeout(timer.current);
    setPaused(false);
    if (!enabled || text.length === 0) {
      setShown(text.length);
      return;
    }
    setShown(0);
    if (hold) return;
    let count = 0;
    const tick = () => {
      count += 1;
      setShown(count);
      if (count >= text.length) {
        setPaused(false);
        return;
      }
      const pause = pauseBefore(text, count, settings.current);
      setPaused(pause !== undefined);
      timer.current = setTimeout(tick, pause ?? settings.current.step);
    };
    timer.current = setTimeout(tick, settings.current.step);
    return () => clearTimeout(timer.current);
  }, [text, enabled, hold]);

  const complete = useCallback(() => {
    clearTimeout(timer.current);
    setShown(text.length);
    setPaused(false);
  }, [text]);

  const visible = Math.min(shown, text.length);
  return { shown: visible, typing: visible < text.length, paused, complete };
}
