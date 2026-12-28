import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t, LOCALE } from "../lib/i18n";

export type MascotMood =
  | "idle" | "happy" | "scrub" | "sleepy" | "worried" | "wave" | "proud"
  | "glad" | "bored" | "grumpy" | "angry" | "wink" | "cover" | "peek"
  | "jump" | "sad" | "peekLedge" | "love"
  | "hi" | "yay" | "hello" | "nice" | "hehe" | "sign" | "cool" | "oh" | "letsgo" | "sparkle";

const BODY = "#ffc94d";
const BODY_SHADE = "#f0b232";
const BODY_EDGE = "#f5b93a"; // BODY under the .7 shade strip on the right edge, so the right arm blends in
const PORE = "#e3a21f";
const SCRUB = "#0e7c7b";
const SCRUB_LIGHT = "#2bb3a8";
const SCRUB_DARK = "#0a5e5d";
const INK = "#0f1b24";
const CHEEK = "#f28c6b";
const HEART_PINK = "#f2708a";
const SPARK = "#f7c21b";
const ZZ = "#4aa8d8";
const HEART = "M0 4 C-7 -1 -5.5 -8 0 -4.5 C5.5 -8 7 -1 0 4 Z";
const STAR = "M0 -5 C.6 -1 1 -.6 5 0 C1 .6 .6 1 0 5 C-.6 1 -1 .6 -5 0 C-1 -.6 -.6 -1 0 -5 Z";
const MIRROR = "translate(120 0) scale(-1 1)";

type Look = { x: number; y: number };
const CENTER: Look = { x: 0, y: 0 };

const BUBBLES = [
  { cx: 18, cy: 40, r: 4, delay: 0 },
  { cx: 104, cy: 34, r: 5, delay: 0.7 },
  { cx: 12, cy: 70, r: 3, delay: 1.3 },
  { cx: 108, cy: 64, r: 3.5, delay: 0.35 },
  { cx: 30, cy: 22, r: 2.5, delay: 1.8 },
  { cx: 92, cy: 16, r: 3, delay: 1.1 },
];

const pct = (u: number) => `${(u / 120) * 100}%`;

function EyesSvg({ mood }: { mood: MascotMood }) {
  if (mood === "cool") return null;
  if (mood === "yay" || mood === "hehe") {
    return (
      <g stroke={INK} strokeWidth="2.5" strokeLinecap="round" fill="none">
        <path d="M43.5 69.5 Q48 63.8 52.5 69.5" />
        <path d="M67.5 69.5 Q72 63.8 76.5 69.5" />
      </g>
    );
  }
  if (mood === "nice") {
    return (
      <g>
        <path d="M43.5 69 Q47.2 64.6 52 67.4" stroke={INK} strokeWidth="2.5" strokeLinecap="round" fill="none" />
        <ellipse cx="72" cy="68" rx="4.4" ry="5.6" fill={INK} />
        <circle cx="73.6" cy="65.9" r="1.5" fill="#fff" />
      </g>
    );
  }
  if (mood === "letsgo") {
    return (
      <g>
        <ellipse cx="48" cy="68.4" rx="4.2" ry="4.8" fill={INK} />
        <ellipse cx="72" cy="68.4" rx="4.2" ry="4.8" fill={INK} />
        <path d="M42 56 L55 56 L55 66.2 L42 62.6 Z M78 56 L65 56 L65 66.2 L78 62.6 Z" fill={BODY} />
        <path d="M42.6 62 L54.4 65.6 M77.4 62 L65.6 65.6" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="49.2" cy="68" r="1.3" fill="#fff" />
        <circle cx="73.2" cy="68" r="1.3" fill="#fff" />
      </g>
    );
  }
  if (mood === "sleepy") {
    return (
      <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M43.5 67.5 Q48 71.4 52.5 67.5" />
        <path d="M67.5 67.5 Q72 71.4 76.5 67.5" />
      </g>
    );
  }
  if (mood === "scrub" || mood === "happy" || mood === "proud") {
    return (
      <g stroke={INK} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M43 70 L48 65 L53 70" />
        <path d="M67 70 L72 65 L77 70" />
      </g>
    );
  }
  if (mood === "bored") {
    return (
      <g>
        <path d="M43.6 66 A4.4 4.6 0 0 0 52.4 66 Z" fill={INK} />
        <path d="M67.6 66 A4.4 4.6 0 0 0 76.4 66 Z" fill={INK} />
        <g stroke={INK} strokeWidth="2.2" strokeLinecap="round"><path d="M42.5 66 L53.5 66" /><path d="M66.5 66 L77.5 66" /></g>
      </g>
    );
  }
  if (mood === "sad") {
    return (
      <g>
        <ellipse cx="48" cy="69" rx="4.8" ry="5.6" fill={INK} />
        <ellipse cx="72" cy="69" rx="4.8" ry="5.6" fill={INK} />
        <circle cx="49.8" cy="66.8" r="1.9" fill="#fff" /><circle cx="73.8" cy="66.8" r="1.9" fill="#fff" />
        <circle cx="46.4" cy="71.4" r="0.9" fill="#fff" /><circle cx="70.4" cy="71.4" r="0.9" fill="#fff" />
      </g>
    );
  }
  if (mood === "wink") {
    return (
      <g>
        <ellipse cx="48" cy="68" rx="4.4" ry="5.6" fill={INK} />
        <circle cx="49.6" cy="65.9" r="1.5" fill="#fff" />
        <path d="M67 70 L72 65 L77 70" stroke={INK} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </g>
    );
  }
  return (
    <g>
      <ellipse cx="48" cy="68" rx="4.4" ry="5.6" fill={INK} />
      <ellipse cx="72" cy="68" rx="4.4" ry="5.6" fill={INK} />
      <circle cx="49.6" cy="65.9" r="1.5" fill="#fff" />
      <circle cx="73.6" cy="65.9" r="1.5" fill="#fff" />
    </g>
  );
}

function Mouth({ mood }: { mood: MascotMood }) {
  switch (mood) {
    case "happy":
    case "wave":
    case "proud":
    case "glad":
    case "wink":
    case "cover":
    case "peek":
    case "peekLedge":
    case "hi":
    case "nice":
    case "hehe":
    case "sign":
    case "letsgo":
      return (
        <g>
          <path d="M52.5 77 Q60 89 67.5 77 Z" fill={INK} />
          <path d="M56.8 81.6 Q60 80 63.2 81.6 Q60 83.5 56.8 81.6 Z" fill="#b8566a" />
        </g>
      );
    case "bored":
      return <path d="M55 81 L65 81" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />;
    case "grumpy":
      return <path d="M54.5 82.5 Q60 79.5 65.5 82.5" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
    case "angry":
      return <path d="M53 85 Q60 77.5 67 85" stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none" />;
    case "worried":
      return <path d="M54 83 Q60 78 66 83" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
    case "jump":
    case "yay":
    case "hello":
      return (
        <g>
          <path d="M51.5 76.5 Q60 91 68.5 76.5 Z" fill={INK} />
          <path d="M55.4 84.2 Q60 88.6 64.6 84.2 Q60 81.8 55.4 84.2 Z" fill={CHEEK} />
        </g>
      );
    case "sad":
      return <path d="M55.8 83 Q60 79.4 64.2 83" stroke={INK} strokeWidth="2.4" strokeLinecap="round" fill="none" />;
    case "oh":
      return (
        <g>
          <ellipse cx="60" cy="81" rx="2.9" ry="3.7" fill={INK} />
          <ellipse cx="60" cy="83" rx="1.7" ry="1.2" fill={CHEEK} />
        </g>
      );
    case "sleepy":
    case "love":
    case "cool":
    case "sparkle":
      return (
        <g>
          <path d="M55.5 78 Q60 85 64.5 78 Z" fill={INK} />
          <path d="M57.6 81.8 Q60 83.8 62.4 81.8 Q60 80.8 57.6 81.8 Z" fill={CHEEK} />
        </g>
      );
    default:
      return <path d="M54 78 Q60 84.5 66 78" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
  }
}

