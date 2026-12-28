import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Check, ChevronRight, Circle, Gift, Star, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { getConfig, priceJob, currentMonthKey } from "../../data/platform";
import { monthlyPerformance, rewardForMonth, type MonthlyPerf, type ReferralReward } from "../../data/referral";
import { APP_NAME } from "../../data/brand";
import Dropdown from "../../components/Dropdown";
import Mascot, { PageHeader } from "../../components/Mascot";
import { useSwipeDownClose } from "../../lib/useSwipeDownClose";
import { downloadStatementPdf, monthNumber } from "../../lib/statements";
import type { Referee } from "../../context/AppStore";
import { t, tn, LOCALE, localized } from "../../lib/i18n";
import { reducedMotion } from "../../lib/feel";
import { BADGES, EMPTY_STATS, LEVELS, badgeDef, badgeProgress, nextLevelInfo } from "../../data/levels";
import { LevelMark } from "../../components/LevelMark";
import { LevelsSheet } from "../../components/LevelsSheet";
import AchievementsSheet from "../../components/AchievementsSheet";

// Month names in the UI language; monthNumber() maps a LOCALE name back to 1-12.
const MONTHS = localized(() => Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(LOCALE, { month: "long" })));
const YEARS = ["2026", "2025", "2024"];

function monthShort(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString(LOCALE, { month: "long" });
}
// A translated sentence with a bold word: split it around the {token} placeholder.
function splitAt(text: string, token: string): [string, string] {
  const i = text.indexOf(token);
  return i < 0 ? [text, ""] : [text.slice(0, i), text.slice(i + token.length)];
}
// Statement pickers default to the PREVIOUS month (the last complete period).
function prevMonthDefaults() {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return { month: MONTHS[d.getMonth()], year: String(d.getFullYear()) };
}

// Rolls from the last shown value to `target` with ease-out. Starts from 0 on each visit.
// SwipePager keeps neighbour tabs mounted, so a visit starts when the tab becomes active.
function useCountUp(target: number, active: boolean, delay = 0, ms = 800) {
  const shown = useRef(reducedMotion() ? target : 0);
  const [v, setV] = useState(shown.current);
  useEffect(() => {
    if (reducedMotion()) { shown.current = target; return; }
    if (!active) { shown.current = 0; setV(0); return; }
    const from = shown.current;
    let raf = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) start = now + delay;
      const p = Math.min(1, Math.max(0, (now - start) / ms));
      shown.current = from + (target - from) * (1 - Math.pow(1 - p, 3));
      setV(shown.current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, active, delay, ms]);
  return reducedMotion() ? target : v;
}
const fmtCount = (v: number, target: number) => (Number.isInteger(target) ? String(Math.round(v)) : v.toFixed(1));

const RING_R = 26;
const RING_C = 2 * Math.PI * RING_R;

