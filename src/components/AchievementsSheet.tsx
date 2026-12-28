import { useState } from "react";
import { ChevronRight, Flame, Pause, RotateCcw, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import { BADGES, EMPTY_STATS, badgeDef, badgeProgress } from "../data/levels";
import { t, LOCALE } from "../lib/i18n";
import { useSwipeDownClose } from "../lib/useSwipeDownClose";

export function StreakRulesSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal__backdrop center" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal srules" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16 }}>{t("How the week streak works")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="srule">
          <span className="srule__ic up"><Flame size={16} /></span>
          <div><b>{t("At least 1 completed job, and you cancelled none")}</b><span>{t("+1 week")}</span></div>
        </div>
        <div className="srule">
          <span className="srule__ic hold"><Pause size={16} /></span>
          <div><b>{t("No jobs came in, or you were on time off")}</b><span>{t("Paused (stays the same, never lost)")}</span></div>
        </div>
        <div className="srule">
          <span className="srule__ic reset"><RotateCcw size={16} /></span>
          <div><b>{t("You cancelled a job or didn't show up")}</b><span>{t("Back to 0")}</span></div>
        </div>
      </div>
    </div>
  );
}

export default function AchievementsSheet({ onClose }: { onClose: () => void }) {
  const { cleanerStats, achievements } = useStore();
  const [rules, setRules] = useState(false);
  const sw = useSwipeDownClose(onClose);
  const s = cleanerStats ?? EMPTY_STATS;
  const earned = [...achievements].sort((a, b) => b.earnedAt - a.earnedAt);
  const next = badgeProgress(s, new Set(earned.map((a) => a.badge)));
  return (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal tall achsheet" onClick={(e) => e.stopPropagation()}
        ref={sw.ref} onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <div className="between">
          <b style={{ fontSize: 16 }}>{t("Achievements")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="tiny muted" style={{ marginBottom: 14 }}>{t("{n} of {total} earned", { n: earned.length, total: BADGES.length })}</div>

        {earned.length > 0 && <>
          <div className="subhead">{t("Earned")}</div>
          <div className="bgrid">
            {earned.map((a) => {
              const d = badgeDef(a.badge)!;
              const Icon = d.icon;
              return (
                <div key={a.badge} className="bcell">
                  <span className="bmed"><Icon size={22} /></span>
                  <b>{t(d.name)}</b>
                  <span className="tiny muted">{new Date(a.earnedAt).toLocaleDateString(LOCALE, { month: "short", year: "numeric" })}</span>
                </div>
              );
            })}
          </div>
        </>}

        {next.length > 0 && <>
          <div className="subhead" style={{ marginTop: 16 }}>{t("Next up")}</div>
          <div className="bnext">
            {next.map(({ def, value }) => {
              const Icon = def.icon;
              return (
                <div key={def.id} className="bnrow">
                  <span className="bmed off"><Icon size={18} /></span>
                  <div className="bnrow__mid">
                    <b>{t(def.name)}</b>
                    <span className="tiny muted">{t(def.desc)}</span>
                    {value != null && <span className="bnrow__bar"><i style={{ width: Math.round((value / def.goal) * 100) + "%" }} /></span>}
                  </div>
                  {value != null && <span className="tiny muted bnrow__n">{t("{n} of {goal}", { n: value, goal: def.goal })}</span>}
                </div>
              );
            })}
          </div>
        </>}

        <button type="button" className="lvlink" onClick={() => setRules(true)}>
          <span>{t("How the week streak works")}</span><ChevronRight size={16} />
        </button>
      </div>
      {rules && <StreakRulesSheet onClose={() => setRules(false)} />}
    </div>
  );
}
