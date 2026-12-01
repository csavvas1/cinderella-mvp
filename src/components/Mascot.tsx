import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion, type TargetAndTransition, type Transition } from "motion/react";

export type MascotMood = "idle" | "happy" | "scrub" | "sleepy" | "worried" | "wave";

const BODY = "#ffc94d";
const BODY_SHADE = "#f0b232";
const PORE = "#e3a21f";
const SCRUB = "#0e7c7b";
const SCRUB_LIGHT = "#2bb3a8";
const SCRUB_DARK = "#0a5e5d";
const INK = "#0f1b24";
const CHEEK = "#f28c6b";

const HOP: Transition = { duration: 0.9, times: [0, 0.15, 0.45, 0.75, 1], repeat: Infinity, repeatDelay: 0.8, ease: "easeOut" };

const loop = (duration: number, extra: Transition = {}): Transition => ({
  duration, repeat: Infinity, ease: "easeInOut", ...extra,
});

const BUBBLES = [
  { cx: 18, cy: 40, r: 4, delay: 0 },
  { cx: 104, cy: 34, r: 5, delay: 0.7 },
  { cx: 12, cy: 70, r: 3, delay: 1.3 },
  { cx: 108, cy: 64, r: 3.5, delay: 0.35 },
  { cx: 30, cy: 22, r: 2.5, delay: 1.8 },
  { cx: 92, cy: 16, r: 3, delay: 1.1 },
];

function Bubbles({ count, fast, still }: { count: number; fast: boolean; still: boolean }) {
  return (
    <>
      {BUBBLES.slice(0, count).map((b, i) => (
        <motion.g key={i}
          initial={still ? false : { y: 6, opacity: 0, scale: 0.6 }}
          animate={still ? { opacity: 0.8 } : { y: [6, -26], opacity: [0, 0.95, 0], scale: [0.6, 1, 1.1] }}
          transition={still ? undefined : { duration: fast ? 1.4 : 2.8, repeat: Infinity, delay: b.delay, ease: "easeOut" }}>
          <circle cx={b.cx} cy={b.cy} r={b.r} fill="rgba(255,255,255,0.55)" stroke={SCRUB_LIGHT} strokeWidth="1.2" />
          <circle cx={b.cx - b.r * 0.35} cy={b.cy - b.r * 0.35} r={b.r * 0.28} fill="#fff" />
        </motion.g>
      ))}
    </>
  );
}

type Look = { x: number; y: number };
const CENTER: Look = { x: 0, y: 0 };

function Eyes({ mood, still, look }: { mood: MascotMood; still: boolean; look: Look }) {
  if (mood === "sleepy") {
    return (
      <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M43 69 Q48 73 53 69" />
        <path d="M67 69 Q72 73 77 69" />
      </g>
    );
  }
  if (mood === "scrub" || mood === "happy") {
    return (
      <g stroke={INK} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M43 70 L48 65 L53 70" />
        <path d="M67 70 L72 65 L77 70" />
      </g>
    );
  }
  return (
    <motion.g
      style={{ originY: 0.5 }}
      animate={still ? undefined : { scaleY: [1, 1, 0.12, 1, 1] }}
      transition={still ? undefined : { duration: 4.2, times: [0, 0.9, 0.94, 0.98, 1], repeat: Infinity }}>
      <motion.g
        initial={false}
        animate={{ x: look.x * 2.8, y: look.y * 2.2 }}
        transition={still ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 22 }}>
        <ellipse cx="48" cy="68" rx="4.4" ry="5.6" fill={INK} />
        <ellipse cx="72" cy="68" rx="4.4" ry="5.6" fill={INK} />
        <circle cx="49.6" cy="65.9" r="1.5" fill="#fff" />
        <circle cx="73.6" cy="65.9" r="1.5" fill="#fff" />
      </motion.g>
      {mood === "worried" && (
        <g stroke={INK} strokeWidth="2.2" strokeLinecap="round">
          <path d="M42 58 L52 60.5" />
          <path d="M78 58 L68 60.5" />
        </g>
      )}
    </motion.g>
  );
}

