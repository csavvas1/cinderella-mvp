import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Check } from "lucide-react";
import { useStore } from "../context/AppStore";
import { LEVELS } from "../data/levels";
import { t } from "../lib/i18n";
import { feel, reducedMotion } from "../lib/feel";
import Mascot from "./Mascot";
import { LevelMark } from "./LevelMark";

const BRAND = ["#0e7c7b", "#ffc94d", "#e8603c"];
const FALL = Array.from({ length: 42 }, (_, i) => {
  const r = (n: number) => (((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1) + 1) % 1;
  return {
    left: `${(r(1) * 100).toFixed(1)}%`,
    background: BRAND[i % 3],
    "--drift": `${Math.round((r(2) - 0.5) * 120)}px`,
    "--spin": `${Math.round(360 + r(3) * 540) * (i % 2 ? 1 : -1)}deg`,
    animationDuration: `${(1.5 + r(4) * 0.7).toFixed(2)}s`,
    animationDelay: `${Math.round(r(5) * 350)}ms`,
  } as CSSProperties;
});

const LEVEL_UP_PATHS = ["/agent/jobs", "/agent/referrals"];

export default function LevelUpOverlay() {
  const { cleanerStats: s, markLevelSeen, userName } = useStore();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const due = !!s && s.level > s.levelSeen && LEVEL_UP_PATHS.includes(pathname);

  // Sheets and chats are DOM-only state here, so re-check once a second while the level-up waits.
  useEffect(() => {
    if (!due || open) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [due, open]);

  useEffect(() => {
    if (!due) { setOpen(false); return; }
    if (open || document.querySelector(".chatview, .modal__backdrop")) return;
    setOpen(true);
  }, [due, open, tick]);

  const show = due && open;
  const level = s?.level ?? 1;
  useEffect(() => { if (show) feel("levelup"); }, [show, level]);
  if (!show || !s) return null;

  const still = reducedMotion();
  const lv = LEVELS[s.level - 1];
  const next = s.level < 5 ? LEVELS[s.level] : null;
  const host = document.querySelector(".phone") ?? document.body;
  return createPortal(
    <div className={"lvup" + (still ? " lvup--still" : "")} role="dialog" aria-modal="true" aria-label={t("Level up!")}>
      {!still && (
        <div className="confetti" aria-hidden="true">
          {FALL.map((st, i) => <span key={i} className={"confetti__bit" + (i % 4 === 0 ? " confetti__bit--dot" : "")} style={st} />)}
        </div>
      )}
      <div className="lvup__stage">
        <span className="lvup__rays" aria-hidden="true" />
        <div className={"celebrate" + (still ? " celebrate--still" : "")}>
          {!still && <><span className="celebrate__ring" /><span className="celebrate__ring celebrate__ring--2" /></>}
          <span className="celebrate__shadow" />
          <span className="celebrate__fly"><Mascot mood="jump" size={110} shadow={false} className="celebrate__msc" /></span>
        </div>
        <span className="lvup__mark"><LevelMark level={s.level} size={52} /></span>
      </div>
      <div className="lvup__kick">{t("Level up!")}</div>
      <h2 className="lvup__title">{t(lv.youre)}</h2>
      <p className="lvup__sub">
        {t("{jobs} jobs · {rating} rating · well done, {name}", { jobs: s.jobs, rating: s.rating.toFixed(1), name: userName.split(" ")[0] })}
      </p>
      {lv.perks.length > 0 && (
        <ul className="lvup__perks">
          {lv.perks.map((p) => <li key={p}><Check size={15} strokeWidth={3} /><span>{t(p)}</span></li>)}
        </ul>
      )}
      {next && (
        <p className="lvup__next">
          {next.maxCancelRate != null
            ? t("Next: {level} at {jobs} jobs, {rating}+ and under {n}% cancellations", { level: t(next.name), jobs: next.jobs, rating: next.rating.toFixed(1), n: Math.round(next.maxCancelRate * 100) })
            : t("Next: {level} at {jobs} jobs and {rating}+", { level: t(next.name), jobs: next.jobs, rating: next.rating.toFixed(1) })}
        </p>
      )}
      <button type="button" className="btn lvup__btn" onClick={markLevelSeen}>{t("Keep going")}</button>
    </div>,
    host,
  );
}