const LAYER = { className: "msc__layer", viewBox: "0 0 120 120", "aria-hidden": true } as const;

function Palm() {
  return (
    <>
      <path d="M-6.6 1 C-6.6 -5 -3.8 -8.4 0 -8.4 C3.8 -8.4 6.6 -5 6.6 1 C6.6 5.2 3.8 7.4 0 7.4 C-3.8 7.4 -6.6 5.2 -6.6 1 Z"
        fill={BODY} stroke={PORE} strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M-5.9 4 C-4.6 6.5 -2.4 7.4 0 7.4 C2.4 7.4 4.6 6.5 5.9 4" stroke={BODY_SHADE} strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </>
  );
}

const HAND = { fill: BODY, stroke: PORE, strokeWidth: 0.8, strokeLinejoin: "round" } as const;
const CREASE = { stroke: BODY_SHADE, strokeWidth: 1.4, fill: "none", strokeLinecap: "round" } as const;
const LINE = { stroke: PORE, strokeWidth: 0.8, fill: "none", strokeLinecap: "round" } as const;

function SideHand() {
  return (
    <>
      <path d="M-5.4 .3 C-5.4 -3.2 -3 -5.1 0 -5.1 C3 -5.1 5.4 -3.2 5.4 .3 C5.4 3.5 3 5.3 0 5.3 C-3 5.3 -5.4 3.5 -5.4 .3 Z" {...HAND} />
      <path d="M-4.6 2.8 C-3.6 4.6 -1.9 5.3 0 5.3 C1.9 5.3 3.6 4.6 4.6 2.8" {...CREASE} />
    </>
  );
}

function Fist({ arm = false }: { arm?: boolean }) {
  return (
    <>
      <path d="M-7.6 .4 C-7.6 -3.6 -5.6 -5.8 -3.4 -6 C-3 -8.4 -.2 -9.2 1.4 -7.6 C2 -7 2.2 -6.4 2 -5.8 C5.2 -5.8 7.6 -3.4 7.6 .4 C7.6 4.4 4.4 6.8 0 6.8 C-4.4 6.8 -7.6 4.4 -7.6 .4 Z" {...HAND} />
      <path d="M2 -5.8 C1.8 -4.4 .8 -3.6 -.6 -3.5" {...LINE} />
      <path d="M-6.9 3.4 C-5.6 5.9 -2.9 6.8 0 6.8 C2.9 6.8 5.6 5.9 6.9 3.4" {...CREASE} />
      {arm && <path d="M-7.2 3.4 Q-8.4 6 -10.8 6.6" {...LINE} strokeWidth="1" />}
    </>
  );
}

function Mitt() {
  return (
    <>
      <path d="M-1 7.6 C-5.4 7.6 -7.6 4.2 -7.4 0 C-7.2 -4.6 -4.2 -7.4 -.4 -7.2 C1.4 -7.1 2.7 -6.2 3.3 -4.6 C3.5 -8.4 8.6 -9.8 9.5 -6.2 C10.1 -3.8 8.7 -1.6 6.6 -.6 C7.4 1.8 6.8 5.4 4.2 6.9 C2.8 7.6 1 7.7 -1 7.6 Z" {...HAND} />
      <path d="M-6.9 3.8 C-5.8 6.6 -3.6 7.6 -1 7.6 C1 7.7 2.8 7.6 4.2 6.9" {...CREASE} />
    </>
  );
}

function KnuckleFist() {
  return (
    <g transform="scale(.95)">
      <path d="M0 7 C-4.5 7 -7 4 -7 0 C-7 -4 -4.5 -6.8 -1 -6.8 C1.5 -7.6 4.4 -7 5.2 -4.8 C7.4 -4.4 7.6 -1.4 5.6 -1 C7.8 -.8 7.8 2.8 5.4 2.8 C7.2 3.4 6.4 6.6 3.4 6.2 C2.4 6.9 1.2 7 0 7 Z" {...HAND} />
      <path d="M5.2 -4.8 C4.6 -3.6 3.4 -3 2 -3.2" {...LINE} />
      <path d="M-6.4 3.6 C-5 6 -2.6 7 0 7 C1.4 7 2.6 6.8 3.4 6.2" {...CREASE} />
    </g>
  );
}

function FarHand({ at }: { at: string }) {
  return <g transform={MIRROR}><g transform={at}><SideHand /></g></g>;
}

function Dashes({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={SPARK} strokeWidth="2.6" strokeLinecap="round">
      <path d="M0 0 l-5 -6" /><path d="M-4 4 l-8 -2" /><path d="M5 -2 l-1 -8" />
    </g>
  );
}

function Grip() {
  const tips = "C8 4.2 5.8 5.4 4 4.4 C3 5.8 1 6 0 4.8 C-1 6 -3 5.8 -4 4.4 C-5.8 5.4 -8 4.2 -8 1.6";
  return (
    <>
      <path d={"M-8 1.6 C-8.4 -3.6 -4.6 -6.6 0 -6.6 C4.6 -6.6 8.4 -3.6 8 1.6 " + tips + " Z"} {...HAND} />
      <path d={"M8 1.6 " + tips} {...CREASE} strokeLinejoin="round" />
    </>
  );
}

function Pair({ at, children }: { at: string; children: ReactNode }) {
  return (
    <>
      <g transform={at}>{children}</g>
      <g transform={MIRROR}><g transform={at}>{children}</g></g>
    </>
  );
}

// Extras outside the body: hidden at rest, they pop in once around the peak of the pose's move.
function Fx({ x, y, up, delay, children }: { x: number; y: number; up?: boolean; delay?: number; children: ReactNode }) {
  return (
    <span className={"msc__fx" + (up ? " msc__fx--up" : "")}
      style={{ transformOrigin: `${pct(x)} ${pct(y)}`, animationDelay: delay ? `${delay}s` : undefined }}>
      <svg {...LAYER}>{children}</svg>
    </span>
  );
}

