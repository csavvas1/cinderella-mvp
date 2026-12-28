import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Flame, Zap } from "lucide-react";
import { useStore } from "../../context/AppStore";
import type { Job } from "../../types";
import Mascot, { PageHeader } from "../../components/Mascot";
import RiveMascot from "../../components/RiveMascot";
import { PushSoftPrompt, STAFF_PAUSE_MSG } from "../../components/PushGate";
import { useMyCompany } from "../business/shared";
import { usePushHealth } from "../../lib/usePushHealth";
import { t, tn, LOCALE } from "../../lib/i18n";
import { EMPTY_STATS, LEVELS, nextLevelInfo } from "../../data/levels";
import { LevelMark } from "../../components/LevelMark";
import { LevelsSheet } from "../../components/LevelsSheet";
import AchievementsSheet from "../../components/AchievementsSheet";

function addHours(time: string, h: number) {
  const [hh, mm] = time.split(":").map(Number);
  const total = hh * 60 + mm + Math.round(h * 60);
  return `${String(Math.floor((total / 60) % 24)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function dayLabel(dateISO: string) {
  const d = new Date(dateISO + "T00:00:00");
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  const rel = diff === 0 ? t("Today") : diff === 1 ? t("Tomorrow") : null;
  const nice = d.toLocaleDateString(LOCALE,{ weekday: "short", day: "numeric", month: "short" });
  return rel ? `${rel} · ${nice}` : nice;
}

// Pending requests expire 1h after the alert, or at the start time if sooner
// (mirrors expire_stale_requests() in request_expiry_cron.sql).
function expiresAt(j: Job): number | null {
  if (!j.alertedAt) return null;
  const start = new Date(`${j.date}T${j.time}:00`).getTime();
  return Math.min(j.alertedAt + 3600_000, isNaN(start) ? Infinity : start);
}

function expiryLabel(ms: number) {
  if (ms <= 0) return t("Expiring");
  const m = Math.ceil(ms / 60000);
  return t("Expires in {n}m", { n: m });
}

const IB_TIP_KEY = "ib-tip-seen";

function JobsLevelChips() {
  const { cleanerStats } = useStore();
  const [open, setOpen] = useState<"levels" | "badges" | null>(null);
  const s = cleanerStats ?? EMPTY_STATS;
  const nx = nextLevelInfo(s);
  // Starts empty and fills on mount so the bar visibly grows.
  const [fill, setFill] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setFill(nx.jobsPct));
    return () => cancelAnimationFrame(id);
  }, [nx.jobsPct]);
  return (
    <>
      <div className="lvchips">
        <button type="button" className="lvc" onClick={() => setOpen("levels")}>
          <LevelMark level={s.level} size={20} />
          <span>{t(LEVELS[s.level - 1].name)}</span>
          {nx.next && <span className="lvc__bar"><i style={{ width: fill + "%" }} /></span>}
        </button>
        {s.streak > 0 && (
          <button type="button" className="lvc lvc--streak" onClick={() => setOpen("badges")} aria-label={t("Week streak: {n}", { n: s.streak })}>
            <Flame size={16} className="lvc__flame" /><span>{s.streak}</span>
          </button>
        )}
      </div>
      {open === "levels" && <LevelsSheet onClose={() => setOpen(null)} />}
      {open === "badges" && <AchievementsSheet onClose={() => setOpen(null)} />}
    </>
  );
}

export default function Jobs() {
  const { jobs, dismissJob, acknowledgeJob, myUid, agentProfile, setAgentProfile, accountKind } = useStore();
  const nav = useNavigate();
  const instantOn = agentProfile.instantBook !== false;
  const [ibTip, setIbTip] = useState(() => {
    try { return localStorage.getItem(IB_TIP_KEY) !== "1"; } catch { return false; }
  });
  useEffect(() => {
    if (!ibTip) return;
    try { localStorage.setItem(IB_TIP_KEY, "1"); } catch { /* private mode */ }
    const id = setTimeout(() => setIbTip(false), 6000);
    return () => clearTimeout(id);
  }, [ibTip]);
  const [now, setNow] = useState(() => Date.now());
  const pushHealth = usePushHealth();
  const [promptOff, setPromptOff] = useState(() => sessionStorage.getItem("push-prompt-agent") === "later");
  const showPrompt = !promptOff && (pushHealth === "off" || pushHealth === "denied" || pushHealth === "needs_install");
  const companyName = useMyCompany(showPrompt && accountKind === "staff").data?.company?.name;
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Cancelled jobs stay listed (crossed-out, dismissable) until the agent taps
  // the X; modified jobs stay flagged until acknowledged — neither can silently
  // disappear on the agent.
  // Agent side shows ONLY jobs assigned to THIS user as the cleaner. Jobs the
  // user booked as a customer (customer_uid = me, cleaner_uid = someone else)
  // also live in the store, but must not appear in the agent's own Jobs list.
  const todayISO = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  // The Jobs tab is the agent's forward-looking worklist: only jobs that still
  // need attention. Completed jobs are always dropped; a past day's leftover
  // approved/cancelled rows don't linger either. Pending/modified still surface
  // even if the date slipped, since they demand a response.
  const relevant = jobs.filter((j) =>
    j.cleanerUid === myUid &&
    j.status !== "completed" && j.status !== "declined" &&
    (j.date >= todayISO || j.status === "pending" || j.status === "modified") &&
    (j.status === "pending" || j.status === "approved" || j.status === "modified" ||
      (j.status === "cancelled" && !j.dismissedByAgent)));
  const nPending = relevant.filter((j) => j.status === "pending").length;
  const nAccepted = relevant.filter((j) => j.status === "approved").length;
  const nModified = relevant.filter((j) => j.status === "modified").length;
  const nCancelled = relevant.filter((j) => j.status === "cancelled").length;

  // group by day, nearest first; within a day: pending, then modified, then
  // approved, then cancelled; ties broken by time.
  const map: Record<string, Job[]> = {};
  relevant.forEach((j) => { (map[j.date] ??= []).push(j); });
  const days = Object.keys(map).sort((a, b) => a.localeCompare(b)).map((date) => ({
    date,
    jobs: map[date].sort((a, b) => {
      const rank = (s: Job["status"]) => (s === "pending" ? 0 : s === "modified" ? 1 : s === "cancelled" ? 3 : 2);
      if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
      return a.time.localeCompare(b.time);
    }),
  }));

  return (
    <div className="pad">
      <PageHeader title={t("Jobs")} scene="jobs"><JobsLevelChips /></PageHeader>
      {showPrompt && (
        <PushSoftPrompt
          health={pushHealth}
          text={companyName ? t(STAFF_PAUSE_MSG, { company: companyName }) : "Job alerts are off, so you may miss new jobs. Turn them on to stay bookable. Meanwhile, we'll email you job updates."}
          dismissLabel="Not now"
          onDismiss={() => { sessionStorage.setItem("push-prompt-agent", "later"); setPromptOff(true); }}
        />
      )}
      <div className="jobs__summary">
        <span><b style={{ color: "var(--amber)" }}>{nPending}</b> {t("pending")}</span>
        <span className="dot-sep">·</span>
        <span><b style={{ color: "var(--green)" }}>{nAccepted}</b> {t("accepted")}</span>
        {nModified > 0 && <>
          <span className="dot-sep">·</span>
          <span><b style={{ color: "var(--indigo)" }}>{nModified}</b> {t("changed")}</span>
        </>}
        {nCancelled > 0 && <>
          <span className="dot-sep">·</span>
          <span><b style={{ color: "var(--red)" }}>{nCancelled}</b> {t("cancelled")}</span>
        </>}
        <span className="ibpill">
          <button type="button" className="ibpill__lbl" onClick={() => setIbTip((v) => !v)}>
            <Zap size={14} />{t("Instant booking")}
          </button>
          <button type="button" className="ibpill__sw" role="switch" aria-checked={instantOn} aria-label={t("Instant booking")}
            onClick={() => setAgentProfile({ ...agentProfile, instantBook: !instantOn })}>
            <span className={"switch sm" + (instantOn ? " on" : "")}><span className="switch__dot" /></span>
          </button>
        </span>
      </div>
      {ibTip && (
        <div className="ibtip" role="status" onClick={() => setIbTip(false)}>
          {instantOn ? t("Requests within your working hours are confirmed automatically.") : t("You review each request and have 1 hour to accept")}
        </div>
      )}

      {days.length === 0 && (
        <div className="emptyjobs">
          <RiveMascot mood="Sleepy" size={96} style={{ marginBottom: 14 }} fallback={<Mascot mood="sleepy" size={96} />} />
          <b style={{ fontSize: 16 }}>{t("No jobs yet")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("New booking requests near you will appear here. Keep your schedule and rate up to date to get matched.")}</p>
        </div>
      )}

      {days.map(({ date, jobs }) => {
        const dayPending = jobs.filter((j) => j.status === "pending").length;
        return (
          <div key={date} style={{ marginBottom: 6 }}>
            <div className="jobs__day">
              <span>{dayLabel(date)}</span>
              <span className="jobs__count">
                {tn(jobs.length, "{n} job", "{n} jobs")}
                {dayPending > 0 && <span className="jobs__pendtag"> · {t("{n} pending", { n: dayPending })}</span>}
              </span>
            </div>
            {jobs.map((j) => {
              const pending = j.status === "pending";
              const cancelled = j.status === "cancelled";
              const modified = j.status === "modified";
              return (
                <div
                  key={j.id}
                  className={"jobrow"
                    + (pending ? " jobrow--pending" : "")
                    + (modified ? " jobrow--modified" : "")
                    + (cancelled ? " jobrow--cancelled" : "")}
                  onClick={cancelled ? undefined : () => nav("/agent/job/" + j.id)}
                >
                  <div className="jobrow__time">
                    <b>{j.time}</b>
                    <span className="tiny muted">{addHours(j.time, j.durationHours)}</span>
                  </div>
                  <div className="jobrow__main">
                    <div className="jobrow__name">
                      {j.customerName}
                      {j.status === "approved" && j.autoAccepted && !j.seenByAgent && (
                        <span className="jobrow__new">{t("New")}</span>
                      )}
                    </div>
                    <div className="tiny muted">{t(j.type)} · {t("{n}h", { n: j.durationHours })} · €{(j.cleanerPay ?? j.ratePerHour * j.durationHours).toFixed(2)}</div>
                    {pending && (() => {
                      const exp = expiresAt(j);
                      return exp === null ? null : <div className="tiny jobrow__expiry">{expiryLabel(exp - now)}</div>;
                    })()}
                  </div>
                  {cancelled ? (
                    <div className="jobrow__cancel">
                      <span className="badge red">{t("Cancelled")}</span>
                      <button
                        className="jobrow__dismiss"
                        aria-label={t("Remove cancelled job")}
                        title={t("Remove from list")}
                        onClick={(e) => { e.stopPropagation(); dismissJob(j.id); }}
                      >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                      </button>
                    </div>
                  ) : modified ? (
                    <div className="jobrow__cancel">
                      <span className="badge indigo">{t("Modified")}</span>
                      <button
                        className="badge indigo jobrow__ack"
                        aria-label={t("Acknowledge change")}
                        title={t("Acknowledge change")}
                        onClick={(e) => { e.stopPropagation(); acknowledgeJob(j.id); }}
                      >
                        <Check size={16} />
                      </button>
                    </div>
                  ) : (
                    <span className={"badge " + (pending ? "amber" : "green")}>
                      {pending ? t("Accept") : <Check size={16} />}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
