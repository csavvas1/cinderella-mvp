// Sounds + vibration for key moments (spec Phase 2 · 2D). Best-effort: never throws.
export type Moment = "booked" | "sparkling" | "star" | "accepted" | "done" | "refreshed" | "levelup";
export type FeelPrefs = { sound: boolean; vibrate: boolean };

const KEY = "cind-feel";
const TABLE: Record<Moment, { buzz: "buzz" | "tick" | null; chime: boolean }> = {
  booked:    { buzz: "buzz", chime: true },
  sparkling: { buzz: "buzz", chime: true },
  star:      { buzz: "tick", chime: false },
  accepted:  { buzz: "buzz", chime: false },
  done:      { buzz: "buzz", chime: true },
  refreshed: { buzz: "tick", chime: false },
  levelup:   { buzz: "buzz", chime: true },
};
const PATTERN: Record<"buzz" | "tick", number | number[]> = { buzz: [18, 60, 32], tick: 12 };
// A realtime echo can land right after the screen already celebrated: don't double up.
const GAP_MS = 1500;
const last: Partial<Record<Moment, number>> = {};

export const canVibrate = typeof navigator !== "undefined" && "vibrate" in navigator;

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function getFeelPrefs(): FeelPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<FeelPrefs>;
    return { sound: p.sound !== false, vibrate: p.vibrate !== false };
  } catch {
    return { sound: true, vibrate: true };
  }
}

export function setFeelPrefs(p: FeelPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private-mode Safari can throw */
  }
}

type AudioWin = Window & { webkitAudioContext?: typeof AudioContext };
type AudioNav = Navigator & { audioSession?: { type: string } };
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as AudioWin).webkitAudioContext;
    if (!AC) return null;
    // iOS 17+: "ambient" keeps web audio silent when the ringer switch is off.
    const nav = navigator as AudioNav;
    if (nav.audioSession) nav.audioSession.type = "ambient";
    const c = new AC();
    // Re-arm the tap unlock whenever iOS suspends/interrupts the context.
    c.onstatechange = () => (c.state === "running" ? disarm() : arm());
    ctx = c;
    if (c.state === "running") disarm();
  }
  // Covers iOS "interrupted" after backgrounding, not just "suspended".
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  return ctx;
}

// iOS only starts audio inside a user activation (not pointerdown): warm the context until it runs.
const UNLOCK_EVENTS = ["pointerup", "touchend", "click", "keydown"] as const;
let armed = false;

function unlock() {
  try {
    if (getFeelPrefs().sound) audio();
  } catch {
    /* feedback is optional */
  }
}

function arm() {
  if (armed) return;
  armed = true;
  for (const e of UNLOCK_EVENTS) window.addEventListener(e, unlock, true);
}

function disarm() {
  if (!armed) return;
  armed = false;
  for (const e of UNLOCK_EVENTS) window.removeEventListener(e, unlock, true);
}

if (typeof window !== "undefined") arm();

function chime() {
  const c = audio();
  if (!c) return;
  // Notes scheduled on a non-running context would play late, on the next tap.
  if (c.state !== "running") return;
  const t0 = c.currentTime + 0.01;
  const out = c.createGain();
  out.gain.value = 0.16;
  out.connect(c.destination);
  let o: OscillatorNode | null = null;
  for (const [freq, at] of [[1318.5, 0], [1760, 0.09]] as const) {
    o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0 + at);
    g.gain.linearRampToValueAtTime(1, t0 + at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + at + 0.45);
    o.connect(g).connect(out);
    o.start(t0 + at);
    o.stop(t0 + at + 0.5);
  }
  if (o) o.onended = () => out.disconnect();
}

export function feel(m: Moment) {
  try {
    const { buzz, chime: ring } = TABLE[m];
    const now = Date.now();
    if (buzz === "buzz" || ring) {
      if (now - (last[m] ?? 0) < GAP_MS) return;
      last[m] = now;
    }
    const p = getFeelPrefs();
    if (buzz && p.vibrate && canVibrate) navigator.vibrate(PATTERN[buzz]);
    if (ring && p.sound) chime();
  } catch {
    /* feedback is optional */
  }
}