function LevelCard({ active, onLevels, onBadges }: { active: boolean; onLevels: () => void; onBadges: () => void }) {
  const { cleanerStats, achievements } = useStore();
  const s = cleanerStats ?? EMPTY_STATS;
  const nx = nextLevelInfo(s);
  const ring = useCountUp(nx.jobsPct, active, 150, 900);
  const earned = [...achievements].sort((a, b) => b.earnedAt - a.earnedAt);
  const strip = [
    ...earned.map((a) => ({ id: a.badge, on: true })),
    ...badgeProgress(s, new Set(earned.map((a) => a.badge))).map((p) => ({ id: p.def.id, on: false })),
  ].slice(0, 5);
  const perks = nx.next ? nx.next.perks : LEVELS[4].perks;
  return (
    <div className="card lvcard" role="button" tabIndex={0} onClick={onLevels}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onLevels(); } }}>
      <div className="lvcard__top">
        <span className="lvring">
          <svg viewBox="0 0 58 58" width="58" height="58" aria-hidden="true">
            <circle className="lvring__track" cx="29" cy="29" r={RING_R} />
            <circle className="lvring__bar" cx="29" cy="29" r={RING_R}
              strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - ring / 100)} />
          </svg>
          <LevelMark level={s.level} size={30} />
        </span>
        <div className="lvcard__txt">
          <span className="lvcard__lbl">{t("Your level · {n} of 5", { n: s.level })}</span>
          <b className="lvcard__name">{t(LEVELS[s.level - 1].name)}</b>
          {nx.next && nx.jobsLeft > 0 && (
            <span className="lvcard__line">
              {tn(nx.jobsLeft, "{n} more job to reach {level}", "{n} more jobs to reach {level}", { level: t(nx.next.name) })}
            </span>
          )}
          {nx.next && (
            <span className={"lvcard__line" + (nx.ratingOk ? " ok" : "")}>
              {t("Rating {n}", { n: s.reviews ? s.rating.toFixed(1) : "–" })}
              {nx.ratingOk && <Check size={13} strokeWidth={3} />}
              <em>{t("({level} needs {n}+)", { level: t(nx.next.name), n: nx.next.rating.toFixed(1) })}</em>
            </span>
          )}
          {nx.next?.maxCancelRate != null && !nx.cancelOk && (
            <span className="lvcard__line">
              {t("Cancellations")} {(s.cancelRate * 100).toFixed(1)}%
              <em>{t("(needs under {n}%)", { n: Math.round(nx.next.maxCancelRate * 100) })}</em>
            </span>
          )}
        </div>
        <ChevronRight size={16} className="lvcard__chev" />
      </div>
      {perks.length > 0 && (
        <div className="lvcard__perks">
          {nx.next
            ? t("{level} unlocks: {perks}", { level: t(nx.next.name), perks: perks.map((p) => t(p)).join(" · ") })
            : perks.map((p) => t(p)).join(" · ")}
        </div>
      )}
      <div className="lvcard__ach">
        <span>{t("Achievements {n}/{total}", { n: earned.length, total: BADGES.length })}</span>
        <button type="button" className="lvcard__all" onClick={(e) => { e.stopPropagation(); onBadges(); }}>{t("See all")}</button>
      </div>
      <div className="lvcard__badges">
        {strip.map(({ id, on }) => {
          const d = badgeDef(id)!;
          const Icon = d.icon;
          return <span key={id} className={"bmed sm" + (on ? "" : " off")} title={t(d.name)}><Icon size={16} /></span>;
        })}
      </div>
    </div>
  );
}