// Every moving part is an HTML layer animated by CSS transform/opacity only, so
// the browser runs the loops on the compositor with no per-frame main-thread work.
export default function Mascot({ mood = "idle", size = 96, look = CENTER, label, className, style, shadow = true }: {
  mood?: MascotMood;
  size?: number;
  look?: Look;
  label?: string;
  className?: string;
  style?: CSSProperties;
  shadow?: boolean;
}) {
  const blinks = mood === "idle" || mood === "wave" || mood === "worried" || mood === "glad" || mood === "bored"
    || mood === "grumpy" || mood === "angry" || mood === "peek" || mood === "jump" || mood === "sad"
    || mood === "love" || mood === "peekLedge" || mood === "hi" || mood === "hello" || mood === "sign"
    || mood === "oh" || mood === "sparkle";
  const bubbleCount = mood === "scrub" ? 6 : mood === "happy" ? 5 : mood === "idle" || mood === "wave" ? 2 : 0;
  const covering = mood === "cover" || mood === "peek";
  const posed = mood === "jump" || mood === "sad" || mood === "love" || mood === "sleepy" || mood === "peekLedge"
    || mood === "hi" || mood === "yay" || mood === "hello" || mood === "nice" || mood === "hehe" || mood === "sign"
    || mood === "cool" || mood === "oh" || mood === "letsgo" || mood === "sparkle";
  const ledge = mood === "peekLedge";
  const grin = mood === "glad";
  const lean: CSSProperties | undefined = blinks && (look.x || look.y) ? {
    translate: `${look.x * 2.5}% ${look.y * 1.5}%`,
    rotate: `${look.x * 4}deg`,
    scale: `${1 + look.y * 0.018} ${1 - look.y * 0.03}`,
  } : undefined;

  const body = (
      <span className="msc__body" style={lean}>
        {!posed && (
          <>
            <span className="msc__larm">
              <svg {...LAYER}>
                <rect x="19.5" y="68" width="10" height="21" rx="5" fill={BODY} transform={mood === "proud" ? "rotate(150 24.5 72)" : "rotate(28 24.5 72)"} />
              </svg>
            </span>
            <span className="msc__arm">
              <svg {...LAYER}><rect x="90.5" y="68" width="10" height="21" rx="5" fill={BODY_EDGE} /></svg>
            </span>
          </>
        )}
        {mood === "jump" && (
          <svg {...LAYER}>
            <ellipse rx="5.2" ry="3.4" {...HAND} transform="translate(45 104) rotate(8)" />
            <ellipse rx="5.2" ry="3.4" {...HAND} transform="translate(77 104) rotate(-8)" />
          </svg>
        )}
        <svg {...LAYER}>
          <path d="M22 50 C22 39 30 34 41 34 L80 34 C91 34 98 39 98 50 L98.5 88 C98.5 98 91 104 80 104 L40 104 C29 104 21.5 98 21.5 88 Z" fill={BODY} />
          <path d="M98 50 L98.5 88 C98.5 98 91 104 80 104 L40 104 C31 104 24.5 100 22.5 93 C30 97 40 98 52 98 L78 98 C88 98 93 93 93 84 L93 48 Z" fill={BODY_SHADE} opacity="0.7" />
          <g fill={PORE} opacity="0.6">
            <circle cx="32" cy="62" r="3" /><circle cx="88" cy="60" r="2.5" />
            <circle cx="34" cy="90" r="2.4" /><circle cx="84" cy="92" r="3" />
            <circle cx="61" cy="97" r="1.8" /><circle cx="91" cy="77" r="1.7" />
            <circle cx="28.5" cy="77" r="1.6" /><circle cx="44" cy="96" r="1.4" />
          </g>
          <path d="M21 46 C21 33 30 27 43 27 L77 27 C90 27 99 33 99 46 L99 53 C80 58 40 58 21 53 Z" fill={SCRUB} />
          <g stroke={SCRUB_DARK} strokeWidth="1.6" strokeLinecap="round" opacity="0.7">
            <path d="M34 42 l3 -3" /><path d="M46 45 l3 -3" /><path d="M58 41 l3 -3" />
            <path d="M70 45 l3 -3" /><path d="M82 41 l3 -3" /><path d="M40 50 l3 -3" /><path d="M76 50 l3 -3" />
          </g>
          <ellipse cx="39" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity={mood === "angry" ? 0.85 : 0.45} />
          <ellipse cx="81" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity={mood === "angry" ? 0.85 : 0.45} />
          {!grin && <Mouth mood={mood} />}
          {mood === "grumpy" && (
            <g stroke={INK} strokeWidth="2.2" strokeLinecap="round">
              <path d="M42.5 59.5 L53 61.5" />
              <path d="M77.5 59.5 L67 61.5" />
            </g>
          )}
          {mood === "angry" && (
            <g stroke={INK} strokeWidth="2.8" strokeLinecap="round">
              <path d="M41.5 57 L53.5 62" />
              <path d="M78.5 57 L66.5 62" />
            </g>
          )}
          {mood === "worried" && (
            <>
              <g stroke={INK} strokeWidth="2.2" strokeLinecap="round">
                <path d="M42 58 L52 60.5" />
                <path d="M78 58 L68 60.5" />
              </g>
              <path d="M92 56 C92 56 88 61.5 88 64 C88 66.2 89.8 68 92 68 C94.2 68 96 66.2 96 64 C96 61.5 92 56 92 56 Z" fill={SCRUB_LIGHT} opacity="0.9" />
            </>
          )}
          {mood === "jump" && <Pair at="translate(20.5 60) rotate(-24) scale(.92)"><Palm /></Pair>}
          {mood === "sad" && (
            <>
              <path d="M42.4 61.6 Q46.6 59.2 51.2 57.8 M77.6 61.6 Q73.4 59.2 68.8 57.8" stroke={INK} strokeWidth="2.2" fill="none" strokeLinecap="round" />
              <Pair at="translate(54 95) rotate(-8)"><Fist arm /></Pair>
            </>
          )}
          {mood === "love" && (
            <>
              <path d={HEART} fill={HEART_PINK} transform="translate(60 96.5) scale(2.8)" />
              <path d="M49.4 86.6 q1.6 -3 5 -2.6" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.3" fill="none" strokeLinecap="round" />
              <Pair at="">
                <g transform="translate(45.6 95) rotate(62)"><Fist /></g>
                <path d="M38.9 99.4 Q35.5 101.6 31.6 101" {...LINE} strokeWidth="1" />
              </Pair>
            </>
          )}
          {mood === "hi" && <Pair at="translate(22.5 88)"><SideHand /></Pair>}
          {mood === "yay" && (
            <>
              <g transform="translate(25 82)"><KnuckleFist /></g>
              <g transform={MIRROR}><g transform="translate(25 84)"><KnuckleFist /></g></g>
            </>
          )}
          {mood === "hello" && <FarHand at="translate(22.5 88)" />}
          {(mood === "nice" || mood === "letsgo") && (
            <>
              <g transform="translate(17 66) rotate(-6) scale(1.2)"><Mitt /></g>
              <FarHand at="translate(22.5 91)" />
            </>
          )}
          {mood === "hehe" && <Pair at="translate(52.4 93)"><Fist arm /></Pair>}
          {(mood === "sign" || mood === "sparkle") && <FarHand at="translate(22.5 91)" />}
          {mood === "cool" && (
            <>
              <g fill="#1b2229">
                <path d="M39 61 L56 61 Q57 61 56.6 62.6 L55 69 Q54 72 50.6 72 L44.6 72 Q41 72 40 69 L38.4 62.6 Q38 61 39 61 Z" />
                <path d="M81 61 L64 61 Q63 61 63.4 62.6 L65 69 Q66 72 69.4 72 L75.4 72 Q79 72 80 69 L81.6 62.6 Q82 61 81 61 Z" />
              </g>
              <path d="M56 63 Q60 61.4 64 63 M38.6 62.2 L33 61 M81.4 62.2 L87 61" stroke="#1b2229" strokeWidth="1.8" fill="none" strokeLinecap="round" />
              <path d="M43 64 L45.6 69.4 M67 64 L69.6 69.4" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
              <g transform="translate(28 61) rotate(-38) scale(1.1)"><Mitt /></g>
              <FarHand at="translate(25 94) scale(1.3)" />
            </>
          )}
          {mood === "oh" && <Pair at="translate(38 91) rotate(-6)"><Fist arm /></Pair>}
        </svg>
        {grin && <span className="msc__grin"><svg {...LAYER}><Mouth mood={mood} /></svg></span>}
        <span className={"msc__eyes" + (blinks ? " msc__eyes--blink" : "")}>
          <svg {...LAYER}><EyesSvg mood={mood} /></svg>
        </span>
        {mood === "hello" && (
          <span className="msc__hand" style={{ transformOrigin: `${pct(18)} ${pct(81)}` }}>
            <svg {...LAYER}><g transform="translate(16 72) rotate(-10) scale(1.15)"><Mitt /></g></svg>
          </span>
        )}
        {mood === "sign" && (
          <span className="msc__hand" style={{ transformOrigin: `${pct(24)} ${pct(78)}` }}>
            <svg {...LAYER}>
              <g transform="translate(19 46) rotate(-12)">
                <rect x="-1.2" y="6" width="2.4" height="26" rx="1" fill="#c9a27a" />
                <rect x="-13" y="-9" width="26" height="18" rx="2.2" fill="#fdf6ea" stroke="#c9a27a" strokeWidth="1.6" />
                <path d={HEART} fill={HEART_PINK} transform="translate(0 1) scale(1.35)" />
              </g>
              <g transform="translate(24 78) rotate(-20) scale(1.05)"><Fist /></g>
            </svg>
          </span>
        )}
        {mood === "sparkle" && (
          <span className="msc__hand" style={{ transformOrigin: `${pct(22.5)} ${pct(65)}` }}>
            <svg {...LAYER}>
              <path d="M20.5 66 C13 69 8.6 78 9.6 89.6 C12.6 91.6 15.4 90 17.6 91.6 C20.6 93.4 24 91 26.6 92.6 C30 94 34 91.4 37.4 90.4 C38.6 82 32 71 25 66.4 Z" fill="#f7fcff" stroke="#a9d2ec" strokeWidth="1.2" strokeLinejoin="round" />
              <path d="M27.4 70.4 C32.6 75.4 36.4 83 36.6 89.8 C33.4 91 30 93 26.6 92.6 C29.4 85 29.6 77 27.4 70.4 Z" fill="#e4f1fa" />
              <path d="M17.6 72.4 C14.8 78 14.4 84 15.4 89.6" stroke="#cfe5f3" strokeWidth="1" fill="none" strokeLinecap="round" />
              <g transform="translate(22.5 65) scale(1.2)"><SideHand /></g>
            </svg>
          </span>
        )}
        {covering && (
          <>
            <span className="msc__paw msc__paw--l">
              <svg {...LAYER}><g transform="translate(48 68.5) rotate(-12) scale(1.3)"><Palm /></g></svg>
            </span>
            <span className="msc__paw msc__paw--r">
              <svg {...LAYER}><g transform="translate(72 68.5) rotate(12) scale(1.3)"><Palm /></g></svg>
            </span>
          </>
        )}
      </span>
  );

  return (
    <span
      className={`msc msc--${mood}${className ? " " + className : ""}`}
      style={{ width: size, height: size, ...style }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      {shadow && !ledge && <span className="msc__shadow" />}
      {ledge ? <span className="msc__clip">{body}</span> : body}
      {ledge && (
        <>
          <svg {...LAYER}><path d="M2 98.8 L118 98.8" stroke="#d9c6a5" strokeWidth="1.6" strokeLinecap="round" /></svg>
          <span className="msc__grips">
            <span className="msc__grip">
              <svg {...LAYER}><Pair at="translate(27.5 95)"><Grip /></Pair></svg>
            </span>
          </span>
        </>
      )}
      {mood === "sleepy" && (
        <svg {...LAYER}>
          <g transform="translate(30 100)"><SideHand /></g>
          <g transform={MIRROR}><g transform="translate(27 97)"><SideHand /></g></g>
        </svg>
      )}
      {mood === "jump" && (
        <Fx x={18} y={101}>
          <g stroke={SPARK} strokeWidth="2.2" strokeLinecap="round" fill="none"><path d="M18 100 q2 5 6 7" /><path d="M13 96 q2 7 8 10" /></g>
        </Fx>
      )}
      {mood === "sad" && (
        <Fx x={112} y={54}>
          <g transform="translate(112 54) scale(1.3)">
            <path d={HEART} fill={HEART_PINK} />
            <path d="M0 -4.6 L-1.4 -1.6 L1 .6 L-.6 4.2" stroke="#fbfaf6" strokeWidth="1.1" fill="none" strokeLinejoin="round" />
          </g>
        </Fx>
      )}
      {mood === "love" && (
        <>
          <Fx x={6} y={68} up><path d={HEART} fill={HEART_PINK} transform="translate(6 68) scale(.95)" /></Fx>
          <Fx x={112} y={52} up delay={0.12}><path d={HEART} fill={HEART_PINK} transform="translate(112 52) scale(1.15)" /></Fx>
          <Fx x={114} y={70} up delay={0.24}><path d={HEART} fill={HEART_PINK} transform="translate(114 70) scale(.8)" /></Fx>
        </>
      )}
      {mood === "yay" && <Fx x={8} y={38}><Dashes x={12} y={40} /></Fx>}
      {mood === "letsgo" && <Fx x={6} y={44}><Dashes x={10} y={46} /></Fx>}
      {mood === "hello" && (
        <Fx x={2} y={68}>
          <g stroke={SPARK} strokeWidth="2.2" strokeLinecap="round" fill="none"><path d="M4 62 q-3.6 6 0 12" /><path d="M-1 58 q-5 10 0 20" /></g>
        </Fx>
      )}
      {mood === "nice" && (
        <>
          <Fx x={4} y={60}><path d={STAR} fill={SPARK} transform="translate(4 60) scale(1.2)" /></Fx>
          <Fx x={12} y={49} delay={0.12}><path d={STAR} fill={SPARK} transform="translate(12 49) scale(.8)" /></Fx>
        </>
      )}
      {mood === "hehe" && <Fx x={6} y={52} up><path d={HEART} fill={HEART_PINK} transform="translate(6 52) scale(1.25)" /></Fx>}
      {mood === "cool" && <Fx x={8} y={52}><path d={STAR} fill={SPARK} transform="translate(8 52) scale(1.3)" /></Fx>}
      {mood === "sparkle" && (
        <>
          <Fx x={6} y={52}><path d={STAR} fill={SPARK} transform="translate(6 52) scale(1.3)" /></Fx>
          <Fx x={14} y={60} delay={0.12}><path d={STAR} fill={SPARK} transform="translate(14 60) scale(.8)" /></Fx>
          <Fx x={112} y={82} delay={0.24}><path d={STAR} fill={SPARK} transform="translate(112 82) scale(1.1)" /></Fx>
        </>
      )}
      {mood === "angry" && (
        <span className="msc__steam">
          <svg {...LAYER}>
            <g fill="none" stroke="#9aa7ad" strokeWidth="2.4" strokeLinecap="round">
              <path d="M16 30 q-4 -5 0 -10 q4 -5 0 -10" />
              <path d="M104 30 q4 -5 0 -10 q-4 -5 0 -10" />
            </g>
          </svg>
        </span>
      )}
      {mood === "sleepy" && ["M100 42 h6 l-6 7 h6", "M109 32 h5 l-5 6 h5", "M115 23 h4 l-4 5 h4"].map((d, i) => (
        <span key={i} className="msc__zz" style={{ animationDelay: `${-i * 0.6}s` }}>
          <svg {...LAYER}><path d={d} fill="none" stroke={ZZ} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      ))}
      {mood === "proud" && (
        <span className="msc__spark">
          <svg {...LAYER}>
            <g fill="#f7c948">
              <path transform="translate(2 14) scale(.6)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
              <path transform="translate(100 8) scale(.75)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
              <path transform="translate(104 84) scale(.5)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
              <path transform="translate(4 92) scale(.45)" d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" />
            </g>
          </svg>
        </span>
      )}
      {BUBBLES.slice(0, bubbleCount).map((b, i) => (
        <span key={i} className={"msc__bubtrack" + (mood === "scrub" ? " msc__bubtrack--fast" : "")}
          style={{ animationDelay: `${b.delay}s` }}>
          <span className="msc__bub" style={{ left: pct(b.cx - b.r), top: pct(b.cy - b.r), width: pct(b.r * 2), height: pct(b.r * 2) }} />
        </span>
      ))}
    </span>
  );
}

export type Reaction = "wave" | "hop" | "worried" | "scrub" | "spin" | "look" | "nod" | "celebrate" | "sent";
type ReactEvt = { r: Reaction; x?: number; y?: number };

const listeners = new Set<(e: ReactEvt) => void>();

export function mascotReact(r: Reaction, at?: { x: number; y: number }) {
  listeners.forEach((l) => l({ r, ...at }));
}

const SLEEP_AFTER_MS = 40000;
const TAPPABLE = "button, a, [role=button], [role=switch], input, select, textarea, label, .switch";
const TEXT_FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=file]), textarea";
const OVERLAY = ".modal__backdrop, .acctsheet__backdrop";
const DANGER = /\b(cancel|delete|remove|decline|reject|sign out|log out|disconnect|block|report)\b/i;
const DANGER_EL = /(ακύρωσ|διαγραφ|αφαίρεσ|απόρριψ|αποσύνδεσ|αποκλεισ|αναφορ)/i;

