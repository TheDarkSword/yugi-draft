import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { useReducedMotion } from "tauri-plugin-tutorial/react";
import styles from "./Vael.module.css";

type Props = { speaking: boolean; paused: boolean };
type Box = readonly [x: number, y: number, width: number, height: number];
type Point = readonly [x: number, y: number];

const WIDTH = 300;
const HEIGHT = 460;
const BLINK: Keyframe[] = [
  { transform: "scaleY(1)" },
  { transform: "scaleY(0.12)" },
  { transform: "scaleY(1)" },
];
const BLINK_TIMING: KeyframeAnimationOptions = { duration: 180, easing: "ease-in-out" };

const percent = (value: number) => `${+(value * 100).toFixed(4)}%`;

function place([x, y, width, height]: Box, origin?: Point): CSSProperties {
  return {
    left: percent(x / WIDTH),
    top: percent(y / HEIGHT),
    width: percent(width / WIDTH),
    height: percent(height / HEIGHT),
    ...(origin && {
      transformOrigin: `${percent((origin[0] - x) / width)} ${percent((origin[1] - y) / height)}`,
    }),
  };
}

/**
 * Every moving part is its own element, so the browser paints it once and the compositor moves it
 * on the GPU: animating costs no repaint at all.
 */
function layer(className: string | undefined, box: Box, children: ReactNode, origin?: Point) {
  return (
    <svg
      className={className ? `${styles.layer} ${className}` : styles.layer}
      viewBox={box.join(" ")}
      style={place(box, origin)}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const DEFS = (
  <svg className={styles.defs} aria-hidden="true">
    <defs>
      <radialGradient id="vael-aura" cx="50%" cy="48%" r="50%">
        <stop offset="0" stopColor="#3fc8f2" stopOpacity="0.28" />
        <stop offset="0.55" stopColor="#3fc8f2" stopOpacity="0.08" />
        <stop offset="1" stopColor="#3fc8f2" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="vael-armor" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#3a5182" />
        <stop offset="0.45" stopColor="#22345a" />
        <stop offset="1" stopColor="#121c34" />
      </linearGradient>
      <linearGradient id="vael-armorLight" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5470a8" />
        <stop offset="1" stopColor="#22345a" />
      </linearGradient>
      <linearGradient id="vael-armorDark" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1d2b4c" />
        <stop offset="1" stopColor="#0e1628" />
      </linearGradient>
      <linearGradient id="vael-cape" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#16264a" />
        <stop offset="1" stopColor="#080e1d" />
      </linearGradient>
      <linearGradient id="vael-shield" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#2c4170" />
        <stop offset="1" stopColor="#101a31" />
      </linearGradient>
      <linearGradient id="vael-blade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#9fb3d6" />
        <stop offset="0.5" stopColor="#e6eefb" />
        <stop offset="1" stopColor="#7d93bb" />
      </linearGradient>
      <filter id="vael-glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="2.2" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  </svg>
);

const AURA = layer(
  styles.aura,
  [24, 64, 252, 372],
  <ellipse cx="150" cy="250" rx="126" ry="186" fill="url(#vael-aura)" />,
  [150, 250],
);

const SHADOW = layer(
  undefined,
  [68, 426, 164, 22],
  <ellipse cx="150" cy="437" rx="80" ry="9" fill="#000" opacity="0.45" />,
);

const CAPE_PATH =
  "M112 262 C100 320 94 380 88 424 C108 432 130 426 150 431 C170 426 192 433 212 424 C206 380 200 320 188 262";

const CAPE = layer(
  styles.cape,
  [86, 260, 128, 174],
  <>
    <path d={`${CAPE_PATH} Z`} fill="url(#vael-cape)" />
    <path d={CAPE_PATH} fill="none" stroke="#3fc8f2" strokeOpacity="0.35" strokeWidth="1.2" />
  </>,
  [150, 262],
);

const TORSO = layer(
  undefined,
  [80, 252, 140, 184],
  <>
    <g stroke="#08101e" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M118 338 L146 338 L144 404 L120 404 Z" fill="url(#vael-armor)" />
      <path d="M154 338 L182 338 L180 404 L156 404 Z" fill="url(#vael-armor)" />
      <path
        d="M110 398 Q110 388 122 388 L146 388 L148 424 Q148 432 140 432 L104 432 Q98 432 100 424 Z"
        fill="#1a2644"
      />
      <path
        d="M190 398 Q190 388 178 388 L154 388 L152 424 Q152 432 160 432 L196 432 Q202 432 200 424 Z"
        fill="#1a2644"
      />
      <path d="M108 262 Q150 250 192 262 L194 330 Q150 348 106 330 Z" fill="url(#vael-armor)" />
      <rect x="108" y="322" width="84" height="10" rx="3" fill="#0e1628" />
      <path
        d="M96 262 Q80 270 84 292 Q100 300 114 290 Q116 270 108 262 Z"
        fill="url(#vael-armorLight)"
      />
      <path
        d="M204 262 Q220 270 216 292 Q200 300 186 290 Q184 270 192 262 Z"
        fill="url(#vael-armorLight)"
      />
      <path d="M190 284 L206 290 L212 318 L198 322 Z" fill="url(#vael-armorDark)" />
    </g>
    <g fill="none" stroke="#7fd8f7" strokeOpacity="0.38" strokeWidth="1.3" strokeLinecap="round">
      <path d="M190.6 266 L192.5 327" />
      <path d="M206 264 Q218 272 215 290" />
      <path d="M180 342 L178 402" />
    </g>
  </>,
);

const VEINS = layer(
  styles.veins,
  [110, 280, 80, 126],
  <g fill="none" stroke="#3fc8f2" strokeWidth="1.6" strokeLinecap="round" filter="url(#vael-glow)">
    <path d="M140 290 Q126 296 120 312 M160 290 Q174 296 180 312" />
    <path d="M132 360 L132 396 M168 360 L168 396" />
  </g>,
);

const SWORD_TURN = "rotate(16 212 320)";
const BLADE: readonly Point[] = [
  [205, 312],
  [219, 312],
  [218, 222],
  [212, 204],
  [206, 222],
];
const BLADE_BOX: Box = [205, 204, 14, 108];

const GEAR = layer(
  undefined,
  [135, 204, 113, 134],
  <>
    <rect
      x="140"
      y="276"
      width="20"
      height="26"
      rx="3"
      fill="#0a1222"
      stroke="#3fc8f2"
      strokeWidth="2"
    />
    <path d="M150 281 L156 289 L150 297 L144 289 Z" fill="#7fe6ff" filter="url(#vael-glow)" />
    <path d="M150 320 L156 327 L150 334 L144 327 Z" fill="#3fc8f2" />
    <path
      transform={SWORD_TURN}
      d={`M${BLADE.join(" L")} Z`}
      fill="url(#vael-blade)"
      stroke="#0a1222"
      strokeWidth="1"
    />
  </>,
);

const SHINE = (
  <div
    className={styles.blade}
    style={{
      ...place(BLADE_BOX, [212, 320]),
      clipPath: `polygon(${BLADE.map(
        ([x, y]) =>
          `${percent((x - BLADE_BOX[0]) / BLADE_BOX[2])} ${percent((y - BLADE_BOX[1]) / BLADE_BOX[3])}`,
      ).join(", ")})`,
    }}
  >
    <div className={styles.shine} />
  </div>
);

const ARMS = layer(
  undefined,
  [52, 218, 196, 158],
  <>
    <g transform={SWORD_TURN}>
      <path d="M212 304 L212 226" stroke="#3fc8f2" strokeWidth="1.3" filter="url(#vael-glow)" />
      <path
        d="M198 312 L226 312 L224 319 L200 319 Z"
        fill="#24375e"
        stroke="#08101e"
        strokeWidth="1.2"
      />
      <rect x="209" y="319" width="6" height="16" fill="#0e1628" />
      <circle cx="212" cy="338" r="4" fill="url(#vael-armorLight)" stroke="#08101e" />
      <path
        d="M204 326 Q202 318 210 318 L218 320 Q222 326 218 332 L206 332 Q203 330 204 326 Z"
        fill="url(#vael-armorDark)"
        stroke="#08101e"
        strokeWidth="1.3"
      />
    </g>
    <path
      d="M56 288 Q84 280 112 288 L109 332 Q100 358 84 372 Q68 358 59 332 Z"
      fill="url(#vael-shield)"
      stroke="#08101e"
      strokeWidth="2"
    />
    <path
      d="M63 294 Q84 287 105 294 L103 330 Q96 350 84 362 Q72 350 65 330 Z"
      fill="none"
      stroke="#3fc8f2"
      strokeOpacity="0.55"
      strokeWidth="1.4"
    />
    <rect
      x="75"
      y="306"
      width="18"
      height="24"
      rx="3"
      fill="#0a1222"
      stroke="#3fc8f2"
      strokeWidth="1.8"
    />
    <path d="M84 311 L89 318 L84 325 L79 318 Z" fill="#7fe6ff" filter="url(#vael-glow)" />
  </>,
);

const HELMET = layer(
  undefined,
  [68, 86, 164, 174],
  <>
    <path
      d="M70 196 Q70 104 150 96 Q230 104 230 196 L222 240 Q150 274 78 240 Z"
      fill="url(#vael-armor)"
      stroke="#08101e"
      strokeWidth="2"
    />
    <path
      d="M92 140 Q108 112 140 104 L138 120 Q112 128 100 152 Z"
      fill="#ffffff"
      fillOpacity="0.09"
    />
    <path
      d="M143 92 Q150 84 157 92 L160 150 L140 150 Z"
      fill="url(#vael-armorLight)"
      stroke="#08101e"
      strokeWidth="1.4"
    />
    <path
      d="M196.2 111.9 Q230 136.2 230 196 L222.4 238"
      fill="none"
      stroke="#7fd8f7"
      strokeOpacity="0.38"
      strokeWidth="1.6"
    />
    <path d="M92 176 L208 176 L202 230 Q150 256 98 230 Z" fill="#0a1222" />
    <path d="M100 168 L200 168" stroke="#3fc8f2" strokeOpacity="0.5" strokeWidth="1.4" />
  </>,
);

const EYES = layer(
  styles.eyes,
  [102, 180, 96, 50],
  <>
    <ellipse cx="124" cy="205" rx="14" ry="17" fill="#9ff0ff" filter="url(#vael-glow)" />
    <ellipse cx="176" cy="205" rx="14" ry="17" fill="#9ff0ff" filter="url(#vael-glow)" />
    <circle cx="129" cy="197" r="4" fill="#ffffff" />
    <circle cx="181" cy="197" r="4" fill="#ffffff" />
  </>,
  [150, 205],
);

const BODY = (
  <>
    {TORSO}
    {VEINS}
    {GEAR}
    {SHINE}
    {ARMS}
  </>
);

const HEAD = (
  <>
    {HELMET}
    {EYES}
  </>
);

/** The tutorial guide: an original knight, always gently alive, nodding while he speaks. */
export function Vael({ speaking, paused }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();

  useEffect(() => {
    const eyes = root.current?.querySelector(`.${styles.eyes}`);
    if (still || !eyes) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(
        () => {
          eyes.animate(BLINK, BLINK_TIMING);
          next();
        },
        3500 + Math.random() * 3000,
      );
    };
    next();
    return () => clearTimeout(timer);
  }, [still]);

  return (
    <div ref={root} className={styles.vael} aria-hidden="true">
      {DEFS}
      {AURA}
      {SHADOW}
      {CAPE}
      <div className={styles.breath}>
        {BODY}
        <div
          className={styles.head}
          data-speaking={speaking || undefined}
          data-paused={paused || undefined}
        >
          {HEAD}
        </div>
      </div>
    </div>
  );
}