export default function Referrals() {
  const { referralCode, referees, jobs, myUid, cleanerStats } = useStore();
  const REFERRAL = getConfig().referral;
  // Expert (4) and Royal (5) earn a bigger invite bonus.
  const myShare = (cleanerStats?.level ?? 1) >= 4 ? getConfig().cleanerPerks.expertReferrerShare : REFERRAL.referrerShare;
  const [showLevels, setShowLevels] = useState(false);
  const [showBadges, setShowBadges] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showGoal, setShowGoal] = useState(false);
  const goalSwipe = useSwipeDownClose(() => setShowGoal(false));
  const [showStatements, setShowStatements] = useState(false);
  const [openReferee, setOpenReferee] = useState<{ referee: Referee; perf: MonthlyPerf; reward: ReferralReward } | null>(null);

  const pm = prevMonthDefaults();
  const [dlMonth, setDlMonth] = useState(pm.month);
  const [dlYear, setDlYear] = useState(pm.year);
  const [dlYearAnnual, setDlYearAnnual] = useState(String(new Date().getFullYear() - 1));
  const [dlBusy, setDlBusy] = useState<string | null>(null);
  const [dlErr, setDlErr] = useState("");
  async function downloadStatement(key: string, period: Parameters<typeof downloadStatementPdf>[1]) {
    setDlErr(""); setDlBusy(key);
    const res = await downloadStatementPdf("earnings", period);
    setDlBusy(null);
    if (res.error) setDlErr(res.error);
  }

  const month = currentMonthKey();
  const monthName = monthShort(month);

  const inviteLink = `https://cinderella.cy/?ref=${referralCode}`;
  const inviteText = t("Join me cleaning on {app}. Sign up with my link and we both earn a bonus: {link}", { app: APP_NAME, link: inviteLink });

  // --- work earnings this month (net of commission) ---
  // Only completed jobs assigned to me, dated within the current month — the
  // card header says "this month", so the figure must be month-bounded.
  const done = jobs.filter((j) =>
    j.status === "completed" && j.cleanerUid === myUid && (j.date ?? "").slice(0, 7) === month);
  const workEarn = done.reduce((s, j) => s + (j.cleanerPay ?? priceJob(j.ratePerHour * j.durationHours).cleanerPay), 0);
  const tasks = done.length;
  const hoursWorked = done.reduce((s, j) => s + j.durationHours, 0);

  // --- referral bonus this month ---
  const rows = referees.map((r) => {
    const perf = monthlyPerformance(r.jobs, r.verified, r.avgRating)[month]
      ?? { month, hours: 0, earnings: 0, avgRating: r.avgRating, verified: r.verified, cancellations: 0 };
    return { referee: r, perf, reward: rewardForMonth(perf, myShare) };
  });
  const referEarn = rows.reduce((s, x) => s + x.reward.referrerReward, 0);

  const total = workEarn + referEarn;
  const perHour = tasks ? workEarn / Math.max(1, hoursWorked) : 0;
  const active = useLocation().pathname === "/agent/referrals";
  const totalUp = useCountUp(total, active);
  const workUp = useCountUp(workEarn, active);
  const referUp = useCountUp(referEarn, active);
  const tasksUp = useCountUp(tasks, active, 250, 700);
  const hoursUp = useCountUp(hoursWorked, active, 250, 700);
  const perHourUp = useCountUp(perHour, active, 250, 700);

  function copy() {
    navigator.clipboard?.writeText(inviteText).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  function share() {
    if (navigator.share) navigator.share({ title: t("Join {app}", { app: APP_NAME }), text: inviteText, url: inviteLink }).catch(() => {});
    else copy();
  }

  return (
    <div className="pad">
      <PageHeader title={t("Earnings")} scene="earn" />

      {/* TOTAL THIS MONTH — work + referral combined. This card is the single
          place the referral money is shown as a figure (no duplicate below). */}
      <div className="earncard" style={{ marginTop: 8 }}>
        <div className="earncard__head">
          <span className="earncard__lbl">{t("Total · {month}", { month: monthName })}</span>
          <span className="earncard__amt" data-final={`€${total.toFixed(0)}`}>€{totalUp.toFixed(0)}</span>
        </div>
        <div className="earncard__stats">
          <div><b>€{workUp.toFixed(0)}</b><span>{t("from work")}</span></div>
          <div className="earncard__div" />
          <div><b>€{referUp.toFixed(0)}</b><span>{t("from referrals")}</span></div>
        </div>
      </div>

      {/* work snapshot */}
      <div className="statgrid" style={{ gridTemplateColumns: "1fr 1fr 1fr", marginTop: 12 }}>
        <div className="statbox">
          <div className="statval">{fmtCount(tasksUp, tasks)}</div>
          <div className="statlbl">{t("Jobs")}</div>
        </div>
        <div className="statbox">
          <div className="statval">{fmtCount(hoursUp, hoursWorked)}</div>
          <div className="statlbl">{t("Hours")}</div>
        </div>
        <div className="statbox">
          <div className="statval">{tasks ? perHourUp.toFixed(1) : "0"}</div>
          <div className="statlbl">{t("€/hr avg")}</div>
        </div>
      </div>

      <LevelCard active={active} onLevels={() => setShowLevels(true)} onBadges={() => setShowBadges(true)} />

      {/* statements */}
      <div className="card row between" style={{ marginTop: 12, cursor: "pointer" }} onClick={() => setShowStatements(true)}>
        <b style={{ fontSize: 14 }}>{t("Earnings statements")}</b>
        <span className="dayrow__chev"><ChevronRight size={16} /></span>
      </div>

      {/* ---------------- REFER & EARN ---------------- */}
      <div className="referhero">
        <div className="referhero__title"><span className="referhero__ic"><Gift size={18} /></span>{t("Refer & earn more")}</div>
        <p className="referhero__sub">
          {(() => {
            const [pre, post] = splitAt(t("Invite cleaners you trust. When someone you invited has a good month, you {both} get a bonus on top of your normal pay, every month they keep it up."), "{both}");
            return <>{pre}<b>{t("both")}</b>{post}</>;
          })()}
        </p>
        <button className="btn invitebtn" onClick={share}>
          {copied ? t("Link copied") : t("Invite a cleaner")}
        </button>
        <button className="referhero__how" onClick={() => setShowGoal(true)}>{t("See how it works & what you earn")}</button>
      </div>

      {/* subheading — deliberately NOT the page-title style */}
      <div className="subhead" style={{ marginTop: 18 }}>{t("Your referrals")}</div>
      {rows.length === 0 && (
        <div className="emptyjobs">
          <Mascot mood="sign" size={72} style={{ marginBottom: 10 }} />
          <b style={{ fontSize: 15 }}>{t("No referrals yet")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("Invite a cleaner to start earning.")}</p>
        </div>
      )}

      {rows.map(({ referee, perf, reward }) => {
        const pct = Math.min(100, Math.round((perf.hours / REFERRAL.minHours) * 100));
        const color = reward.eligible ? "#1faa59" : "#e6a700";
        return (
          <button key={referee.id ?? referee.name} className="refrow refrow--tap" onClick={() => setOpenReferee({ referee, perf, reward })}>
            <span className="refavatar">{referee.name[0]}</span>
            <div className="refrow__mid">
              <div className="refrow__name">
                <span className="refdot" style={{ background: color }} />
                {referee.name}
              </div>
              <div className="refrow__meta">
                {tn(perf.cancellations, "{hours}/{min}h · {rating} rating · {n} cancellation", "{hours}/{min}h · {rating} rating · {n} cancellations", { hours: perf.hours, min: REFERRAL.minHours, rating: perf.avgRating.toFixed(2) })}
              </div>
              <div className="refrow__bar"><i style={{ width: pct + "%", background: color }} /></div>
            </div>
            <span className="refrow__status">
              <span className={"refstatus " + (reward.eligible ? "ok" : "wait")}>
                {reward.eligible ? t("On track") : t("Not yet")}
              </span>
              <span className="dayrow__chev"><ChevronRight size={16} /></span>
            </span>
          </button>
        );
      })}

      {showLevels && <LevelsSheet onClose={() => setShowLevels(false)} />}
      {showBadges && <AchievementsSheet onClose={() => setShowBadges(false)} />}

      {/* statements modal */}
      {showStatements && (
        <div className="modal__backdrop" onClick={() => setShowStatements(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 4 }}>
              <b style={{ fontSize: 16 }}>{t("Earnings statements")}</b>
              <button className="iconbtn" onClick={() => setShowStatements(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="card row between" style={{ marginBottom: 14 }}>
              <div>
                <div className="earnmonth__name">{t("This month")}</div>
                <div className="earnmonth__total" style={{ marginTop: 2 }}>€{total.toFixed(0)}</div>
                <div className="tiny muted">{tn(tasks, "{n} job · work + referrals", "{n} jobs · work + referrals")}</div>
              </div>
              <button className="dl" disabled={dlBusy === "cur"} onClick={() => downloadStatement("cur", { kind: "current" })}>{dlBusy === "cur" ? "…" : t("PDF")}</button>
            </div>
            {dlErr && <div className="loginerr" style={{ marginBottom: 12 }}>{dlErr}</div>}
            <div className="label" style={{ marginTop: 0 }}>{t("Monthly statement")}</div>
            <div className="card">
              <div className="row" style={{ gap: 8 }}>
                <Dropdown value={dlMonth} options={MONTHS} onChange={setDlMonth} />
                <div style={{ width: 110 }}><Dropdown value={dlYear} options={YEARS} onChange={setDlYear} /></div>
              </div>
              <button className="btn agent" style={{ marginTop: 12 }} disabled={dlBusy === "mon"}
                onClick={() => downloadStatement("mon", { kind: "month", month: monthNumber(dlMonth), year: Number(dlYear) })}>
                {dlBusy === "mon" ? t("Preparing…") : t("Download")}
              </button>
            </div>
            <div className="label">{t("Yearly income statement")}</div>
            <div className="card">
              <p className="sub" style={{ marginTop: 0 }}>{t("Full-year summary for your tax return.")}</p>
              <Dropdown value={dlYearAnnual} options={YEARS} onChange={setDlYearAnnual} />
              <button className="btn agent" style={{ marginTop: 12 }} disabled={dlBusy === "yr"}
                onClick={() => downloadStatement("yr", { kind: "year", year: Number(dlYearAnnual) })}>
                {dlBusy === "yr" ? t("Preparing…") : t("Download")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* how it works */}
      {showGoal && (
        <div className="modal__backdrop" onClick={() => setShowGoal(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}
            ref={goalSwipe.ref}
            onTouchStart={goalSwipe.onTouchStart} onTouchMove={goalSwipe.onTouchMove} onTouchEnd={goalSwipe.onTouchEnd}>
            <div className="between" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{t("How Refer & earn works")}</b>
              <button className="iconbtn" onClick={() => setShowGoal(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>

            <p className="sub" style={{ marginTop: 0 }}>
              {(() => {
                const [pre, post] = splitAt(t("Share your invite link with a cleaner. Once they join and have a good month, you {both} earn a bonus, and it repeats every month they qualify."), "{both}");
                return <>{pre}<b>{t("both")}</b>{post}</>;
              })()}
            </p>

            <div className="subhead" style={{ marginTop: 14 }}>{t("What they need each month")}</div>
            <div className="goals">
              <div className="goalrow met"><span className="gck"><Check size={15} /></span> {t("Be verified on {app}", { app: APP_NAME })}</div>
              <div className="goalrow met"><span className="gck"><Check size={15} /></span> {t("Work at least {n} hours", { n: REFERRAL.minHours })}</div>
              <div className="goalrow met"><span className="gck"><Check size={15} /></span> {t("Keep a {rating} star rating or better", { rating: REFERRAL.minRating.toFixed(1) })}</div>
              <div className="goalrow met"><span className="gck"><Check size={15} /></span> {t("No more than {n} cancellations", { n: REFERRAL.maxCancellations })}</div>
            </div>

            <div className="subhead" style={{ marginTop: 16 }}>{t("Example")}</div>
            <div className="card examplecard">
              <div className="between"><span className="muted tiny">{t("Cleaner you invited earns")}</span><b>€2,000</b></div>
              <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Your bonus ({pct}%)", { pct: (myShare * 100).toFixed(1) })}</span><b style={{ color: "var(--green)" }}>€{(2000 * myShare).toFixed(0)}</b></div>
              <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Their bonus ({pct}%)", { pct: (REFERRAL.refereeShare * 100).toFixed(1) })}</span><b style={{ color: "var(--green)" }}>€{(2000 * REFERRAL.refereeShare).toFixed(0)}</b></div>
              <div className="divider" />
              <div className="tiny muted">
                {myShare === REFERRAL.refereeShare
                  ? t("So on a €2,000 month you each get €{amount}, for as long as they keep hitting the targets.", { amount: (2000 * myShare).toFixed(0) })
                  : t("So on a €2,000 month you get €{you} and they get €{them}, for as long as they keep hitting the targets.", { you: (2000 * myShare).toFixed(0), them: (2000 * REFERRAL.refereeShare).toFixed(0) })}
              </div>
            </div>

            <div className="note" style={{ marginTop: 14 }}>
              <b>{t("Cancellation policy:")}</b> {t("keeping commitments matters. More than {n} cancellations in a month means no bonus that month (for you and for them), so only accept jobs you can keep.", { n: REFERRAL.maxCancellations })}
            </div>
          </div>
        </div>
      )}

      {/* referee detail — criteria only, NO earnings shown */}
      {openReferee && (
        <RefereeModal
          data={openReferee}
          onClose={() => setOpenReferee(null)}
        />
      )}
    </div>
  );
}

/* ---------------- Referee detail (no money shown) ---------------- */
function RefereeModal({ data, onClose }: {
  data: { referee: Referee; perf: MonthlyPerf; reward: ReferralReward };
  onClose: () => void;
}) {
  const R = getConfig().referral;
  const { referee, perf, reward } = data;
  const checks = [
    { label: t("Verified"), met: referee.verified },
    { label: t("Worked {hours} / {min} h", { hours: perf.hours, min: R.minHours }), met: perf.hours >= R.minHours },
    { label: t("Rating {rating} / {min}", { rating: perf.avgRating.toFixed(2), min: R.minRating.toFixed(1) }), met: perf.avgRating >= R.minRating },
    { label: t("{n} / {max} max cancellations", { n: perf.cancellations, max: R.maxCancellations }), met: perf.cancellations <= R.maxCancellations },
  ];
  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16 }}>{referee.name}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>

        <div className={"refstatus lg " + (reward.eligible ? "ok" : "wait")} style={{ marginBottom: 14 }}>
          {reward.eligible ? t("On track for this month's bonus") : t("Not eligible yet this month")}
        </div>

        {/* performance snapshot — deliberately no earnings */}
        <div className="statgrid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div className="statbox"><div className="statval">{perf.hours}</div><div className="statlbl">{t("Hours")}</div></div>
          <div className="statbox"><div className="statval">{perf.avgRating.toFixed(2)} <Star size={14} style={{ verticalAlign: "-1px" }} /></div><div className="statlbl">{t("Rating")}</div></div>
          <div className="statbox"><div className="statval">{referee.jobs.filter((j) => j.status === "completed").length}</div><div className="statlbl">{t("Jobs done")}</div></div>
          <div className="statbox"><div className="statval" style={{ color: perf.cancellations > R.maxCancellations ? "var(--red)" : undefined }}>{perf.cancellations}</div><div className="statlbl">{t("Cancellations")}</div></div>
        </div>

        <div className="subhead" style={{ marginTop: 16 }}>{t("Bonus checklist")}</div>
        <div className="goals">
          {checks.map((c) => (
            <div key={c.label} className={"goalrow " + (c.met ? "met" : "unmet")}>
              <span className="gck">{c.met ? <Check size={15} /> : <Circle size={15} />}</span> {c.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