function classify(el: Element): Reaction {
  if (el.closest(".wolt, .tabbar")) return "wave";
  if (el.closest(".roletoggle")) return "spin";
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return "nod";
  if (el.matches("[role=switch], .switch")) return "nod";
  const text = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40);
  if (el.classList.contains("danger") || DANGER.test(text) || DANGER_EL.test(text)) return "worried";
  if (el.classList.contains("btn") && !el.classList.contains("secondary")) return "hop";
  return "look";
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const hopFrames = (h: number, spin = 0): Keyframe[] => [
  { transform: "translateY(0) scale(1,1) rotate(0deg)" },
  { transform: "translateY(4px) scale(1.1,.88) rotate(0deg)", offset: 0.14 },
  { transform: `translateY(${-h}px) scale(.95,1.06) rotate(${spin / 2}deg)`, offset: 0.48, easing: "ease-in" },
  { transform: `translateY(4px) scale(1.08,.92) rotate(${spin}deg)`, offset: 0.8 },
  { transform: `translateY(0) scale(1,1) rotate(${spin}deg)` },
];
const wiggleFrames: Keyframe[] = [
  { transform: "rotate(0deg)" }, { transform: "rotate(-12deg)" }, { transform: "rotate(12deg)" },
  { transform: "rotate(-8deg)" }, { transform: "rotate(8deg)" }, { transform: "rotate(0deg)" },
];
const shakeFrames: Keyframe[] = [
  { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
  { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" },
];

type Life = {
  arrive: () => void;
  react: (e: ReactEvt) => void;
  habit: () => void;
  sleep: () => void;
  wake: () => void;
  anyClick?: () => void;
};

// A scene only plays while it is on screen: entrance when it scrolls/swipes into
// view, reactions to taps elsewhere on the same page, an idle habit, and a nap.
function attachLife(el: HTMLElement, h: Life) {
  const s = { vis: false, active: Date.now(), asleep: false, next: 0 };
  const poke = () => {
    s.active = Date.now();
    s.next = s.active + rand(9000, 14000);
    if (!s.asleep) return false;
    s.asleep = false;
    el.classList.remove("scene--sleep");
    h.wake();
    return true;
  };
  const io = new IntersectionObserver(([e]) => {
    const v = e.isIntersecting && e.intersectionRatio >= 0.5;
    if (v === s.vis) return;
    s.vis = v;
    el.classList.toggle("scene--off", !v);
    if (v) { poke(); h.arrive(); }
  }, { threshold: [0, 0.5, 1] });
  io.observe(el);
  el.classList.add("scene--off");

  const inOverlay = el.closest(OVERLAY);
  const ours = (t: Element) => {
    const ov = t.closest(OVERLAY);
    return inOverlay ? ov === inOverlay : !ov && !document.querySelector(OVERLAY);
  };
  const onClick = (e: MouseEvent) => {
    h.anyClick?.();
    if (!s.vis) return;
    const t = e.target as Element | null;
    if (!t || t.closest(".scene")) return;
    const hit = t.closest(TAPPABLE);
    if (!hit || hit.matches(TEXT_FIELD) || !ours(hit)) return;
    const woke = poke();
    const r = classify(hit);
    h.react({ r: woke && r === "look" ? "hop" : r, x: e.clientX, y: e.clientY });
  };
  const onBus = (e: ReactEvt) => { if (s.vis) { poke(); h.react(e); } };
  const tick = window.setInterval(() => {
    if (!s.vis || document.hidden || s.asleep) return;
    const now = Date.now();
    if (now - s.active > SLEEP_AFTER_MS) {
      s.asleep = true;
      el.classList.add("scene--sleep");
      h.sleep();
      return;
    }
    if (now >= s.next) { s.next = now + rand(10000, 16000); h.habit(); }
  }, 1000);

  document.addEventListener("click", onClick, true);
  listeners.add(onBus);
  return {
    tap: (r: Reaction) => { poke(); h.react({ r }); },
    dispose: () => {
      io.disconnect();
      clearInterval(tick);
      listeners.delete(onBus);
      document.removeEventListener("click", onClick, true);
    },
  };
}

function useTimers() {
  return () => {
    const timers = new Set<number>();
    let seq = 0;
    return {
      later: (fn: () => void, ms: number) => {
        const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms);
        timers.add(t);
      },
      begin: () => { const id = ++seq; return () => seq === id; },
      clear: () => { seq++; timers.forEach(clearTimeout); timers.clear(); },
    };
  };
}

const SPONGE = 76;
const SURF = 52;
const SINK = 40;
const TILT_KEY = "pool-tilt";

function Wave({ cls }: { cls: string }) {
  return (
    <span className="pool__wavewrap">
      <svg className={"pool__wave " + cls} viewBox="0 0 1200 24" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 12 Q75 2 150 12 T300 12 T450 12 T600 12 T750 12 T900 12 T1050 12 T1200 12 V24 H0 Z" />
      </svg>
    </span>
  );
}

const RING = { cx: 60, cy: 90, rx: 53, ry: 15 };
const ringArc = (front: boolean) => {
  const { cx, cy, rx, ry } = RING;
  return front
    ? `M${cx + rx} ${cy} A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}`
    : `M${cx - rx} ${cy} A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}`;
};
function Ring({ front }: { front: boolean }) {
  const d = ringArc(front);
  return (
    <svg className="pool__ring" viewBox="0 0 120 120" aria-hidden="true">
      <path d={d} fill="none" stroke={front ? "#fff" : "#e9eef0"} strokeWidth="13" strokeLinecap="round" />
      <path d={d} fill="none" stroke={front ? "#ff7a66" : "#e2604d"} strokeWidth="13" pathLength={100} strokeDasharray="12.5 12.5" />
      {front && <path d={`M${RING.cx + 36} ${RING.cy + 9} Q${RING.cx} ${RING.cy + 15} ${RING.cx - 36} ${RING.cy + 9}`} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2.4" strokeLinecap="round" />}
    </svg>
  );
}

// Small pool window: the sponge floats in a ring, waves roll, the water levels
// against gravity when the phone tilts and the sponge drifts downhill.
function PoolScene() {
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const floater = useRef<HTMLDivElement>(null);
  const act = useRef<HTMLDivElement>(null);
  const fx = useRef<HTMLDivElement>(null);
  const tapRef = useRef<(r: Reaction) => void>(() => {});
  const [mood, setMood] = useState<MascotMood>("idle");
  const [look, setLook] = useState<Look>(CENTER);
  const mkTimers = useTimers();

  useEffect(() => {
    const el = root.current, b = back.current, f = front.current, fl = floater.current, a = act.current, fxl = fx.current;
    if (!el || !b || !f || !fl || !a || !fxl) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { later, begin, clear } = mkTimers();
    const ph = { x: 0, v: 0, ang: 0, target: 0, tilt: false, raf: 0, last: 0 };

    const surfAt = () => {
      const t = (ph.ang * Math.PI) / 180, S = el.clientHeight - SURF;
      return (ph.x - S * Math.sin(t)) * Math.tan(t) + S * (1 - Math.cos(t));
    };
    const apply = () => {
      const rot = `rotate(${ph.ang.toFixed(2)}deg)`;
      b.style.transform = rot;
      f.style.transform = rot;
      fl.style.transform = `translate3d(${ph.x.toFixed(1)}px, ${surfAt().toFixed(1)}px, 0) rotate(${(ph.ang * 0.8 + ph.v * 0.04).toFixed(2)}deg)`;
    };
    const maxX = () => el.clientWidth / 2 - SPONGE * 0.5;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - ph.last) / 1000 || 0.016);
      ph.last = now;
      ph.ang += (ph.target - ph.ang) * (1 - Math.exp(-dt * 7));
      const acc = ph.tilt ? -Math.sin((ph.ang * Math.PI) / 180) * 700 : -ph.x * 8;
      ph.v = (ph.v + acc * dt) * Math.exp(-dt * (ph.tilt ? 1.6 : 2.8));
      ph.x += ph.v * dt;
      const m = maxX();
      if (Math.abs(ph.x) > m) {
        const hit = Math.abs(ph.v);
        ph.x = Math.sign(ph.x) * m;
        ph.v = -ph.v * 0.42;
        if (hit > 90) splash(Math.min(1, hit / 300), 0.5);
      }
      apply();
      const settled = Math.abs(ph.v) < 1.5 && Math.abs(ph.target - ph.ang) < 0.04 && (ph.tilt ? Math.abs(Math.sin((ph.ang * Math.PI) / 180)) < 0.004 || Math.abs(ph.x) >= m - 0.5 : Math.abs(ph.x) < 0.4);
      ph.raf = settled ? 0 : requestAnimationFrame(step);
    };
    const kick = () => {
      if (ph.raf || still) return;
      ph.last = performance.now();
      ph.raf = requestAnimationFrame(step);
    };
    const push = (v: number) => { ph.v += v; kick(); };

    const spawn = (cls: string, x: number, y: number, kf: Keyframe[], ms: number, size?: number) => {
      const d = document.createElement("span");
      d.className = cls;
      d.style.left = `calc(50% + ${x.toFixed(1)}px)`;
      d.style.top = `${y.toFixed(1)}px`;
      if (size) { d.style.width = d.style.height = `${size}px`; d.style.marginLeft = d.style.marginTop = `${-size / 2}px`; }
      fxl.appendChild(d);
      d.animate(kf, { duration: ms, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" }).onfinish = () => d.remove();
    };
    function splash(power = 1, spread = 1) {
      if (still) return;
      const y = SURF + surfAt() + 3;
      const n = Math.round(4 + power * 5);
      for (let i = 0; i < n; i++) {
        const dir = i % 2 ? 1 : -1;
        const dx = dir * rand(10, 34) * spread * (0.6 + power * 0.5);
        const hh = rand(16, 38) * (0.5 + power * 0.7);
        spawn("pool__drop", ph.x + dir * rand(8, 20), y, [
          { transform: "translate(0,0) scale(.6)", opacity: 0.95 },
          { transform: `translate(${dx * 0.55}px, ${-hh}px) scale(1)`, opacity: 1, offset: 0.45, easing: "ease-in" },
          { transform: `translate(${dx}px, 10px) scale(.7)`, opacity: 0 },
        ], rand(560, 820), rand(3.5, 6.5));
      }
      for (let i = 0; i < 2; i++) {
        later(() => spawn("pool__ripple", ph.x, SURF + surfAt() + 4, [
          { transform: "scale(.35)", opacity: 0.9 },
          { transform: `scale(${1.8 + power})`, opacity: 0 },
        ], 900), i * 170);
      }
    }
    const bubbles = (n: number, gap = 140) => {
      if (still) return;
      for (let i = 0; i < n; i++) {
        later(() => {
          spawn("pool__bub", ph.x + rand(-16, 16), SURF + surfAt() - SPONGE * 0.4, [
            { transform: "translate(0,0) scale(.5)", opacity: 0 },
            { transform: `translate(${rand(-5, 5)}px, -10px) scale(1)`, opacity: 0.95, offset: 0.2 },
            { transform: `translate(${rand(-10, 10)}px, ${-rand(40, 64)}px) scale(1.1)`, opacity: 0 },
          ], rand(1100, 1600), rand(4, 8));
        }, i * gap);
      }
    };

    const move = (kf: Keyframe[], ms: number, easing = "ease-out") => {
      a.getAnimations().forEach((x) => x.cancel());
      a.animate(kf, { duration: ms, easing });
    };
    const jump = (h: number, ms: number, spin = 0, power = 1) => {
      move(hopFrames(h, spin), ms);
      splash(power * 0.35, 0.6);
      later(() => splash(power), ms * 0.78);
    };
    const dive = (ms = 1500) => {
      move([
        { transform: "translateY(0)" }, { transform: "translateY(22px)", offset: 0.28 },
        { transform: "translateY(18px)", offset: 0.7 }, { transform: "translateY(0)" },
      ], ms, "ease-in-out");
      later(() => bubbles(4, 90), ms * 0.25);
    };
    const moodFor = (m: MascotMood, ms: number, alive: () => boolean) => {
      setMood(m);
      later(() => { if (alive()) { setMood("idle"); setLook(CENTER); } }, ms);
    };
    const lookAt = (cx: number, cy: number) => {
      const r = fl.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2), len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };

    const react = ({ r, x: cx, y: cy }: ReactEvt) => {
      const alive = begin();
      if (still) { moodFor(r === "worried" ? "worried" : r === "wave" ? "wave" : r === "scrub" ? "scrub" : "happy", 1200, alive); return; }
      switch (r) {
        case "hop": moodFor("happy", 1400, alive); jump(34, 850); break;
        case "celebrate": moodFor("happy", 2200, alive); jump(60, 1200, 360, 1.4); later(() => bubbles(5, 80), 1000); break;
        case "sent": moodFor("happy", 1100, alive); jump(18, 620, 0, 0.6); bubbles(3); break;
        case "spin": moodFor("happy", 1200, alive); jump(26, 850, 360, 0.8); break;
        case "nod": moodFor("happy", 800, alive); jump(10, 460, 0, 0.35); break;
        case "worried":
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          moodFor("worried", 1700, alive); dive(1600); break;
        case "wave": moodFor("wave", 1900, alive); bubbles(2); break;
        case "scrub": moodFor("scrub", 1500, alive); move(wiggleFrames, 1000, "ease-in-out"); bubbles(5, 110); break;
        default:
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          later(() => { if (alive()) setLook(CENTER); }, 1300);
      }
    };
    const arrive = () => {
      if (still) return;
      const alive = begin();
      moodFor("scrub", 1700, alive);
      push(150);
      move(wiggleFrames, 1000, "ease-in-out");
      bubbles(4, 120);
      later(() => { if (alive()) push(-190); }, 650);
    };
    const habit = () => {
      if (still) return;
      const alive = begin();
      const pick = Math.random();
      if (pick < 0.34) { moodFor("scrub", 1300, alive); move(wiggleFrames, 900, "ease-in-out"); bubbles(3); }
      else if (pick < 0.67) push(rand(-1, 1) > 0 ? 160 : -160);
      else { bubbles(4); jump(14, 520, 0, 0.4); }
    };

    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.gamma == null) return;
      ph.tilt = true;
      el.classList.add("pool--tilt");
      const target = -clamp(e.gamma, -30, 30) * 0.4;
      if (Math.abs(target - ph.target) > 0.05) { ph.target = target; kick(); }
    };
    type DOE = { requestPermission?: () => Promise<string> };
    const perm = (window.DeviceOrientationEvent as unknown as DOE | undefined)?.requestPermission;
    let asked = false;
    const askTilt = () => {
      if (asked || !perm || still) return;
      asked = true;
      if (localStorage.getItem(TILT_KEY) === "denied") return;
      perm.call(window.DeviceOrientationEvent).then((r) => {
        localStorage.setItem(TILT_KEY, r);
        if (r === "granted") window.addEventListener("deviceorientation", onOrient);
      }).catch(() => {});
    };
    if (!perm && !still) window.addEventListener("deviceorientation", onOrient);

    const life = attachLife(el, {
      arrive, react, habit, anyClick: askTilt,
      sleep: () => { begin(); setMood("sleepy"); setLook(CENTER); },
      wake: () => setMood("idle"),
    });
    tapRef.current = (r) => { askTilt(); life.tap(r); };
    const ro = new ResizeObserver(() => { ph.x = clamp(ph.x, -maxX(), maxX()); apply(); });
    ro.observe(el);
    return () => {
      life.dispose();
      window.removeEventListener("deviceorientation", onOrient);
      cancelAnimationFrame(ph.raf);
      clear();
      ro.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={root} className="scene scene--pool" aria-hidden="true"
      style={{ ["--surf" as string]: `${SURF}px`, ["--sink" as string]: `${SINK}px` }}>
      <div className="pool__tank pool__tank--back">
        <div ref={back} className="pool__layer">
          <div className="pool__slosh">
            <Wave cls="pool__wave--back" />
            <span className="pool__body pool__body--back" />
          </div>
        </div>
      </div>
      <div ref={floater} className="pool__floater" style={{ width: SPONGE, height: SPONGE, marginLeft: -SPONGE / 2, top: SURF - SPONGE * (RING.cy / 120) + 3 }}>
        <div className="pool__bob">
          <div ref={act} className="pool__act">
            <Ring front={false} />
            <Mascot mood={mood} size={SPONGE} look={look} shadow={false} className="msc--float" />
            <Ring front />
          </div>
        </div>
        <button type="button" className="scene__hit" tabIndex={-1} aria-label={t("Sponge")}
          onClick={() => tapRef.current(Math.random() < 0.3 ? "celebrate" : "hop")} />
      </div>
      <div className="pool__tank">
        <div ref={front} className="pool__layer pool__layer--front">
          <div className="pool__slosh">
            <Wave cls="pool__wave--front" />
            <span className="pool__body pool__body--front" />
          </div>
        </div>
      </div>
      <div ref={fx} className="pool__fx" />
    </div>
  );
}

