import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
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
const SWITCH_MS = 180;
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
  const stageSize = useSize(stage) ?? FALLBACK_STAGE;
  const edge: Edge = step.edge ?? "bottom";
  const targets = useTargetRects(
    view.ready && !leaving ? step.target : undefined,
    edge === "bottom" ? stageSize.height + MARGIN : 0,
  );
  const holes = useMemo(
    () => targets.map((rect) => inflate(rect, padding, viewport)),
    [targets, padding, viewport],
  );
  const figures = useMemo(() => outlines(bridge(holes, BRIDGE)), [holes]);
  const border = useMemo(() => outlinePath(figures), [figures]);
  const shade = useMemo(() => shadePath(figures, viewport), [figures, viewport]);
  const corner = usePlacement(
    { side: chooseSide(holes, viewport, stageSize, step.side ?? side, MARGIN, edge), edge },
    reduced,
  );
  const segments = useMemo(() => parseEmphasis(view.ready ? step.text : ""), [view.ready, step]);
  const text = useMemo(() => plainText(segments), [segments]);
  const typed = useTypewriter(text, !reduced, typing);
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
        data-switching={corner.switching || undefined}
      >
        <div className={styles.guide}>{character}</div>
        <Bubble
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

function usePlacement(wanted: Corner, reduced: boolean): Corner & { switching: boolean } {
  const [shown, setShown] = useState(wanted);
  const same = wanted.side === shown.side && wanted.edge === shown.edge;
  useEffect(() => {
    if (same) return;
    const timer = setTimeout(() => setShown(wanted), reduced ? 0 : SWITCH_MS);
    return () => clearTimeout(timer);
  }, [same, wanted, reduced]);
  return { ...shown, switching: !same };
}

function Bubble({
  tour,
  view,
  name,
  labels,
  text,
  segments,
  typed,
}: {
  tour: Tour;
  view: RunningView;
  name: string;
  labels: TutorialLabels;
  text: string;
  segments: readonly Segment[];
  typed: Typewriter;
}) {
  const { step, ready, waiting, last } = view;
  const bubble = useRef<HTMLElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const { typing, complete } = typed;

  useEffect(() => {
    const node = bubble.current;
    if (!node || !typing) return;
    node.addEventListener("click", complete);
    return () => node.removeEventListener("click", complete);
  }, [typing, complete]);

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
            onClick={() => tour.next()}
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
