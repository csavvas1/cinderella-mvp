import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import Mascot, { type MascotMood } from "./Mascot";
import { t } from "../lib/i18n";

type Stop = { target?: () => Element | null; title: string; body: string; mood: MascotMood; round?: boolean };

const STOPS: Stop[] = [
  { title: "Welcome to Cinderella", body: "A quick look around so you know where everything lives. It takes 20 seconds.", mood: "wave" },
  { target: () => document.querySelector(".wolt__pill"), title: "Book a clean", body: "Start here. Pick a date, a time and how long, then choose your cleaner.", mood: "happy" },
  { target: () => document.querySelectorAll(".wolt .wolt__round")[0] ?? null, title: "Your bookings", body: "Upcoming and past cleans live here. Reschedule or cancel from the booking.", mood: "idle", round: true },
  { target: () => document.querySelectorAll(".wolt .wolt__round")[1] ?? null, title: "Messages", body: "Chat with your cleaner before and on the day of the clean.", mood: "idle", round: true },
  { target: () => document.querySelector(".notifbell__btn"), title: "Notifications", body: "We'll let you know when a cleaner accepts, is on the way or has finished.", mood: "idle", round: true },
  { target: () => document.querySelector(".profilebtn"), title: "Your account", body: "Your homes, language and settings live here. A red number means something needs your attention.", mood: "happy", round: true },
  { title: "You're ready", body: "That's the tour. Book your first clean whenever you like.", mood: "happy" },
];
const HANDOFF: Stop = { target: () => document.querySelector('[data-tour="add-property"]'), title: "Last step: add your home", body: "So cleaners know where to come and how big the job is.", mood: "wave" };

type Hole = { x: number; y: number; w: number; h: number; r: number };

export default function AppTour({ onClose, onAddHome }: { onClose: (finished: boolean) => void; onAddHome?: () => void }) {
  const handoff = !!onAddHome;
  const stops = useMemo(() => (handoff ? [...STOPS.slice(0, -1), HANDOFF] : STOPS), [handoff]);
  const [i, setI] = useState(0);
  const [hole, setHole] = useState<Hole | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const host = document.querySelector(".phone") as HTMLElement | null;
  const stop = stops[i];
  const last = i === stops.length - 1;

  const measure = useCallback(() => {
    if (!host) return;
    const p = host.getBoundingClientRect();
    const k = p.width / (host.offsetWidth || p.width);
    setSize({ w: host.offsetWidth, h: host.offsetHeight });
    const el = stop.target?.();
    if (!el) { setHole(null); return; }
    const r = el.getBoundingClientRect();
    const pad = stop.round ? 8 : 6;
    const x = (r.left - p.left) / k - pad, y = (r.top - p.top) / k - pad;
    const w = r.width / k + pad * 2, h = r.height / k + pad * 2;
    setHole({ x, y, w, h, r: stop.round ? Math.max(w, h) / 2 : Math.min(h / 2, 30) });
  }, [host, stop]);

  useLayoutEffect(() => { measure(); }, [measure]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);
  useEffect(() => {
    if (stop.target && !stop.target()) setI((n) => Math.min(n + 1, stops.length - 1));
  }, [stop, stops]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const next = () => (last ? onClose(true) : setI(i + 1));
  const below = hole ? hole.y + hole.h / 2 < size.h / 2 : false;
  const bubbleStyle: React.CSSProperties = !hole
    ? { top: "50%", transform: "translateY(-50%)" }
    : below ? { top: hole.y + hole.h + 14 } : { bottom: size.h - hole.y + 14 };
  const arrowX = hole ? Math.min(Math.max(hole.x + hole.w / 2 - 16, 24), size.w - 56) : 0;
  const steps = stops.length - 2;

  const ui = (
    <div className="tour" role="dialog" aria-modal="true" aria-label={t("App tour")} data-testid="app-tour">
      {hole
        ? <div className="tour__hole" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h, borderRadius: hole.r }} />
        : <div className="tour__dim" />}
      <div className="tour__catch" onClick={(e) => e.stopPropagation()} />
      <div key={i} className={"tour__bubble" + (hole ? (below ? " tour__bubble--below" : " tour__bubble--above") : " tour__bubble--center")} style={bubbleStyle}>
        {hole && <span className="tour__arrow" style={{ left: arrowX }} />}
        <button type="button" className="tour__x" aria-label={t("Skip tour")} onClick={() => onClose(false)}><X size={15} /></button>
        <div className="tour__row">
          <span className="tour__buddy"><Mascot mood={stop.mood} size={hole ? 46 : 64} shadow={false} /></span>
          <div className="tour__txt">
            {i > 0 && !last && <span className="tour__count">{t("{n} of {m}", { n: i, m: steps })}</span>}
            <b>{t(stop.title)}</b>
            <p>{t(stop.body)}</p>
          </div>
        </div>
        <div className="tour__foot">
          <span className="tour__dots" aria-hidden="true">
            {stops.map((_, n) => <i key={n} className={n === i ? "on" : n < i ? "done" : ""} />)}
          </span>
          {i > 0 && !last && <button type="button" className="tour__back" onClick={() => setI(i - 1)}>{t("Back")}</button>}
          {last && handoff ? (
            <>
              <button type="button" className="tour__back" data-testid="tour-later" onClick={() => onClose(true)}>{t("Later")}</button>
              <button type="button" className="tour__next" data-testid="tour-add-home" onClick={() => { onClose(true); onAddHome?.(); }}>{t("Add my home")}</button>
            </>
          ) : (
            <button type="button" className="tour__next" data-testid="tour-next" onClick={next}>
              {i === 0 ? t("Show me") : last ? t("Done") : t("Next")} {!last && <ArrowRight size={15} strokeWidth={2.6} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
  return host ? createPortal(ui, host) : null;
}
