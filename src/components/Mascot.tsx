import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useLocation } from "react-router-dom";

export type MascotMood = "idle" | "happy" | "scrub" | "sleepy" | "worried" | "wave";

const BODY = "#ffc94d";
const BODY_SHADE = "#f0b232";
const PORE = "#e3a21f";
const SCRUB = "#0e7c7b";
const SCRUB_LIGHT = "#2bb3a8";
const SCRUB_DARK = "#0a5e5d";
const INK = "#0f1b24";
const CHEEK = "#f28c6b";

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

const LAYER = { className: "msc__layer", viewBox: "0 0 120 120", "aria-hidden": true } as const;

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
  const blinks = mood === "idle" || mood === "wave" || mood === "worried";
  const bubbleCount = mood === "scrub" ? 6 : mood === "happy" ? 5 : mood === "sleepy" || mood === "worried" ? 0 : 2;
  const u = size / 120;

  return (
    <span
      className={`msc msc--${mood}${className ? " " + className : ""}`}
      style={{ width: size, height: size, ...style }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      {shadow && <span className="msc__shadow" />}
      <span className="msc__body">
        <svg {...LAYER}>
          <rect x="20" y="70" width="9" height="19" rx="4.5" fill={BODY_SHADE} transform="rotate(28 24.5 72)" />
        </svg>
        <span className="msc__arm">
          <svg {...LAYER}><rect x="91" y="70" width="9" height="19" rx="4.5" fill={BODY_SHADE} /></svg>
        </span>
        <svg {...LAYER}>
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
          <ellipse cx="39" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity="0.45" />
          <ellipse cx="81" cy="78" rx="4.6" ry="2.7" fill={CHEEK} opacity="0.45" />
          <Mouth mood={mood} />
          {mood === "worried" && (
            <>
              <g stroke={INK} strokeWidth="2.2" strokeLinecap="round">
                <path d="M42 58 L52 60.5" />
                <path d="M78 58 L68 60.5" />
              </g>
              <path d="M92 56 C92 56 88 61.5 88 64 C88 66.2 89.8 68 92 68 C94.2 68 96 66.2 96 64 C96 61.5 92 56 92 56 Z" fill={SCRUB_LIGHT} opacity="0.9" />
            </>
          )}
        </svg>
        <span className={"msc__eyes" + (blinks ? " msc__eyes--blink" : "")}>
          <span className="msc__look" style={blinks ? { transform: `translate(${look.x * 2.8 * u}px, ${look.y * 2.2 * u}px)` } : undefined}>
            <svg {...LAYER}><EyesSvg mood={mood} /></svg>
          </span>
        </span>
      </span>
      {mood === "sleepy" && (
        <span className="msc__zz">
          <svg {...LAYER}>
            <g fill="none" stroke={SCRUB} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M98 22 h8 l-8 9 h8" />
              <path d="M110 10 h5 l-5 6 h5" />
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

function classify(el: Element): Reaction {
  if (el.closest(".wolt, .tabbar")) return "wave";
  if (el.closest(".roletoggle")) return "spin";
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return "nod";
  if (el.matches("[role=switch], .switch")) return "nod";
  const text = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40);
  if (el.classList.contains("danger") || DANGER.test(text)) return "worried";
  if (el.classList.contains("btn") && !el.classList.contains("secondary")) return "hop";
  return "look";
}

const PAGES: Record<string, string> = {
  "/book": "scrub", "/bookings": "lazy", "/messages": "chat", "/cleaners": "search",
  "/agent/jobs": "dash", "/agent/calendar": "hops", "/agent/referrals": "gift",
};
function pageKey(path: string) {
  if (path.startsWith("/cleaner/") || path.startsWith("/agent/job/")) return "inspect";
  if (path.startsWith("/reviews/")) return "read";
  if (path.startsWith("/confirmed/")) return "party";
  return PAGES[path] ?? "lap";
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const SPONGE = 130;      // sponge size in the pool, px
const SURF = 56;        // water surface, px below the pool's top edge
const SINK = 70;         // water bodies extend this far below the pool so tilting never shows a gap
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

// Bottom-of-screen pool: the sponge floats in a ring, waves roll, the water
// levels against gravity when the phone tilts and the sponge drifts downhill.
// It hops, splashes, dives and blows bubbles in response to what you do.
export function SpongePool() {
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const floater = useRef<HTMLDivElement>(null);
  const act = useRef<HTMLDivElement>(null);
  const fx = useRef<HTMLDivElement>(null);
  const [mood, setMood] = useState<MascotMood>("idle");
  const [look, setLook] = useState<Look>(CENTER);
  const api = useRef<{ arrive: (p: string) => void; clickAt: number } | null>(null);

  useEffect(() => {
    const el = root.current, b = back.current, f = front.current, fl = floater.current, a = act.current, fxl = fx.current;
    if (!el || !b || !f || !fl || !a || !fxl) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms);
      timers.add(t);
    };
    const s = { active: Date.now(), asleep: false, seq: 0, nextHabit: Date.now() + rand(9000, 14000), page: pageKey(location.pathname) };
    const ph = { x: 0, v: 0, ang: 0, target: 0, tilt: false, raf: 0, last: 0 };

    const apply = () => {
      const t = (ph.ang * Math.PI) / 180;
      const S = el.clientHeight - SURF;
      const y = (ph.x - S * Math.sin(t)) * Math.tan(t) + S * (1 - Math.cos(t));
      const rot = `rotate(${ph.ang.toFixed(2)}deg)`;
      b.style.transform = rot;
      f.style.transform = rot;
      fl.style.transform = `translate3d(${ph.x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${(ph.ang * 0.8 + ph.v * 0.025).toFixed(2)}deg)`;
    };
    const maxX = () => el.clientWidth / 2 - SPONGE * 0.62;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - ph.last) / 1000 || 0.016);
      ph.last = now;
      ph.ang += (ph.target - ph.ang) * (1 - Math.exp(-dt * 7));
      const acc = ph.tilt ? -Math.sin((ph.ang * Math.PI) / 180) * 1400 : -ph.x * 7;
      ph.v = (ph.v + acc * dt) * Math.exp(-dt * (ph.tilt ? 1.4 : 2.6));
      ph.x += ph.v * dt;
      const m = maxX();
      if (Math.abs(ph.x) > m) {
        const hit = Math.abs(ph.v);
        ph.x = Math.sign(ph.x) * m;
        ph.v = -ph.v * 0.42;
        if (hit > 160) splash(Math.min(1, hit / 600), 0.5);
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
    const surfaceY = () => {
      const t = (ph.ang * Math.PI) / 180, S = el.clientHeight - SURF;
      return SURF + (ph.x - S * Math.sin(t)) * Math.tan(t) + S * (1 - Math.cos(t));
    };
    function splash(power = 1, spread = 1) {
      if (still) return;
      const y = surfaceY() + 4;
      const n = Math.round(6 + power * 8);
      for (let i = 0; i < n; i++) {
        const dir = i % 2 ? 1 : -1;
        const dx = dir * rand(18, 64) * spread * (0.6 + power * 0.5);
        const h = rand(26, 70) * (0.5 + power * 0.7);
        const sz = rand(5, 10);
        spawn("pool__drop", ph.x + dir * rand(14, 34), y, [
          { transform: "translate(0,0) scale(.6)", opacity: 0.95 },
          { transform: `translate(${dx * 0.55}px, ${-h}px) scale(1)`, opacity: 1, offset: 0.45, easing: "ease-in" },
          { transform: `translate(${dx}px, ${16}px) scale(.7)`, opacity: 0 },
        ], rand(620, 900), sz);
      }
      for (let i = 0; i < 2; i++) {
        later(() => spawn("pool__ripple", ph.x, surfaceY() + 6, [
          { transform: "scale(.35)", opacity: 0.9 },
          { transform: `scale(${2.2 + power})`, opacity: 0 },
        ], 1000), i * 180);
      }
    }
    const bubbles = (n: number, gap = 140) => {
      if (still) return;
      for (let i = 0; i < n; i++) {
        later(() => {
          const sz = rand(6, 13);
          spawn("pool__bub", ph.x + rand(-26, 26), surfaceY() - SPONGE * 0.45, [
            { transform: "translate(0,0) scale(.5)", opacity: 0 },
            { transform: `translate(${rand(-8, 8)}px, -18px) scale(1)`, opacity: 0.95, offset: 0.2 },
            { transform: `translate(${rand(-16, 16)}px, ${-rand(70, 120)}px) scale(1.1)`, opacity: 0 },
          ], rand(1200, 1800), sz);
        }, i * gap);
      }
    };

    const moveAct = (kf: Keyframe[], ms: number, easing = "ease-out") => {
      a.getAnimations().forEach((x) => x.cancel());
      return a.animate(kf, { duration: ms, easing });
    };
    const jump = (h: number, ms: number, spin = 0, power = 1) => {
      moveAct([
        { transform: "translateY(0) scale(1,1) rotate(0deg)" },
        { transform: "translateY(7px) scale(1.12,.86) rotate(0deg)", offset: 0.14 },
        { transform: `translateY(${-h}px) scale(.94,1.08) rotate(${spin / 2}deg)`, offset: 0.48, easing: "ease-in" },
        { transform: `translateY(9px) scale(1.1,.9) rotate(${spin}deg)`, offset: 0.8 },
        { transform: `translateY(0) scale(1,1) rotate(${spin}deg)` },
      ], ms);
      splash(power * 0.35, 0.6);
      later(() => splash(power), ms * 0.78);
    };
    const dive = (ms = 1500) => {
      moveAct([
        { transform: "translateY(0)" },
        { transform: "translateY(38px)", offset: 0.28 },
        { transform: "translateY(32px)", offset: 0.7 },
        { transform: "translateY(0)" },
      ], ms, "ease-in-out");
      later(() => bubbles(5, 90), ms * 0.25);
    };
    const wiggle = (ms = 900) => moveAct([
      { transform: "rotate(0deg)" }, { transform: "rotate(-14deg)" }, { transform: "rotate(14deg)" },
      { transform: "rotate(-10deg)" }, { transform: "rotate(10deg)" }, { transform: "rotate(0deg)" },
    ], ms, "ease-in-out");

    const begin = () => { const id = ++s.seq; return () => s.seq === id; };
    const moodFor = (m: MascotMood, ms: number, alive: () => boolean) => {
      setMood(m);
      later(() => { if (alive()) { setMood("idle"); setLook(CENTER); } }, ms);
    };
    const wake = () => {
      s.active = Date.now();
      s.nextHabit = s.active + rand(9000, 14000);
      const woke = s.asleep;
      s.asleep = false;
      if (woke) el.classList.remove("pool--sleep");
      return woke;
    };
    const lookAt = (cx: number, cy: number) => {
      const r = fl.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2), len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };

    const play = ({ r: req, x: cx, y: cy }: ReactEvt) => {
      const woke = wake();
      const alive = begin();
      const r: Reaction = woke && req === "look" ? "hop" : req;
      if (still) { moodFor(r === "worried" ? "worried" : r === "wave" ? "wave" : r === "scrub" ? "scrub" : "happy", 1200, alive); return; }
      switch (r) {
        case "hop": moodFor("happy", 1400, alive); jump(72, 900); break;
        case "celebrate": moodFor("happy", 2200, alive); jump(130, 1300, 360, 1.4); later(() => bubbles(6, 80), 1100); break;
        case "sent": moodFor("happy", 1100, alive); jump(36, 650, 0, 0.6); bubbles(3); break;
        case "spin": moodFor("happy", 1200, alive); jump(48, 900, 360, 0.8); break;
        case "nod": moodFor("happy", 800, alive); jump(18, 480, 0, 0.35); break;
        case "worried":
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          moodFor("worried", 1700, alive); dive(1600); break;
        case "wave": moodFor("wave", 1900, alive); bubbles(2); break;
        case "scrub": moodFor("scrub", 1500, alive); wiggle(1000); bubbles(6, 110); break;
        default:
          if (cx != null && cy != null) setLook(lookAt(cx, cy));
          later(() => { if (alive()) setLook(CENTER); }, 1300);
      }
    };

    // each page has its own entrance
    const arrive = (page: string) => {
      wake();
      el.dataset.page = page;
      s.page = page;
      if (still) return;
      const alive = begin();
      const seq = (steps: [number, () => void][]) => steps.forEach(([ms, fn]) => later(() => { if (alive()) fn(); }, ms));
      switch (page) {
        case "scrub":
          moodFor("scrub", 1800, alive); push(260); wiggle(1100); bubbles(5, 120);
          seq([[700, () => push(-320)]]);
          break;
        case "lazy":
          moodFor("sleepy", 2600, alive); push(-150);
          break;
        case "chat":
          setLook({ x: -0.2, y: -1 }); moodFor("happy", 1700, alive); bubbles(9, 120);
          break;
        case "search":
          setLook({ x: -1, y: 0 }); push(-300);
          seq([[900, () => { setLook({ x: 1, y: 0 }); push(460); }], [1800, () => { setLook(CENTER); setMood("happy"); jump(30, 600, 0, 0.5); }], [2600, () => setMood("idle")]]);
          break;
        case "inspect":
          setLook({ x: 0, y: -1 });
          seq([[500, () => { setMood("happy"); jump(22, 520, 0, 0.4); }], [1500, () => { setMood("idle"); setLook(CENTER); }]]);
          break;
        case "read":
          setLook({ x: -1, y: -0.4 });
          seq([[600, () => setLook({ x: 1, y: -0.4 })], [1200, () => setLook({ x: -1, y: -0.2 })], [1800, () => setLook(CENTER)]]);
          break;
        case "party":
          play({ r: "celebrate" });
          break;
        case "dash":
          moodFor("scrub", 1600, alive); push(380);
          seq([[380, () => push(-620)], [760, () => push(560)], [1140, () => splash(0.6)]]);
          break;
        case "hops":
          setMood("happy");
          seq([[0, () => jump(34, 520, 0, 0.5)], [560, () => jump(44, 560, 0, 0.6)], [1160, () => jump(58, 620, 0, 0.8)], [1900, () => setMood("idle")]]);
          break;
        case "gift":
          moodFor("happy", 1500, alive); jump(100, 1100, 360, 1.2);
          seq([[1300, () => setMood("wave")], [2900, () => setMood("idle")]]);
          break;
        default:
          moodFor("happy", 900, alive); jump(26, 560, 0, 0.45);
      }
    };

    // and its own idle habit
    const habit = () => {
      const alive = begin();
      switch (s.page) {
        case "scrub": moodFor("scrub", 1400, alive); wiggle(900); bubbles(4); break;
        case "lazy": push(rand(-1, 1) > 0 ? 120 : -120); break;
        case "chat": setLook({ x: 0, y: -1 }); bubbles(7, 130); later(() => { if (alive()) setLook(CENTER); }, 1200); break;
        case "search": setLook({ x: -1, y: 0.2 }); later(() => { if (alive()) setLook({ x: 1, y: 0.2 }); }, 900); later(() => { if (alive()) setLook(CENTER); }, 1800); break;
        case "dash": push(rand(-1, 1) > 0 ? 420 : -420); break;
        case "hops": case "gift": moodFor("happy", 800, alive); jump(30, 560, 0, 0.45); break;
        default: bubbles(3); push(rand(-140, 140));
      }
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

    const onClick = (e: MouseEvent) => {
      askTilt();
      const t = e.target as Element | null;
      if (!t) return;
      if (t.closest(".pool__hit")) return;
      const hit = t.closest(TAPPABLE);
      if (!hit || hit.matches(TEXT_FIELD) || hit.closest(OVERLAY)) return;
      if (api.current) api.current.clickAt = Date.now();
      play({ r: classify(hit), x: e.clientX, y: e.clientY });
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || !t.matches(TEXT_FIELD) || t.closest(OVERLAY)) return;
      wake();
      const r = t.getBoundingClientRect();
      setLook(lookAt(r.left + r.width / 2, r.top + r.height / 2));
    };
    const onFocusOut = () => later(() => { if (!document.activeElement?.matches(TEXT_FIELD)) setLook(CENTER); }, 150);
    let typedAt = 0;
    const onInput = (e: Event) => {
      if (!(e.target instanceof Element) || !e.target.matches(TEXT_FIELD)) return;
      const now = Date.now();
      s.active = now;
      if (now - typedAt < 260) return;
      typedAt = now;
      bubbles(1);
    };

    const tick = window.setInterval(() => {
      if (document.hidden || s.asleep || still || document.querySelector(OVERLAY)) return;
      const now = Date.now();
      if (now - s.active > SLEEP_AFTER_MS) {
        s.asleep = true;
        begin();
        el.classList.add("pool--sleep");
        setMood("sleepy"); setLook(CENTER);
        return;
      }
      if (now >= s.nextHabit) { s.nextHabit = now + rand(10000, 16000); habit(); }
    }, 1000);

    const ro = new ResizeObserver(() => { ph.x = clamp(ph.x, -maxX(), maxX()); apply(); });
    ro.observe(el);

    el.dataset.page = s.page;
    api.current = { arrive, clickAt: 0 };
    listeners.add(play);
    document.addEventListener("click", onClick, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("input", onInput, true);
    (el as HTMLDivElement & { __tap?: () => void }).__tap = () => {
      askTilt();
      play({ r: s.asleep ? "hop" : Math.random() < 0.3 ? "celebrate" : "hop" });
    };
    return () => {
      s.seq++;
      listeners.delete(play);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("input", onInput, true);
      window.removeEventListener("deviceorientation", onOrient);
      clearInterval(tick);
      cancelAnimationFrame(ph.raf);
      timers.forEach(clearTimeout);
      ro.disconnect();
      api.current = null;
    };
  }, []);

  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) { firstPath.current = false; return; }
    const p = api.current;
    if (!p) return;
    const delay = Math.max(0, p.clickAt + 950 - Date.now());
    const t = window.setTimeout(() => api.current?.arrive(pageKey(pathname)), delay);
    return () => clearTimeout(t);
  }, [pathname]);

  return (
    <div ref={root} className="pool" aria-hidden="true" style={{ ["--surf" as string]: `${SURF}px`, ["--sink" as string]: `${SINK}px` }}>
      <div ref={back} className="pool__layer">
        <div className="pool__slosh">
          <Wave cls="pool__wave--back" />
          <span className="pool__body pool__body--back" />
        </div>
      </div>
      <div ref={floater} className="pool__floater" style={{ width: SPONGE, height: SPONGE, marginLeft: -SPONGE / 2, top: SURF - SPONGE * (RING.cy / 120) + 4 }}>
        <div className="pool__bob">
          <div ref={act} className="pool__act">
            <Ring front={false} />
            <Mascot mood={mood} size={SPONGE} look={look} shadow={false} className="msc--float" />
            <Ring front />
          </div>
        </div>
        <button type="button" className="pool__hit" tabIndex={-1} aria-label="Sponge"
          onClick={() => (root.current as (HTMLDivElement & { __tap?: () => void }) | null)?.__tap?.()} />
      </div>
      <div ref={front} className="pool__layer pool__layer--front">
        <div className="pool__slosh">
          <Wave cls="pool__wave--front" />
          <span className="pool__body pool__body--front" />
        </div>
      </div>
      <div ref={fx} className="pool__fx" />
    </div>
  );
}