function Mouth({ mood }: { mood: MascotMood }) {
  switch (mood) {
    case "happy":
    case "wave":
      return (
        <g>
          <path d="M52.5 77 Q60 89 67.5 77 Z" fill={INK} />
          <path d="M56 82.6 Q60 86.4 64 82.6 Q60 80.8 56 82.6 Z" fill={CHEEK} />
        </g>
      );
    case "worried":
      return <path d="M54 83 Q60 78 66 83" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
    case "sleepy":
      return <ellipse cx="60" cy="81" rx="2.6" ry="3" fill={INK} />;
    default:
      return <path d="M54 78 Q60 84.5 66 78" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
  }
}

export default function Mascot({ mood = "idle", size = 96, look = CENTER, label, className, style }: {
  mood?: MascotMood;
  size?: number;
  look?: Look;
  label?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const still = !!useReducedMotion();

  const body = still ? {} : {
    idle: { animate: { y: [0, -3, 0] }, transition: loop(2.6) },
    wave: { animate: { y: [0, -3, 0] }, transition: loop(2.6) },
    sleepy: { animate: { scaleY: [1, 1.035, 1], scaleX: [1, 0.985, 1] }, transition: loop(3.6) },
    happy: {
      animate: { y: [0, 0, -16, 0, 0], scaleY: [1, 0.86, 1.06, 0.94, 1], scaleX: [1, 1.1, 0.96, 1.05, 1] },
      transition: HOP,
    },
    scrub: { animate: { rotate: [-7, 7, -7], x: [-3, 3, -3] }, transition: loop(0.55) },
    worried: { animate: { x: [0, -1.5, 1.5, -1, 0, 0] }, transition: { duration: 1.6, times: [0, 0.05, 0.1, 0.15, 0.2, 1], repeat: Infinity } },
  }[mood];

  const shadow = still ? {} : mood === "happy"
    ? { animate: { scaleX: [1, 1.08, 0.7, 1.04, 1], opacity: [1, 1, 0.5, 1, 1] }, transition: HOP }
    : mood === "idle" || mood === "wave"
      ? { animate: { scaleX: [1, 0.92, 1] }, transition: loop(2.6) }
      : {};

  const bubbleCount = mood === "scrub" ? 6 : mood === "happy" ? 5 : mood === "sleepy" ? 0 : mood === "worried" ? 0 : 2;

  return (
    <svg
      viewBox="0 0 120 120" width={size} height={size}
      className={className} style={{ overflow: "visible", ...style }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      <motion.ellipse cx="60" cy="111" rx="30" ry="4.5" fill="rgba(7,20,24,0.16)" style={{ originX: 0.5 }} {...shadow} />

      <motion.g style={{ originX: 0.5, originY: 1 }} {...body}>
        {/* arms sit behind the body so the joint is hidden */}
        <rect x="20" y="70" width="9" height="19" rx="4.5" fill={BODY_SHADE} transform="rotate(28 24.5 72)" />
        <motion.rect
          x="91" y="70" width="9" height="19" rx="4.5" fill={BODY_SHADE}
          style={{ originX: 0.5, originY: 0.1 }}
          initial={{ rotate: -28 }}
          animate={mood === "wave" && !still ? { rotate: [-28, -150, -118, -150, -118, -28] } : { rotate: -28 }}
          transition={mood === "wave" && !still ? { duration: 2.2, repeat: Infinity, repeatDelay: 1.4, ease: "easeInOut" } : { duration: 0.3 }}
        />

        <path d="M22 50 C22 39 30 34 41 34 L80 34 C91 34 98 39 98 50 L98.5 88 C98.5 98 91 104 80 104 L40 104 C29 104 21.5 98 21.5 88 Z" fill={BODY} />
        <path d="M98 50 L98.5 88 C98.5 98 91 104 80 104 L40 104 C31 104 24.5 100 22.5 93 C30 97 40 98 52 98 L78 98 C88 98 93 93 93 84 L93 48 Z" fill={BODY_SHADE} opacity="0.7" />

        <g fill={PORE} opacity="0.6">
          <circle cx="32" cy="62" r="3" /><circle cx="88" cy="60" r="2.5" />
          <circle cx="34" cy="90" r="2.4" /><circle cx="84" cy="92" r="3" />
          <circle cx="61" cy="97" r="1.8" /><circle cx="91" cy="77" r="1.7" />
          <circle cx="28.5" cy="77" r="1.6" /><circle cx="44" cy="96" r="1.4" />
        </g>

        <path d="M24 46 C24 34 32 27 44 27 L76 27 C88 27 96 34 96 46 L96 52 C78 57 42 57 24 52 Z" fill={SCRUB} />
        <path d="M30 34 C34 30 39 29.5 45 29.5 L75 29.5 C81 29.5 86 30 90 34" stroke={SCRUB_LIGHT} strokeWidth="2.4" strokeLinecap="round" fill="none" />
        <g stroke={SCRUB_DARK} strokeWidth="1.6" strokeLinecap="round" opacity="0.7">
          <path d="M34 42 l3 -3" /><path d="M46 45 l3 -3" /><path d="M58 41 l3 -3" />
          <path d="M70 45 l3 -3" /><path d="M82 41 l3 -3" /><path d="M40 50 l3 -3" /><path d="M76 50 l3 -3" />
        </g>

        <Eyes mood={mood} still={still} look={look} />
        <ellipse cx="39" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity="0.45" />
        <ellipse cx="81" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity="0.45" />
        <Mouth mood={mood} />

        {mood === "worried" && (
          <path d="M92 56 C92 56 88 61.5 88 64 C88 66.2 89.8 68 92 68 C94.2 68 96 66.2 96 64 C96 61.5 92 56 92 56 Z" fill={SCRUB_LIGHT} opacity="0.9" />
        )}
      </motion.g>

      {mood === "sleepy" && (
        <motion.g
          fill="none" stroke={SCRUB} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          animate={still ? undefined : { opacity: [0, 1, 0], y: [4, -6, -12] }}
          transition={still ? undefined : { duration: 3, repeat: Infinity, ease: "easeOut" }}>
          <path d="M98 22 h8 l-8 9 h8" />
          <path d="M110 10 h5 l-5 6 h5" />
        </motion.g>
      )}

      <Bubbles count={bubbleCount} fast={mood === "scrub"} still={still} />
    </svg>
  );
}

export type Reaction = "wave" | "hop" | "worried" | "scrub" | "spin" | "look" | "nod";
type ReactEvt = { r: Reaction; x?: number; y?: number };

const listeners = new Set<(e: ReactEvt) => void>();

export function mascotReact(r: Reaction, at?: { x: number; y: number }) {
  listeners.forEach((l) => l({ r, ...at }));
}

const REACT_MS: Record<Reaction, number> = { wave: 2300, hop: 1500, worried: 1700, scrub: 1500, spin: 1100, look: 1400, nod: 900 };
const REACT_MOOD: Record<Reaction, MascotMood> = { wave: "wave", hop: "happy", worried: "worried", scrub: "scrub", spin: "happy", look: "idle", nod: "happy" };
const SLEEP_AFTER_MS = 25000;
const SELF_CYCLE: Reaction[] = ["hop", "spin", "scrub", "wave"];
const TAPPABLE = "button, a, [role=button], [role=switch], input, select, textarea, label, .switch";
const DANGER = /\b(cancel|delete|remove|decline|reject|sign out|log out|disconnect|block|report)\b/i;

function classify(el: Element): Reaction {
  if (el.closest(".wolt")) return "wave";
  if (el.closest(".roletoggle")) return "spin";
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox" || el.type === "radio") return "nod";
    if (el.type !== "button" && el.type !== "submit") return "look";
  }
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return "look";
  if (el.matches("[role=switch], .switch")) return "nod";
  const text = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40);
  if (el.classList.contains("danger") || DANGER.test(text)) return "worried";
  if (el.classList.contains("btn") && !el.classList.contains("secondary")) return "hop";
  return "look";
}

