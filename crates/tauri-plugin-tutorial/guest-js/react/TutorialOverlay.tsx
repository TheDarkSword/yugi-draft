import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { parseEmphasis, plainText, type Segment } from "../markup";
import { bridge, chooseSide, inflate, outlinePath, outlines, shadePath } from "../placement";
import type { Tour, TourView } from "../tour";
import type { Edge, Side, Size } from "../types";
import { DEFAULT_TYPING, type TypingOptions } from "../typing";
import {
  type Typewriter,
  useReducedMotion,
  useSize,
  useTargetRects,
  useTour,
  useTypewriter,
  useViewport,
} from "./hooks";
import styles from "./tutorial.module.css";

export type RunningView = Extract<TourView, { status: "running" }>;

export interface GuideVoice {
  speaking: boolean;
  paused: boolean;
}

export interface TutorialLabels {
  next: string;
  finish: string;
  skip: string;
  exit: string;
  progress?: (view: RunningView) => string;
}

export interface TutorialOverlayProps {
  tour: Tour;
  /** Shown above the bubble text. */
  name: string;
  labels: TutorialLabels;
  /** The guide character, told whether it is speaking and holding a pause right now. */
  guide: (voice: GuideVoice) => ReactNode;
  /** Must be a stable object. */
  typing?: TypingOptions;
  padding?: number;
  side?: Side;
}

const MARGIN = 20;
const BRIDGE = 24;
const LEAVE_MS = 280;
const MOVE_EASING = "cubic-bezier(0.45, 0, 0.25, 1)";
const FADE_MS = 140;
const ARC = Array.from({ length: 9 }, (_, index) => index / 8);
const FALLBACK_STAGE: Size = { width: 580, height: 300 };

