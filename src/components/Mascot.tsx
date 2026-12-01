import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { animate, motion, useMotionValue, useReducedMotion, type TargetAndTransition, type Transition } from "motion/react";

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

export type Reaction = "wave" | "hop" | "worried" | "scrub" | "spin" | "look" | "nod" | "celebrate" | "sent";
type ReactEvt = { r: Reaction; x?: number; y?: number; el?: Element };

const listeners = new Set<(e: ReactEvt) => void>();

export function mascotReact(r: Reaction, at?: { x: number; y: number }) {
  listeners.forEach((l) => l({ r, ...at }));
}

const REACT_MOOD: Record<Reaction, MascotMood> = {
  wave: "wave", hop: "happy", worried: "worried", scrub: "scrub", spin: "happy", look: "idle", nod: "happy", celebrate: "happy", sent: "happy",
};
const SLEEP_AFTER_MS = 40000;
const MAX_BUBBLES = 30;
const SWIM_EASE = [0.5, 0, 0.2, 1] as const;
const TAPPABLE = "button, a, [role=button], [role=switch], input, select, textarea, label, .switch";
const TEXT_FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=file]), textarea";
const OVERLAY = ".modal__backdrop, .acctsheet__backdrop";
const DANGER = /\b(cancel|delete|remove|decline|reject|sign out|log out|disconnect|block|report)\b/i;

function classify(el: Element): Reaction {
  if (el.closest(".wolt")) return "wave";
  if (el.closest(".roletoggle")) return "spin";
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return "nod";
  if (el.matches("[role=switch], .switch")) return "nod";
  const text = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40);
  if (el.classList.contains("danger") || DANGER.test(text)) return "worried";
  if (el.classList.contains("btn") && !el.classList.contains("secondary")) return "hop";
  return "look";
}

type Bubble = { id: number; x: number; y: number; dx: number; dy: number; r: number; d: number };
type Fx = "spin" | "nod" | "shake" | "pop" | null;