type PropKind = "calendar" | "chat" | "jobs" | "earn" | "hello" | "search";
export type SceneKind = "pool" | PropKind;

const PROP_LOOK: Record<PropKind, Look> = {
  calendar: { x: -0.9, y: -0.2 },
  chat: { x: -0.7, y: -0.8 },
  jobs: { x: -0.9, y: 0.2 },
  earn: { x: -0.9, y: 0 },
  hello: CENTER,
  search: { x: -0.9, y: -0.3 },
};

function Bucket() {
  return (
    <svg className="scene__bucketsvg" viewBox="0 0 60 60" aria-hidden="true">
      <path d="M12 23 Q30 2 48 23" fill="none" stroke="#8aa3ad" strokeWidth="3" strokeLinecap="round" />
      <path d="M8 25 H52 L47 54 Q46 57 43 57 H17 Q14 57 13 54 Z" fill={SCRUB} />
      <path d="M15 31 L18 52" stroke="rgba(255,255,255,.3)" strokeWidth="3" strokeLinecap="round" />
      <rect x="6" y="23" width="48" height="6" rx="3" fill={SCRUB_LIGHT} />
      <g fill="#fff" stroke="#cfe9e6" strokeWidth="1">
        <circle cx="18" cy="22" r="6.5" /><circle cx="28" cy="19" r="8" />
        <circle cx="39" cy="21" r="7" /><circle cx="47" cy="24" r="4.5" />
      </g>
    </svg>
  );
}

