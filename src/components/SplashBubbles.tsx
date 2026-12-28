import { useLayoutEffect, useRef, type CSSProperties } from "react";

// Soap bubbles for the signed-out cold open. The splash shows them first, then the
// login screen re-renders the same set behind its mascot and sheet, on the same
// clock, so the hand-off is seamless.
const rnd = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const N = 16, PRE = 7;
const BUB = Array.from({ length: N }, (_, i) => {
  const s = 12 + rnd(i, 11) * 30;
  const l = (((i * 7) % N) + 0.2 + rnd(i, 12) * 0.6) / N * 100;
  const du = 3.4 - ((s - 12) / 30) * 0.7 + rnd(i, 14) * 0.5; // bigger bubbles rise a little faster
  // the first few are already on their way up when the curtain appears
  const d = i < PRE ? -du * (0.15 + rnd(i, 18) * 0.55) : ((i - PRE) / (N - PRE)) * 1.3 + rnd(i, 13) * 0.1;
  const span = 14 + s * 0.6;
  const x = (k: number) => `${((rnd(i, k) - 0.5) * 2 * span).toFixed(0)}px`;
  const sd = 1.1 + rnd(i, 16) * 0.8;
  return { s, l, du, d, x1: x(21), x2: x(22), x3: x(23), sw: 3 + rnd(i, 15) * 4, sd, sp: -rnd(i, 17) * sd };
});
export const SPLASH_BUB_END_MS = Math.max(...BUB.map((b) => b.d + b.du)) * 1000;

export function SplashBubbles({ since, follow, className = "" }: { since: number; follow?: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  // CSS animations start at the next paint, which can lag a heavy frame; pin their
  // clocks instead. A second set copies the first set's live clocks every frame
  // while that set is still on screen, so the two line up exactly.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const anims = (root: Element) => [...root.querySelectorAll("i")].flatMap((n) => n.getAnimations());
    const mine = anims(el);
    const at = Math.max(0, performance.now() - since);
    mine.forEach((a) => { a.currentTime = at; });
    if (!follow) return;
    let raf = 0;
    const sync = () => {
      const root = document.querySelector(follow);
      const src = root && anims(root);
      if (!src || src.length !== mine.length) return;
      mine.forEach((a, i) => { a.currentTime = src[i].currentTime; });
      raf = requestAnimationFrame(sync);
    };
    sync();
    return () => cancelAnimationFrame(raf);
  }, [since, follow]);
  return (
    <div ref={box} className={"splash__bubbles" + (className ? " " + className : "")} aria-hidden="true">
      {BUB.map((b, i) => (
        <i key={i} className="splash__bw" style={{
          left: `calc(${b.l.toFixed(1)}% - ${(b.s / 2).toFixed(0)}px)`,
          "--d": `${b.d.toFixed(3)}s`, "--du": `${b.du.toFixed(2)}s`,
          "--x1": b.x1, "--x2": b.x2, "--x3": b.x3,
        } as CSSProperties}>
          <i className="splash__bq" style={{
            width: b.s, height: b.s,
            "--sw": `${b.sw.toFixed(1)}px`, "--sd": `${b.sd.toFixed(2)}s`, "--sp": `${b.sp.toFixed(3)}s`,
          } as CSSProperties} />
        </i>
      ))}
    </div>
  );
}