const PAGES: Record<string, string> = {
  "/book": "scrub", "/bookings": "peek", "/messages": "chat", "/cleaners": "search",
  "/agent/jobs": "dash", "/agent/calendar": "hops", "/agent/referrals": "gift",
};
function pageKey(path: string) {
  if (path.startsWith("/cleaner/") || path.startsWith("/agent/job/")) return "inspect";
  if (path.startsWith("/reviews/")) return "read";
  if (path.startsWith("/confirmed/")) return "party";
  return PAGES[path] ?? "lap";
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const wait = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

// App companion. Lives in the header, but swims across the whole screen on an
// overlay: follows primary actions, perches on the field being typed in, laps on
// page changes, wanders when idle and dozes off when left alone.
export function MascotBuddy({ size = 40 }: { size?: number }) {
  const still = !!useReducedMotion();
  const slot = useRef<HTMLButtonElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const x = useMotionValue(0), y = useMotionValue(0), rot = useMotionValue(0);
  const [ready, setReady] = useState(false);
  const [mood, setMood] = useState<MascotMood>("idle");
  const [look, setLook] = useState<Look>(CENTER);
  const [fx, setFx] = useState<{ k: Fx; n: number }>({ k: null, n: 0 });
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const selfTap = useRef<() => void>();
  const routeLap = useRef<(path: string) => void>();
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useLayoutEffect(() => {
    setHost((slot.current?.closest(".phone") as HTMLElement | null) ?? document.body);
  }, []);

  useEffect(() => {
    const el = slot.current;
    if (!host || !el) return;
    const S = size;
    const s = {
      seq: 0, where: "home" as "home" | "away" | "perch", asleep: false, active: Date.now(), clickAt: 0, bubId: 0,
      nextWander: Date.now() + rand(12000, 18000), page: pageKey(pathRef.current),
    };
    const self = { i: 0, at: 0 };
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms);
      timers.add(t);
    };

    const box = () => host.getBoundingClientRect();
    const home = () => {
      const h = box(), r = el.getBoundingClientRect();
      return { x: r.left - h.left + (r.width - S) / 2, y: r.top - h.top + (r.height - S) / 2 };
    };
    const clampPt = (px: number, py: number) => {
      const h = box();
      return { x: Math.max(8, Math.min(h.width - S - 8, px)), y: Math.max(8, Math.min(h.height - S - 8, py)) };
    };
    const near = (t: Element) => {
      const r = t.getBoundingClientRect(), h = box(), hm = home();
      let ty = r.top - h.top - S - 2;
      if (ty < hm.y + S) ty = r.bottom - h.top + 2;
      return clampPt(r.left - h.left + r.width / 2 - S / 2, ty);
    };
    const center = () => ({ x: x.get() + S / 2, y: y.get() + S / 2 });
    const lookAt = (cx: number, cy: number) => {
      const h = box(), c = center();
      const dx = cx - h.left - c.x, dy = cy - h.top - c.y, len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };
    const bump = (k: Fx) => setFx((f) => ({ k, n: f.n + 1 }));

    const spawn = (list: Omit<Bubble, "id">[]) =>
      setBubbles((b) => [...b, ...list.map((o) => ({ ...o, id: ++s.bubId }))].slice(-MAX_BUBBLES));
    const trailBubble = () => {
      const c = center();
      spawn([{ x: c.x + rand(-6, 6), y: c.y + rand(0, 8), dx: rand(-10, 10), dy: rand(-34, -20), r: rand(2, 4.5), d: rand(0.9, 1.4) }]);
    };
    const burst = (n: number) => {
      const c = center();
      spawn(Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3), dist = rand(24, 42);
        return { x: c.x, y: c.y, dx: Math.cos(a) * dist, dy: Math.sin(a) * dist - 14, r: rand(2.5, 5), d: rand(0.8, 1.3) };
      }));
    };

    let trail = 0, trailUntil = 0;
    const swim = (tx: number, ty: number) => {
      const dx = tx - x.get(), dy = ty - y.get(), dist = Math.hypot(dx, dy);
      if (dist < 3) return 0;
      const d = Math.min(1.25, 0.45 + dist / 650);
      const tilt = (dx / dist) * 16;
      setLook({ x: dx / dist, y: dy / dist });
      animate(x, tx, { duration: d, ease: SWIM_EASE });
      animate(y, ty, { duration: d, ease: SWIM_EASE });
      animate(rot, [rot.get(), tilt, tilt, 0], { duration: d, times: [0, 0.25, 0.75, 1] });
      trailUntil = Date.now() + d * 1000;
      if (!trail) trail = window.setInterval(() => {
        if (Date.now() > trailUntil) { clearInterval(trail); trail = 0; return; }
        trailBubble();
      }, 85);
      return d * 1000;
    };

    const begin = () => { const id = ++s.seq; return () => s.seq === id; };
    const wake = () => {
      s.active = Date.now();
      s.nextWander = s.active + rand(12000, 18000);
      const woke = s.asleep;
      s.asleep = false;
      return woke;
    };
    const goHome = async (alive: () => boolean) => {
      const h = home();
      await wait(swim(h.x, h.y));
      if (!alive()) return;
      s.where = "home";
      setLook(CENTER);
    };
    const settle = async (alive: () => boolean, ms: number) => {
      await wait(ms);
      if (!alive()) return;
      setMood("idle");
      setLook(CENTER);
      if (s.where === "away") await goHome(alive);
    };
    const swimNear = async (t: Element | undefined, alive: () => boolean) => {
      if (!t) return true;
      const p = near(t);
      s.where = "away";
      setMood("idle");
      await wait(swim(p.x, p.y));
      return alive();
    };

    const play = async ({ r: req, x: cx, y: cy, el: target }: ReactEvt) => {
      const woke = wake();
      const alive = begin();
      const r: Reaction = woke && req === "look" ? "hop" : req;
      if (still) {
        setMood(REACT_MOOD[r]);
        await wait(1200);
        if (alive()) setMood("idle");
        return;
      }
      switch (r) {
        case "hop":
          if (!(await swimNear(target, alive))) return;
          setLook(CENTER); setMood("happy"); burst(8);
          return settle(alive, 1500);
        case "wave":
          if (!(await swimNear(target?.closest(".wolt button, .wolt a") ?? target, alive))) return;
          setLook(CENTER); setMood("wave");
          return settle(alive, 1700);
        case "spin":
          setMood("happy"); bump("spin"); burst(10);
          return settle(alive, 1100);
        case "worried":
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          setMood("worried"); bump("shake");
          return settle(alive, 1700);
        case "nod":
          setMood("happy"); bump("nod");
          return settle(alive, 900);
        case "scrub":
          setMood("scrub"); burst(6);
          return settle(alive, 1500);
        case "sent":
          setMood("happy"); bump("nod"); burst(6);
          return settle(alive, 1000);
        case "celebrate": {
          const h = box();
          s.where = "away"; setMood("idle");
          await wait(swim(h.width / 2 - S / 2, h.height * 0.38));
          if (!alive()) return;
          setLook(CENTER); setMood("happy"); bump("spin"); burst(14);
          await wait(700);
          if (!alive()) return;
          burst(10);
          return settle(alive, 1600);
        }
        default:
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          bump("pop");
          return settle(alive, 1400);
      }
    };

    // fractions of the screen -> top-left point, kept below the header
    const pt = (fx: number, fy: number) => {
      const h = box(), hm = home();
      return clampPt(h.width * fx - S / 2, Math.max(hm.y + S + 16, h.height * fy));
    };
    const go = async (p: { x: number; y: number }, alive: () => boolean, pause = 0) => {
      await wait(swim(p.x, p.y) + pause);
      return alive();
    };
    const stream = (n: number, every: number) => {
      for (let i = 0; i < n; i++) later(trailBubble, i * every);
    };

    // each page has its own entrance
    const arrive = async (page: string) => {
      wake();
      if (still) return;
      const alive = begin();
      s.where = "away"; setMood("idle");
      const h = box();
      switch (page) {
        case "scrub": {
          if (!(await go(pt(0.3, 0.62), alive))) return;
          setMood("scrub"); burst(6);
          if (!(await go(pt(0.66, 0.64), alive, 700))) return;
          break;
        }
        case "peek": {
          const p = pt(1, 0.4);
          if (!(await go({ x: h.width - S * 0.55, y: p.y }, alive))) return;
          setLook({ x: -1, y: 0 }); setMood("wave");
          await wait(1500);
          if (!alive()) return;
          break;
        }
        case "chat": {
          if (!(await go(pt(0.7, 0.55), alive))) return;
          setLook({ x: -0.3, y: -0.8 }); setMood("happy"); stream(9, 120);
          await wait(1300);
          if (!alive()) return;
          break;
        }
        case "search": {
          const route: [number, number, number][] = [[0.18, 0.34, 1], [0.8, 0.44, -1], [0.22, 0.56, 1]];
          for (const [fx, fy, dir] of route) {
            if (!(await go(pt(fx, fy), alive))) return;
            setLook({ x: dir, y: 0.3 });
            await wait(420);
            if (!alive()) return;
          }
          setMood("happy"); burst(6);
          await wait(700);
          if (!alive()) return;
          break;
        }
        case "inspect": {
          const c = pt(0.5, 0.42), r = 34, n = 13;
          if (!(await go(c, alive))) return;
          const ring = Array.from({ length: n }, (_, i) => (i / (n - 1)) * Math.PI * 2);
          animate(x, ring.map((a) => c.x + Math.sin(a) * r), { duration: 1.2, ease: "easeInOut" });
          animate(y, ring.map((a) => c.y - (1 - Math.cos(a)) * r * 0.6), { duration: 1.2, ease: "easeInOut" });
          stream(6, 180);
          await wait(1250);
          if (!alive()) return;
          setLook(CENTER); setMood("happy"); bump("nod");
          await wait(900);
          if (!alive()) return;
          break;
        }
        case "read": {
          for (const fy of [0.34, 0.44]) {
            if (!(await go(pt(0.14, fy), alive))) return;
            if (!(await go(pt(0.84, fy), alive, 150))) return;
          }
          setMood("happy"); bump("nod");
          await wait(700);
          if (!alive()) return;
          break;
        }
        case "dash": {
          for (let i = 0; i < 3; i++) {
            if (!(await go(pt(rand(0.15, 0.85), rand(0.3, 0.6)), alive, 120))) return;
          }
          setMood("scrub"); burst(8);
          await wait(900);
          if (!alive()) return;
          break;
        }
        case "hops": {
          for (const fx of [0.22, 0.5, 0.78]) {
            if (!(await go(pt(fx, 0.42), alive))) return;
            setMood("happy"); bump("nod"); burst(3);
            await wait(380);
            if (!alive()) return;
          }
          break;
        }
        case "gift": {
          if (!(await go(pt(0.5, 0.4), alive))) return;
          setLook(CENTER); setMood("happy"); bump("spin"); burst(16);
          await wait(900);
          if (!alive()) return;
          setMood("wave");
          await wait(1300);
          if (!alive()) return;
          break;
        }
        case "party":
          return play({ r: "celebrate" });
        default: {
          if (!(await go(pt(rand(0.2, 0.8), rand(0.3, 0.5)), alive))) return;
          burst(5);
          await wait(250);
          if (!alive()) return;
        }
      }
      setMood("idle"); setLook(CENTER);
      await goHome(alive);
    };

    // and its own idle habit
    const wander = async () => {
      const alive = begin();
      const page = s.page;
      const h = box();
      s.where = "away"; setMood("idle");
      for (let i = 0; i < 2; i++) {
        let p = pt(rand(0.12, 0.88), rand(0.3, 0.72));
        if (page === "scrub") p = pt(rand(0.15, 0.85), rand(0.66, 0.82));
        if (page === "peek") p = { x: i ? S * -0.45 : h.width - S * 0.55, y: pt(0, rand(0.35, 0.65)).y };
        if (page === "search" || page === "read") p = pt(i ? 0.82 : 0.18, rand(0.35, 0.6));
        if (!(await go(p, alive))) return;
        if (page === "scrub") { setMood("scrub"); burst(4); }
        else if (page === "peek") { setLook({ x: i ? 1 : -1, y: 0 }); setMood("wave"); }
        else if (page === "chat") { setLook({ x: 0, y: -1 }); stream(7, 140); }
        else if (page === "search" || page === "read") setLook({ x: i ? -1 : 1, y: 0.4 });
        else { setLook({ x: rand(-1, 1), y: rand(-0.3, 0.6) }); trailBubble(); }
        await wait(rand(1300, 2000));
        if (!alive()) return;
        setMood("idle");
      }
      setLook(CENTER);
      await goHome(alive);
      if (alive()) s.nextWander = Date.now() + rand(10000, 16000);
    };

    const perchOn = (t: Element) => {
      const r = t.getBoundingClientRect(), h = box();
      return clampPt(r.right - h.left - S * 0.85, r.top - h.top - S * 0.78);
    };
    const free = (t: Element | null) => (t && !t.closest(OVERLAY) ? t : undefined);

    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || el.contains(t)) return;
      const hit = t.closest(TAPPABLE);
      if (!hit || hit.matches(TEXT_FIELD)) return;
      s.clickAt = Date.now();
      play({ r: classify(hit), x: e.clientX, y: e.clientY, el: free(hit) });
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || !t.matches(TEXT_FIELD) || !free(t)) return;
      wake();
      const alive = begin();
      if (still) return;
      const p = perchOn(t);
      s.where = "perch"; setMood("idle");
      wait(swim(p.x, p.y)).then(() => { if (alive()) setLook({ x: -0.55, y: 0.85 }); });
    };
    const onFocusOut = () => later(() => {
      if (s.where !== "perch" || document.activeElement?.matches(TEXT_FIELD)) return;
      void goHome(begin());
    }, 120);
    let typedAt = 0;
    const onInput = (e: Event) => {
      if (s.where !== "perch" || !(e.target instanceof Element) || !e.target.matches(TEXT_FIELD)) return;
      const now = Date.now();
      s.active = now;
      if (now - typedAt < 220) return;
      typedAt = now;
      trailBubble();
      bump("pop");
    };
    let scrollRaf = 0;
    const onScroll = () => {
      if (s.where !== "perch" || scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        const a = document.activeElement;
        if (s.where !== "perch" || !a?.matches(TEXT_FIELD)) return;
        const p = perchOn(a);
        animate(x, p.x, { duration: 0.2 });
        animate(y, p.y, { duration: 0.2 });
      });
    };

    const tick = window.setInterval(() => {
      if (document.hidden || s.asleep || s.where !== "home" || still) return;
      if (document.querySelector(OVERLAY)) return;
      const now = Date.now();
      if (now - s.active > SLEEP_AFTER_MS) {
        s.asleep = true;
        begin();
        setMood("sleepy"); setLook(CENTER);
        return;
      }
      if (now >= s.nextWander && now - s.active > 12000) void wander();
    }, 1000);

    const place = () => {
      if (s.where !== "home") return;
      const p = home();
      x.set(p.x); y.set(p.y);
    };
    place();
    setReady(true);
    const ro = new ResizeObserver(place);
    ro.observe(host);
    ro.observe(el.closest(".appbar") ?? el);

    selfTap.current = () => {
      const now = Date.now();
      self.i = now - self.at < 1500 ? (self.i + 1) % 3 : 0;
      self.at = now;
      if (self.i === 2) void arrive(s.page);
      else void play({ r: self.i ? "spin" : "hop" });
    };
    // after a tap, let the tap reaction play out before the page entrance
    routeLap.current = (path: string) => {
      s.page = pageKey(path);
      const token = s.active;
      const delay = Math.max(0, s.clickAt + 1400 - Date.now());
      later(() => { if (s.active === token) void arrive(s.page); }, delay);
    };

    listeners.add(play);
    document.addEventListener("click", onClick, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("input", onInput, true);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      s.seq++;
      listeners.delete(play);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("scroll", onScroll, true);
      clearInterval(tick); clearInterval(trail); cancelAnimationFrame(scrollRaf);
      timers.forEach(clearTimeout);
      ro.disconnect();
    };
  }, [host, still, size, x, y, rot]);

  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) { firstPath.current = false; return; }
    routeLap.current?.(pathname);
  }, [pathname]);

  let wrap: { animate: TargetAndTransition; transition: Transition } | null = null;
  if (!still && fx.k === "spin") wrap = { animate: { rotate: [0, 360], scale: [1, 1.2, 1] }, transition: { duration: 0.8, ease: "easeInOut" } };
  else if (!still && fx.k === "nod") wrap = { animate: { y: [0, 4, -3, 0] }, transition: { duration: 0.5, ease: "easeOut" } };
  else if (!still && fx.k === "shake") wrap = { animate: { x: [0, -4, 4, -3, 3, 0] }, transition: { duration: 0.5 } };
  else if (!still && fx.k === "pop") wrap = { animate: { scale: [1, 1.12, 1] }, transition: { duration: 0.28 } };

  return (
    <>
      <button ref={slot} type="button" className="buddy" style={{ width: size, height: size }}
        aria-label="Sponge" onClick={() => selfTap.current?.()} />
      {host && createPortal(
        <div className="swimlayer" aria-hidden="true">
          {bubbles.map((b) => (
            <motion.span key={b.id} className="swimbub" style={{ width: b.r * 2, height: b.r * 2 }}
              initial={{ x: b.x - b.r, y: b.y - b.r, opacity: 0, scale: 0.4 }}
              animate={{ x: b.x - b.r + b.dx, y: b.y - b.r + b.dy, opacity: [0, 0.9, 0], scale: 1 }}
              transition={{ duration: b.d, ease: "easeOut" }}
              onAnimationComplete={() => setBubbles((l) => l.filter((o) => o.id !== b.id))} />
          ))}
          <motion.div className="swimmer" style={{ x, y, rotate: rot, opacity: ready ? 1 : 0 }}>
            <motion.span key={fx.n} className="buddy__wrap" {...(wrap ?? {})}>
              <Mascot mood={mood} size={size} look={look} />
            </motion.span>
          </motion.div>
        </div>,
        host,
      )}
    </>
  );
}
