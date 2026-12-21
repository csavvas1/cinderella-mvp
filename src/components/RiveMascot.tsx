import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { reducedMotion } from "../lib/feel";

// Order matches the state machine's `mood` number input (mascot-rive/meta.json).
export const RIVE_MOODS = ["MoodIdle", "Talk", "SadCry", "Frozen", "Sleepy", "Shocked", "Judging", "Dance", "OnFire", "CoverEyes"] as const;
export const RIVE_ACTS = ["cheer", "wrongShake", "celebrate", "streakIgnite", "wave", "point", "thumbsUp", "wink", "tapSquish", "faint", "trophy"] as const;
export type RiveMood = (typeof RIVE_MOODS)[number];
export type RiveAct = (typeof RIVE_ACTS)[number];

const SM = "State Machine 1";
const BASE = "/mascot/";

type Input = { name: string; value: number; fire: () => void };
type RiveInst = {
  stateMachineInputs(sm: string): Input[] | null;
  play(): void;
  pause(): void;
  cleanup(): void;
  resizeDrawingSurfaceToCanvas(): void;
};
type RiveNS = { Rive: new (o: object) => RiveInst; RuntimeLoader: { setWasmUrl(u: string): void } };

let loading: Promise<{ rive: RiveNS; buffer: ArrayBuffer }> | null = null;

export function preloadRive() {
  if (!loading) {
    const w = window as unknown as { rive?: RiveNS };
    const script = new Promise<RiveNS>((ok, fail) => {
      if (w.rive) return ok(w.rive);
      const s = document.createElement("script");
      s.src = BASE + "rive.js";
      s.async = true;
      s.onload = () => (w.rive ? ok(w.rive) : fail(new Error("rive.js")));
      s.onerror = () => fail(new Error("rive.js"));
      document.head.appendChild(s);
    });
    const file = fetch(BASE + "mascot.riv").then((r) => {
      if (!r.ok) throw new Error("mascot.riv");
      return r.arrayBuffer();
    });
    loading = Promise.all([script, file]).then(([rive, buffer]) => {
      rive.RuntimeLoader.setWasmUrl(BASE + "rive.wasm");
      return { rive, buffer };
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

// Rive sponge over the same size x size box as <Mascot>: the canvas overhangs the
// box so effects can leave the body while the layout stays put. Shows `fallback`
// while loading, on failure and with reduced motion. A one-shot `act` that loads
// later than `late` ms keeps the fallback, so it never restarts mid-way.
export default function RiveMascot({ mood = "MoodIdle", act, actKey = 0, size = 96, fallback, late, className, style }: {
  mood?: RiveMood;
  act?: RiveAct;
  actKey?: number;
  size?: number;
  fallback: ReactNode;
  late?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const inputs = useRef<Record<string, Input>>({});
  const [live, setLive] = useState(false);
  const [still] = useState(reducedMotion);
  const lateMs = late ?? (act ? 600 : Infinity);

  useEffect(() => {
    if (still) return;
    let gone = false;
    let r: RiveInst | null = null;
    let io: IntersectionObserver | null = null;
    const t0 = performance.now();
    preloadRive().then(({ rive, buffer }) => {
      const c = canvas.current;
      if (gone || !c) return;
      r = new rive.Rive({
        buffer: buffer.slice(0), canvas: c, autoplay: true, stateMachines: SM,
        onLoad: () => {
          if (gone || !r) return;
          if (performance.now() - t0 > lateMs) { r.cleanup(); r = null; return; }
          r.resizeDrawingSurfaceToCanvas();
          const map: Record<string, Input> = {};
          (r.stateMachineInputs(SM) || []).forEach((x) => { map[x.name] = x; });
          inputs.current = map;
          io = new IntersectionObserver(([e]) => { if (e.isIntersecting) r?.play(); else r?.pause(); });
          io.observe(c);
          setLive(true);
        },
        onLoadError: () => { r?.cleanup(); r = null; },
      });
    }).catch(() => {});
    return () => {
      gone = true;
      io?.disconnect();
      r?.cleanup();
      inputs.current = {};
      setLive(false);
    };
  }, [still]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = inputs.current.mood;
    if (live && m) m.value = RIVE_MOODS.indexOf(mood);
  }, [live, mood]);

  useEffect(() => {
    if (!live || !act) return;
    const id = window.setTimeout(() => inputs.current[act]?.fire(), 120);
    return () => clearTimeout(id);
  }, [live, act, actKey]);

  return (
    <span className={"rmsc" + (className ? " " + className : "")} style={{ width: size, height: size, ...style }}>
      {!live && fallback}
      {!still && <canvas ref={canvas} className={"rmsc__cv" + (live ? "" : " rmsc__cv--off")} aria-hidden="true" />}
    </span>
  );
}