// Header companion: reacts to taps anywhere in the app, glances toward what was
// tapped, and dozes off when left alone.
export function MascotBuddy({ size = 40 }: { size?: number }) {
  const still = !!useReducedMotion();
  const ref = useRef<HTMLButtonElement>(null);
  const [act, setAct] = useState<{ r: Reaction | null; n: number; look: Look }>({ r: null, n: 0, look: CENTER });
  const [sleepy, setSleepy] = useState(false);
  const selfTaps = useRef({ i: 0, at: 0 });

  useEffect(() => {
    let endT = 0, sleepT = 0, asleep = false;
    const armSleep = () => {
      clearTimeout(sleepT);
      sleepT = window.setTimeout(() => { asleep = true; setSleepy(true); setAct((s) => ({ ...s, r: null, look: CENTER })); }, SLEEP_AFTER_MS);
    };
    const play = ({ r, x, y }: ReactEvt) => {
      const reaction: Reaction = asleep ? "hop" : r;
      asleep = false;
      setSleepy(false);
      let look = CENTER;
      const box = ref.current?.getBoundingClientRect();
      if (box && x != null && y != null) {
        const dx = x - (box.left + box.width / 2), dy = y - (box.top + box.height / 2);
        const len = Math.hypot(dx, dy) || 1;
        look = { x: dx / len, y: dy / len };
      }
      setAct((s) => ({ r: reaction, n: s.n + 1, look }));
      clearTimeout(endT);
      endT = window.setTimeout(() => setAct((s) => ({ ...s, r: null, look: CENTER })), REACT_MS[reaction]);
      armSleep();
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || ref.current?.contains(target)) return;
      const el = target.closest(TAPPABLE);
      if (el) play({ r: classify(el), x: e.clientX, y: e.clientY });
    };
    listeners.add(play);
    document.addEventListener("click", onClick, true);
    armSleep();
    return () => {
      listeners.delete(play);
      document.removeEventListener("click", onClick, true);
      clearTimeout(endT); clearTimeout(sleepT);
    };
  }, []);

  function onSelf() {
    const now = Date.now();
    const s = selfTaps.current;
    s.i = now - s.at < 1200 ? (s.i + 1) % SELF_CYCLE.length : 0;
    s.at = now;
    mascotReact(SELF_CYCLE[s.i]);
  }

  const { r, n, look } = act;
  let wrap: { animate: TargetAndTransition; transition: Transition } | null = null;
  if (!still && r === "spin") wrap = { animate: { rotate: [0, 360], scale: [1, 1.15, 1] }, transition: { duration: 0.8, ease: "easeInOut" } };
  else if (!still && r === "nod") wrap = { animate: { y: [0, 3, -2, 0] }, transition: { duration: 0.5, ease: "easeOut" } };
  else if (!still && r === "look") wrap = { animate: { rotate: [0, look.x * 10, look.x * 10, 0] }, transition: { duration: 1.3, times: [0, 0.2, 0.8, 1] } };

  return (
    <button ref={ref} type="button" className="buddy" aria-label="Sponge" onClick={onSelf}>
      <motion.span key={n} className="buddy__wrap" {...(wrap ?? {})}>
        <Mascot mood={sleepy ? "sleepy" : r ? REACT_MOOD[r] : "idle"} size={size} look={look} />
      </motion.span>
    </button>
  );
}
