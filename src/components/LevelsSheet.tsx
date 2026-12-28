import { useState } from "react";
import { Check, ChevronRight, Lock, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import { BADGES, EMPTY_STATS, LEVELS, nextLevelInfo } from "../data/levels";
import { t } from "../lib/i18n";
import { useSwipeDownClose } from "../lib/useSwipeDownClose";
import { LevelMark } from "./LevelMark";
import AchievementsSheet, { StreakRulesSheet } from "./AchievementsSheet";

type RowState = "done" | "cur" | "next" | "lock";

export function LevelsSheet({ onClose }: { onClose: () => void }) {
  const { cleanerStats, achievements } = useStore();
  const [sub, setSub] = useState<"rules" | "badges" | null>(null);
  const sw = useSwipeDownClose(onClose);
  const s = cleanerStats ?? EMPTY_STATS;
  const nx = nextLevelInfo(s);
  return (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal tall lvsheet" onClick={(e) => e.stopPropagation()}
        ref={sw.ref} onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <div className="between">
          <b style={{ fontSize: 16 }}>{t("Levels")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <p className="tiny muted" style={{ margin: "2px 0 16px" }}>{t("Each level shows on your profile and moves you higher when hosts search.")}</p>

        <div className="lvpath">
          {LEVELS.map((l) => {
            const state: RowState = l.no < s.level ? "done" : l.no === s.level ? "cur" : l.no === s.level + 1 ? "next" : "lock";
            const perks = l.no > 1 && state !== "done" ? l.perks : [];
            return (
              <div key={l.no} className={"lvrow " + state}>
                <div className="lvrow__rail"><LevelMark level={l.no} size={34} /></div>
                <div className="lvrow__body">
                  <div className="lvrow__t">
                    <b>{t(l.name)}</b>
                    {state === "done" && <span className="lvchip done"><Check size={12} strokeWidth={3} />{t("Done")}</span>}
                    {state === "cur" && <span className="lvchip here">{t("You are here")}</span>}
                    <small>{state === "next" ? t("Next · Level {n}", { n: l.no }) : t("Level {n}", { n: l.no })}</small>
                  </div>
                  {state === "next" ? (
                    <div className="lvprog">
                      <div className="lvprog__l"><span>{t("Jobs")}</span><span>{s.jobs} / {l.jobs}</span></div>
                      <span className="lvbar"><i style={{ width: nx.jobsPct + "%" }} /></span>
                      <div className="lvprog__l">
                        <span>{t("Rating")}</span>
                        <span className={nx.ratingOk ? "ok" : ""}>
                          {s.rating.toFixed(1)}{nx.ratingOk && <Check size={13} strokeWidth={3} />}
                          <em>{t("(needs {n})", { n: l.rating.toFixed(1) })}</em>
                        </span>
                      </div>
                      {l.maxCancelRate != null && (
                        <div className="lvprog__l">
                          <span>{t("Cancellations")}</span>
                          <span className={nx.cancelOk ? "ok" : ""}>
                            {(s.cancelRate * 100).toFixed(1)}%{nx.cancelOk && <Check size={13} strokeWidth={3} />}
                            <em>{t("(needs under {n}%)", { n: Math.round(l.maxCancelRate * 100) })}</em>
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="lvrow__rq">{t(l.no === 1 ? l.perks[0] : l.req)}</div>
                  )}
                  {perks.length > 0 && (
                    <ul className="lvperks">
                      {perks.map((p) => (
                        <li key={p} className={state === "lock" ? "no" : ""}>
                          {state === "lock" ? <Lock size={13} /> : <Check size={13} strokeWidth={3} />}<span>{t(p)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <button type="button" className="lvlink" onClick={() => setSub("rules")}>
          <span>{t("How the week streak works")}</span><ChevronRight size={16} />
        </button>
        <button type="button" className="lvlink" onClick={() => setSub("badges")}>
          <span>{t("All badges · {n} of {total}", { n: achievements.length, total: BADGES.length })}</span><ChevronRight size={16} />
        </button>
      </div>
      {sub === "rules" && <StreakRulesSheet onClose={() => setSub(null)} />}
      {sub === "badges" && <AchievementsSheet onClose={() => setSub(null)} />}
    </div>
  );
}

const EXPLAIN: { cls: string; name: string; line: string }[] = [
  { cls: "new", name: "New", line: "Just joined Cinderella" },
  { cls: "l2", name: "Rising", line: "10+ jobs, rated 4.5+" },
  { cls: "l3", name: "Pro", line: "25+ jobs, rated 4.6+" },
  { cls: "l4", name: "Expert", line: "40+ jobs, rated 4.7+" },
  { cls: "l5", name: "Royal", line: "100+ jobs, rated 4.8+, almost never cancels" },
];

/** Customer-facing tag meanings. `level`/`name` highlight the cleaner being viewed. */
export function LevelExplainer({ level, name, onClose }: { level?: number; name?: string; onClose: () => void }) {
  const sw = useSwipeDownClose(onClose);
  return (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal lvexplain" onClick={(e) => e.stopPropagation()}
        ref={sw.ref} onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <b style={{ fontSize: 16 }}>{t("Cleaner levels")}</b>
        <p className="tiny muted" style={{ margin: "4px 0 10px" }}>{t("Earned only from completed jobs and real ratings on Cinderella. Nobody can buy a level.")}</p>
        {EXPLAIN.map((r, i) => (
          <div key={r.cls} className={"lvx" + (i + 1 === level ? " me" : "")}>
            <span className={"minibadge " + r.cls}>{t(r.name)}</span>
            <span className="lvx__d">{t(r.line)}</span>
            {i + 1 === level && name && <em>{name}</em>}
          </div>
        ))}
        <button className="btn" style={{ marginTop: 16 }} onClick={onClose}>{t("Got it")}</button>
      </div>
    </div>
  );
}
