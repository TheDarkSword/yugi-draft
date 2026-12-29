import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import styles from "./ResizableColumns.module.css";

const GAP = 16;
const STEP = 16;
const BIG_STEP = 64;
const STORAGE = "layout:";

type Side = "left" | "right";
type Space = { width: number; height: number };
type Saved = { left?: number; right?: number };

export type ColumnBounds = { min: number; max: number; initial: number };

type Props = {
  /** Where the widths the user picks are remembered. */
  id: string;
  className?: string | undefined;
  left: ColumnBounds;
  right: ColumnBounds;
  centerMin: number;
  /** The right column's width until the user picks one. */
  autoRight?: (space: Space, left: number) => number;
  labels: Record<Side, string>;
  children: [ReactNode, ReactNode, ReactNode];
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function load(id: string): Saved {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE + id) ?? "{}") as Record<
      string,
      unknown
    >;
    const saved: Saved = {};
    if (typeof stored.left === "number") saved.left = stored.left;
    if (typeof stored.right === "number") saved.right = stored.right;
    return saved;
  } catch {
    return {};
  }
}

/** Three columns with a draggable divider on each side of the middle one. */
export function ResizableColumns({
  id,
  className,
  left,
  right,
  centerMin,
  autoRight,
  labels,
  children,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState<Space>({ width: 0, height: 0 });
  const [saved, setSaved] = useState<Saved>(() => load(id));
  const [active, setActive] = useState<Side | null>(null);
  const drag = useRef<{ side: Side; x: number; start: number; width: number } | null>(null);
  const bounds = { left, right };

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSpace({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const room = space.width - 2 * GAP - centerMin;
  const leftWanted = saved.left ?? left.initial;
  const rightWanted =
    saved.right ??
    (autoRight && space.width > 0
      ? autoRight(space, clamp(leftWanted, left.min, left.max))
      : right.initial);
  const widths = space.width === 0 ? { left: leftWanted, right: rightWanted } : fitted();
  /** When the window is too narrow for both, the right column gives way first. */
  function fitted() {
    const l = clamp(leftWanted, left.min, Math.min(left.max, room - right.min));
    return { left: l, right: clamp(rightWanted, right.min, Math.min(right.max, room - l)) };
  }
  const most = (side: Side) =>
    Math.max(
      bounds[side].min,
      Math.min(bounds[side].max, room - widths[side === "left" ? "right" : "left"]),
    );

  const remember = (next: Saved) => {
    setSaved(next);
    localStorage.setItem(STORAGE + id, JSON.stringify(next));
  };
  const choose = (side: Side, width: number) =>
    remember({ ...saved, [side]: Math.round(clamp(width, bounds[side].min, most(side))) });
  const reset = (side: Side) => {
    const { [side]: _, ...rest } = saved;
    remember(rest);
  };

  const handle = (side: Side) => ({
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { side, x: event.clientX, start: widths[side], width: widths[side] };
      document.body.dataset.resizing = "";
      setActive(side);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const current = drag.current;
      if (!current || current.side !== side) return;
      const moved = side === "left" ? event.clientX - current.x : current.x - event.clientX;
      current.width = clamp(current.start + moved, bounds[side].min, most(side));
      root.current?.style.setProperty(`--${side}`, `${current.width}px`);
    },
    onLostPointerCapture: () => {
      const current = drag.current;
      drag.current = null;
      delete document.body.dataset.resizing;
      setActive(null);
      if (current && current.width !== current.start) choose(side, current.width);
    },
    onDoubleClick: () => reset(side),
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? BIG_STEP : STEP;
      const grow = side === "left" ? 1 : -1;
      const change: Record<string, number> = {
        ArrowLeft: -step * grow,
        ArrowRight: step * grow,
        Home: bounds[side].min - widths[side],
        End: most(side) - widths[side],
      };
      const delta = change[event.key];
      if (delta === undefined) return;
      event.preventDefault();
      choose(side, widths[side] + delta);
    },
  });

  const separator = (side: Side) => (
    // biome-ignore lint/a11y/useSemanticElements: a focusable splitter is a widget, which <hr> cannot be
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={labels[side]}
      aria-valuenow={Math.round(widths[side])}
      aria-valuemin={bounds[side].min}
      aria-valuemax={Math.round(most(side))}
      tabIndex={0}
      className={styles.handle}
      data-resize={side}
      data-active={active === side}
      {...handle(side)}
    />
  );

  const style = { "--left": `${widths.left}px`, "--right": `${widths.right}px` } as CSSProperties;
  return (
    <div ref={root} className={[styles.columns, className].filter(Boolean).join(" ")} style={style}>
      {children[0]}
      {separator("left")}
      {children[1]}
      {separator("right")}
      {children[2]}
    </div>
  );
}