function Props({ kind }: { kind: PropKind }) {
  switch (kind) {
    case "calendar": {
      const d = new Date();
      return (
        <span className="scene__cal">
          <span className="scene__calhead">{d.toLocaleDateString(LOCALE, { month: "short" })}</span>
          <span className="scene__calday">{d.getDate()}</span>
          <span className="scene__calrings"><i /><i /></span>
        </span>
      );
    }
    case "chat":
      return (
        <>
          <span className="scene__bubble"><i /><i /><i /></span>
          <span className="scene__reply" />
        </>
      );
    case "jobs":
      return (
        <span className="scene__bucket">
          <Bucket />
          <i className="scene__foam" /><i className="scene__foam" /><i className="scene__foam" />
        </span>
      );
    case "earn":
      return (
        <span className="scene__coins">
          <i className="scene__coin" /><i className="scene__coin" /><i className="scene__coin" />
          <i className="scene__coin scene__coin--drop" />
          <svg className="scene__spark" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 0 Q11.4 8.6 20 10 Q11.4 11.4 10 20 Q8.6 11.4 0 10 Q8.6 8.6 10 0 Z" fill="#f7c948" />
          </svg>
        </span>
      );
    case "search":
      return (
        <span className="scene__search">
          <i className="scene__card" /><i className="scene__card" /><i className="scene__card" />
          <svg className="scene__lens" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="16" cy="16" r="11" fill="rgba(43,179,168,.16)" stroke={SCRUB} strokeWidth="4" />
            <path d="M10.5 12.5 Q12.5 9.5 16 9.2" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M24.5 24.5 L34 34" stroke={SCRUB_DARK} strokeWidth="5.5" strokeLinecap="round" />
          </svg>
        </span>
      );
    case "hello":
      return (
        <span className="scene__badge">
          <i className="scene__badgeav" />
          <i className="scene__badgeln" /><i className="scene__badgeln scene__badgeln--short" />
        </span>
      );
  }
}