export function TutorialOverlay({ tour, ...props }: TutorialOverlayProps) {
  const view = useTour(tour);
  const running = view.status === "running";
  const [last, setLast] = useState<RunningView | null>(null);
  const [gone, setGone] = useState(true);

  if (running && last !== view) setLast(view);

  useEffect(() => {
    if (running) {
      setGone(false);
      return;
    }
    const timer = setTimeout(() => setGone(true), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [running]);

  const current = running ? view : last;
  if (!current || (!running && gone)) return null;
  return createPortal(
    <Scene tour={tour} view={current} leaving={!running} {...props} />,
    document.body,
  );
}

type SceneProps = Omit<TutorialOverlayProps, "tour"> & {
  tour: Tour;
  view: RunningView;
  leaving: boolean;
};

function Scene({
  tour,
  view,
  leaving,
  name,
  labels,
  guide,
  typing = DEFAULT_TYPING,
  padding = 8,
  side = "start",
}: SceneProps) {
  const { step } = view;
  const reduced = useReducedMotion();
  const viewport = useViewport();
  const stage = useRef<HTMLDivElement>(null);
  const figure = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLElement>(null);
  const stageSize = useSize(stage) ?? FALLBACK_STAGE;
  const edge: Edge = step.edge ?? "bottom";
  const target = view.ready && !leaving ? step.target : undefined;
  const measured = useTargetRects(
    target,
    edge === "bottom" ? stageSize.height + MARGIN : 0,
    padding,
  );
  const settled = view.ready && measured.target === target;
  const holes = useMemo(
    () => measured.rects.map((rect) => inflate(rect, padding, viewport)),
    [measured, padding, viewport],
  );
  const figures = useMemo(() => outlines(bridge(holes, BRIDGE)), [holes]);
  const border = useMemo(() => outlinePath(figures), [figures]);
  const shade = useMemo(() => shadePath(figures, viewport), [figures, viewport]);
  const corner = useCorner(
    { side: chooseSide(holes, viewport, stageSize, step.side ?? side, MARGIN, edge), edge },
    figure,
    bubble,
    reduced,
    settled,
  );
  const segments = useMemo(() => parseEmphasis(view.ready ? step.text : ""), [view.ready, step]);
  const text = useMemo(() => plainText(segments), [segments]);
  const typed = useTypewriter(text, !reduced, typing, corner.moving);
  const speaking = typed.typing;
  const paused = speaking && typed.paused;
  const character = useMemo(() => guide({ speaking, paused }), [guide, speaking, paused]);
  const interactive = step.interactive ?? view.waiting;

  return (
    <div className={styles.root} data-leaving={leaving || undefined} data-tutorial-overlay="">
      <svg
        className={styles.shade}
        width={viewport.width}
        height={viewport.height}
        aria-hidden="true"
      >
        <path d={shade} fillRule="evenodd" />
      </svg>
      {!interactive && <div className={styles.blocker} />}
      {border && (
        <>
          <svg
            key={step.id}
            className={styles.glow}
            width={viewport.width}
            height={viewport.height}
            aria-hidden="true"
          >
            <path d={border} />
          </svg>
          <svg
            className={styles.border}
            width={viewport.width}
            height={viewport.height}
            aria-hidden="true"
          >
            <path d={border} />
          </svg>
        </>
      )}
      <div
        ref={stage}
        className={styles.stage}
        data-side={corner.side}
        data-edge={corner.edge}
        data-moving={corner.moving || undefined}
        data-heading={corner.heading}
      >
        <div ref={figure} className={styles.guide}>
          <div className={styles.facing}>{character}</div>
        </div>
        <Bubble
          bubble={bubble}
          tour={tour}
          view={view}
          name={name}
          labels={labels}
          text={text}
          segments={segments}
          typed={typed}
        />
      </div>
    </div>
  );
}

type Corner = { side: Side; edge: Edge };

type Heading = "left" | "right";

/** The guide's trip: a short arc whose length follows the distance, facing where he goes. */
function travel(node: HTMLElement, from: DOMRect, to: DOMRect): Animation {
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const distance = Math.hypot(dx, dy);
  const lift = Math.abs(dx) > Math.abs(dy) ? Math.min(26, distance * 0.03) : 0;
  const frames = ARC.map((t) => ({
    offset: t,
    transform: `translate(${dx * (1 - t)}px, ${dy * (1 - t) - lift * 4 * t * (1 - t)}px)`,
  }));
  return node.animate(frames, {
    duration: Math.min(750, Math.max(450, 380 + distance * 0.22)),
    easing: MOVE_EASING,
  });
}

/** The bubble fades where it was; it shows again, by CSS, once the guide has arrived. */
function fade(node: HTMLElement, from: DOMRect, to: DOMRect): Animation {
  const transform = `translate(${from.left - to.left}px, ${from.top - to.top}px)`;
  return node.animate(
    [
      { transform, opacity: 1 },
      { transform, opacity: 0 },
    ],
    { duration: FADE_MS, easing: "ease-out" },
  );
}

/**
 * Keeps the stage in the wanted corner, once the step's highlights are measured so that it moves
 * only once and straight to the right place. When the corner changes the guide travels there from
 * where he was, measured before and after the change and moved with transforms only, so the
 * compositor animates it; the bubble waits for him.
 */
function useCorner(
  wanted: Corner,
  figure: RefObject<HTMLElement | null>,
  bubble: RefObject<HTMLElement | null>,
  reduced: boolean,
  settled: boolean,
): Corner & { moving: boolean; heading?: Heading } {
  const [shown, setShown] = useState(wanted);
  const [trip, setTrip] = useState<{ heading?: Heading } | null>(null);
  const pending = useRef<{ to: Corner; from: (DOMRect | undefined)[] } | null>(null);
  const running = useRef<Animation[]>([]);
  const { side, edge } = wanted;

  useLayoutEffect(() => {
    if (!settled || (side === shown.side && edge === shown.edge)) return;
    const to = { side, edge };
    pending.current = reduced
      ? null
      : { to, from: [figure, bubble].map((part) => part.current?.getBoundingClientRect()) };
    setShown(to);
  }, [settled, side, edge, shown, figure, bubble, reduced]);

  useLayoutEffect(() => {
    const move = pending.current;
    if (move?.to !== shown) return;
    pending.current = null;
    for (const animation of running.current) animation.cancel();
    running.current = [];
    const guide = figure.current;
    const [guideFrom, bubbleFrom] = move.from;
    if (!guide || !guideFrom || typeof guide.animate !== "function") {
      setTrip(null);
      return;
    }
    const guideTo = guide.getBoundingClientRect();
    const dx = guideTo.left - guideFrom.left;
    running.current.push(travel(guide, guideFrom, guideTo));
    const balloon = bubble.current;
    if (balloon && bubbleFrom)
      running.current.push(fade(balloon, bubbleFrom, balloon.getBoundingClientRect()));
    setTrip({ ...(Math.abs(dx) > 1 && { heading: dx > 0 ? "right" : "left" }) });
    let current = true;
    Promise.all(running.current.map((animation) => animation.finished)).then(
      () => current && setTrip(null),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [shown, figure, bubble]);

  return { ...shown, moving: trip !== null, ...(trip?.heading && { heading: trip.heading }) };
}

function Bubble({
  tour,
  view,
  name,
  labels,
  text,
  segments,
  typed,
  bubble,
}: {
  tour: Tour;
  view: RunningView;
  name: string;
  labels: TutorialLabels;
  text: string;
  segments: readonly Segment[];
  typed: Typewriter;
  bubble: RefObject<HTMLElement | null>;
}) {
  const { step, ready, waiting, last } = view;
  const primary = useRef<HTMLButtonElement>(null);
  const { typing, complete } = typed;

  useEffect(() => {
    const node = bubble.current;
    if (!node || !typing) return;
    node.addEventListener("click", complete);
    return () => node.removeEventListener("click", complete);
  }, [typing, complete, bubble]);

  useEffect(() => {
    if (ready && !waiting && step) primary.current?.focus({ preventScroll: true });
  }, [ready, waiting, step]);

  const unlessTyping = (run: () => void) => () => (typing ? complete() : run());

  return (
    <section ref={bubble} className={styles.bubble} aria-label={name}>
      <header className={styles.header}>
        <span className={styles.name}>{name}</span>
        {labels.progress && <span className={styles.progress}>{labels.progress(view)}</span>}
      </header>
      <p className={styles.text}>
        <span className={styles.readable}>{text}</span>
        <span aria-hidden="true">
          <Typed segments={segments} shown={typed.shown} />
        </span>
      </p>
      <footer className={styles.footer}>
        {step.closable !== false && (
          <button type="button" className={styles.ghost} onClick={() => tour.exit()}>
            {labels.exit}
          </button>
        )}
        <span className={styles.spacer} />
        {step.actions ? (
          step.actions.map((action, index) => (
            <button
              key={action.label}
              ref={index === 0 ? primary : undefined}
              type="button"
              className={action.primary ? styles.primary : styles.secondary}
              disabled={!ready}
              onClick={unlessTyping(() => void tour.act(action))}
            >
              {action.label}
            </button>
          ))
        ) : waiting ? (
          <button
            type="button"
            className={styles.secondary}
            disabled={!ready}
            onClick={() => void tour.skip()}
          >
            {labels.skip}
          </button>
        ) : (
          <button
            ref={primary}
            type="button"
            className={styles.primary}
            disabled={!ready}
            onClick={unlessTyping(() => tour.next())}
          >
            {last ? labels.finish : labels.next}
          </button>
        )}
      </footer>
    </section>
  );
}

/** The letters typed so far; the rest is already laid out but invisible, so lines never jump. */
function Typed({ segments, shown }: { segments: readonly Segment[]; shown: number }) {
  let offset = 0;
  return segments.map((segment) => {
    const start = offset;
    offset += segment.text.length;
    const visible = segment.text.slice(0, Math.max(0, shown - start));
    const content = (
      <>
        {visible}
        {visible.length < segment.text.length && (
          <span className={styles.unshown}>{segment.text.slice(visible.length)}</span>
        )}
      </>
    );
    return segment.strong ? (
      <strong key={start} className={styles.strong}>
        {content}
      </strong>
    ) : (
      <span key={start}>{content}</span>
    );
  });
}
