// Sounds + vibration for key moments (spec Phase 2 · 2D). Best-effort: never throws.
export type Moment = "booked" | "sparkling" | "star" | "accepted" | "done" | "refreshed";
export type FeelPrefs = { sound: boolean; vibrate: boolean };

const KEY = "cind-feel";
const TABLE: Record<Moment, { buzz: "buzz" | "tick" | null; chime: boolean }> = {
  booked:    { buzz: "buzz", chime: true },
  sparkling: { buzz: "buzz", chime: true },
  star:      { buzz: "tick", chime: false },
  accepted:  { buzz: "buzz", chime: false },
  done:      { buzz: "buzz", chime: true },
  refreshed: { buzz: "tick", chime: false },
};
const PATTERN: Record<"buzz" | "tick", number | number[]> = { buzz: [18, 60, 32], tick: 8 };
// A realtime echo can land right after the screen already celebrated: don't double up.
const GAP_MS = 1500;
let lastBuzz = 0;
let lastChime = 0;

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
  localStorage.setItem(KEY, JSON.stringify(p));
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
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// iOS only starts audio inside a tap: warm the context on taps until it runs.
if (typeof window !== "undefined") {
  const unlock = () => {
    if (!getFeelPrefs().sound) return;
    if (audio()?.state === "running") window.removeEventListener("pointerdown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
}

function chime() {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + 0.01;
  const out = c.createGain();
  out.gain.value = 0.16;
  out.connect(c.destination);
  for (const [freq, at] of [[1318.5, 0], [1760, 0.09]] as const) {
    const o = c.createOscillator();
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
}

export function feel(m: Moment) {
  const { buzz, chime: ring } = TABLE[m];
  const p = getFeelPrefs();
  const now = Date.now();
  try {
    if (buzz && p.vibrate && canVibrate && now - lastBuzz > GAP_MS) {
      lastBuzz = now;
      navigator.vibrate(PATTERN[buzz]);
    }
    if (ring && p.sound && now - lastChime > GAP_MS) {
      lastChime = now;
      chime();
    }
  } catch {
    /* feedback is optional */
  }
}