const PROP_SPONGE = 70;

function PropScene({ kind }: { kind: PropKind }) {
  const root = useRef<HTMLDivElement>(null);
  const act = useRef<HTMLSpanElement>(null);
  const tapRef = useRef<(r: Reaction) => void>(() => {});
  const [mood, setMood] = useState<MascotMood>("idle");
  const [look, setLook] = useState<Look>(PROP_LOOK[kind]);
  const mkTimers = useTimers();

  useEffect(() => {
    const el = root.current, a = act.current;
    if (!el || !a) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { later, begin, clear } = mkTimers();
    const rest = PROP_LOOK[kind];
    const moodFor = (m: MascotMood, ms: number, alive: () => boolean) => {
      setMood(m);
      later(() => { if (alive()) { setMood("idle"); setLook(rest); } }, ms);
    };
    const move = (kf: Keyframe[], ms: number, easing = "ease-out") => {
      a.getAnimations().forEach((x) => x.cancel());
      a.animate(kf, { duration: ms, easing });
    };
    const go = () => {
      el.classList.remove("scene--go");
      void el.offsetWidth;
      el.classList.add("scene--go");
      later(() => el.classList.remove("scene--go"), 1600);
    };
    const lookAt = (cx: number, cy: number) => {
      const r = a.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2), len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };

    const react = ({ r, x: cx, y: cy }: ReactEvt) => {
      const alive = begin();
      if (still) { moodFor(r === "worried" ? "worried" : r === "wave" ? "wave" : "happy", 1200, alive); return; }
      switch (r) {
        case "hop": moodFor("happy", 1300, alive); move(hopFrames(16, 0), 780); go(); break;
        case "celebrate": moodFor("happy", 2000, alive); move(hopFrames(30, 360), 1100); go(); break;
        case "sent": moodFor("happy", 1000, alive); move(hopFrames(10, 0), 600); go(); break;
        case "spin": moodFor("happy", 1100, alive); move(hopFrames(14, 360), 850); break;
        case "nod": moodFor("happy", 700, alive); move(hopFrames(6, 0), 450); break;
        case "worried":
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          moodFor("worried", 1600, alive); move(shakeFrames, 600, "ease-in-out"); break;
        case "wave": moodFor("wave", 1800, alive); break;
        case "scrub": moodFor("scrub", 1400, alive); move(wiggleFrames, 900, "ease-in-out"); break;
        default:
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          later(() => { if (alive()) setLook(rest); }, 1300);
      }
    };
    const arrive = () => {
      if (still) return;
      const alive = begin();
      switch (kind) {
        case "calendar": moodFor("happy", 1200, alive); go(); later(() => { if (alive()) move(hopFrames(12, 0), 700); }, 450); break;
        case "chat": moodFor("happy", 1500, alive); go(); break;
        case "jobs": moodFor("scrub", 1600, alive); move(wiggleFrames, 1000, "ease-in-out"); go(); break;
        case "earn": moodFor("happy", 1500, alive); move(hopFrames(22, 360), 1000); later(() => { if (alive()) go(); }, 500); break;
        case "hello": moodFor("wave", 2600, alive); go(); break;
        case "search": moodFor("happy", 1400, alive); go(); later(() => { if (alive()) move(hopFrames(12, 0), 700); }, 1100); break;
      }
    };
    const habit = () => {
      if (still) return;
      const alive = begin();
      switch (kind) {
        case "calendar": go(); later(() => { if (alive()) { moodFor("happy", 900, alive); move(hopFrames(10, 0), 600); } }, 700); break;
        case "chat": go(); setLook({ x: -0.4, y: -1 }); later(() => { if (alive()) setLook(rest); }, 1400); break;
        case "jobs": moodFor("scrub", 1300, alive); move(wiggleFrames, 900, "ease-in-out"); go(); break;
        case "earn": go(); later(() => { if (alive()) { moodFor("happy", 900, alive); move(hopFrames(8, 0), 500); } }, 650); break;
        case "hello": moodFor("wave", 2000, alive); break;
        case "search": go(); setLook({ x: -1, y: 0.1 }); later(() => { if (alive()) setLook(rest); }, 1500); break;
      }
    };
    const life = attachLife(el, {
      arrive, react, habit,
      sleep: () => { begin(); setMood("sleepy"); setLook(CENTER); },
      wake: () => { setMood("idle"); setLook(rest); },
    });
    tapRef.current = life.tap;
    return () => { life.dispose(); clear(); };
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={root} className={"scene scene--" + kind} aria-hidden="true">
      <Props kind={kind} />
      <span ref={act} className="scene__act">
        <Mascot mood={mood} size={PROP_SPONGE} look={look} />
      </span>
      <button type="button" className="scene__hit scene__hit--prop" tabIndex={-1} aria-label={t("Sponge")}
        onClick={() => tapRef.current(Math.random() < 0.3 ? "celebrate" : "hop")} />
    </div>
  );
}

export function Scene({ kind }: { kind: SceneKind }) {
  return kind === "pool" ? <PoolScene /> : <PropScene kind={kind} />;
}

// Page title on the left, the page's own sponge scene on the right. Sits in the
// page flow, so it scrolls away with content and never covers a control.
export function PageHeader({ title, scene, children }: { title: ReactNode; scene: SceneKind; children?: ReactNode }) {
  return (
    <div className="phead">
      <div className="phead__text">
        <h1 className="h1">{title}</h1>
        {children}
      </div>
      <Scene kind={scene} />
    </div>
  );
}

function PeekSvg({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 120 120">{children}</svg>;
}

// Mascot peeking up from behind the end of a page title; decorative only.
export function TitlePeek() {
  return (
    <span className="tpeek" aria-hidden="true">
      <span className="tpeek__rise"><span className="tpeek__squash"><span className="tpeek__breath"><span className="tpeek__lean">
        <span className="tpeek__lay tpeek__rarm">
          <PeekSvg><rect x="90.5" y="68" width="10" height="21" rx="5" fill={BODY_EDGE} /></PeekSvg>
        </span>
        <span className="tpeek__lay">
          <PeekSvg>
            <rect x="19.5" y="68" width="10" height="21" rx="5" fill={BODY} transform="rotate(28 24.5 72)" />
            <path d="M22 50 C22 39 30 34 41 34 L80 34 C91 34 98 39 98 50 L98.5 88 C98.5 98 91 104 80 104 L40 104 C29 104 21.5 98 21.5 88 Z" fill={BODY} />
            <path d="M98 50 L98.5 88 C98.5 98 91 104 80 104 L40 104 C31 104 24.5 100 22.5 93 C30 97 40 98 52 98 L78 98 C88 98 93 93 93 84 L93 48 Z" fill={BODY_SHADE} opacity="0.7" />
            <g fill={PORE} opacity="0.6">
              <circle cx="32" cy="62" r="3" /><circle cx="88" cy="60" r="2.5" /><circle cx="34" cy="90" r="2.4" />
              <circle cx="84" cy="92" r="3" /><circle cx="91" cy="77" r="1.7" /><circle cx="28.5" cy="77" r="1.6" />
            </g>
            <path d="M21 46 C21 33 30 27 43 27 L77 27 C90 27 99 33 99 46 L99 53 C80 58 40 58 21 53 Z" fill={SCRUB} />
              <g stroke={SCRUB_DARK} strokeWidth="1.6" strokeLinecap="round" opacity="0.7">
              <path d="M34 42 l3 -3" /><path d="M46 45 l3 -3" /><path d="M58 41 l3 -3" /><path d="M70 45 l3 -3" />
              <path d="M82 41 l3 -3" /><path d="M40 50 l3 -3" /><path d="M76 50 l3 -3" />
            </g>
            <ellipse cx="39" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity="0.45" />
            <ellipse cx="81" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity="0.45" />
            <path d="M54 78 Q60 84.5 66 78" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />
          </PeekSvg>
        </span>
        <span className="tpeek__lay tpeek__look tpeek__blink">
          <PeekSvg><ellipse cx="48" cy="68" rx="4.4" ry="5.6" fill={INK} /><circle cx="49.6" cy="65.9" r="1.5" fill="#fff" /></PeekSvg>
        </span>
        <span className="tpeek__lay tpeek__eyeR">
          <span className="tpeek__lay tpeek__look tpeek__blink">
            <PeekSvg><ellipse cx="72" cy="68" rx="4.4" ry="5.6" fill={INK} /><circle cx="73.6" cy="65.9" r="1.5" fill="#fff" /></PeekSvg>
          </span>
        </span>
        <span className="tpeek__lay tpeek__glass">
          <span className="tpeek__lay">
            <PeekSvg>
              <rect x="92" y="83" width="9" height="17" rx="4.5" fill={BODY_SHADE} transform="rotate(-38 96.5 91)" />
              <path d="M83 79 L96 93" stroke={SCRUB_DARK} strokeWidth="6.5" strokeLinecap="round" />
              <circle cx="72" cy="68" r="14" fill="#e6f6f4" fillOpacity="0.5" stroke={SCRUB_DARK} strokeWidth="4.5" />
            </PeekSvg>
          </span>
          <span className="tpeek__lay tpeek__lzoom">
            <span className="tpeek__lay tpeek__lpup">
              <PeekSvg><ellipse cx="72" cy="69" rx="6.6" ry="8.2" fill={INK} /><circle cx="74.6" cy="65.8" r="2.3" fill="#fff" /></PeekSvg>
            </span>
          </span>
          <span className="tpeek__lay">
            <PeekSvg><path d="M62.5 62 A10.5 10.5 0 0 1 68 57.4" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" /></PeekSvg>
          </span>
        </span>
      </span></span></span></span>
    </span>
  );
}
