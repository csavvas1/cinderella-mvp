import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, MapPin } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../../context/AppStore";
import Mascot, { PageHeader } from "../../components/Mascot";
import RiveMascot from "../../components/RiveMascot";
import type { Job } from "../../types";
import { t, tn, LOCALE, localized } from "../../lib/i18n";

export default function Calendar() {
  const { jobs, agentProfile, myUid } = useStore();
  // accepted + pending offers + completed jobs — ONLY those assigned to this
  // agent (cleaner_uid = me), not jobs the user booked as a customer.
  const visible = jobs.filter((j) => j.cleanerUid === myUid &&
    (j.status === "approved" || j.status === "pending" || j.status === "completed"));
  return (
    <div className="pad">
      <PageHeader title={t("Calendar")} scene="calendar" />
      <JobCalendar jobs={visible} daySchedule={agentProfile.daySchedule ?? {}} />
    </div>
  );
}

// Map job status to CSS color value for the Apple-style pill indicator
const DOT_COLOR: Record<string, string> = {
  up: "#0e7c7b",    // teal - approved/accepted
  wait: "#d97706",  // amber   — pending
  done: "#16a34a",  // green   — completed
  cancelled: "#dc2626", // red — cancelled
};

// Build inline background style for 1/2/3-segment pill (Apple Calendar style)
function pillStyle(statuses: string[]): React.CSSProperties {
  const colors = statuses.map((s) => DOT_COLOR[s] ?? "#0e7c7b");
  if (colors.length === 1) return { background: colors[0] };
  const step = 100 / colors.length;
  const stops = colors.map((c, i) => {
    const from = i * step;
    const to = (i + 1) * step;
    return `${c} ${from}% ${to}%`;
  });
  return { background: `linear-gradient(to right, ${stops.join(", ")})` };
}

function pad(n: number) { return String(n).padStart(2, "0"); }
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toMin(time: string) {
  const [hh, mm] = time.split(":").map(Number);
  return hh * 60 + mm;
}
function fromMin(total: number) {
  return `${pad(Math.floor((total / 60) % 24))}:${pad(total % 60)}`;
}
function addHours(time: string, h: number) {
  return fromMin(toMin(time) + Math.round(h * 60));
}
// weekday short name (Mon/Tue/...) for a given ISO date — matches daySchedule keys
const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dowShort(dateISO: string) {
  return DOW_SHORT[new Date(dateISO + "T00:00:00").getDay()];
}
// Monday-first single-letter weekday headers in the UI language (2024-01-01 is a Monday)
const DOW_INITIALS = localized(() => Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(LOCALE, { weekday: "narrow" })));

function jobEarn(j: Job) {
  return j.cleanerPay ?? +(j.ratePerHour * j.durationHours).toFixed(2);
}

function JobCalendar({ jobs, daySchedule }: { jobs: Job[]; daySchedule: Record<string, { start: string; end: string }[]> }) {
  const nav = useNavigate();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState<string | null>(null);

  const now = new Date();
  const y = month.getFullYear();
  const m = month.getMonth();
  const first = new Date(y, m, 1);
  const startDow = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const byDate = useMemo(() => {
    const map: Record<string, Job[]> = {};
    jobs.forEach((j) => { (map[j.date] ??= []).push(j); });
    // keep each day time-sorted so route/gap logic + display are chronological
    Object.values(map).forEach((list) => list.sort((a, b) => toMin(a.time) - toMin(b.time)));
    return map;
  }, [jobs]);

  const monthName = month.toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
  const cells: (number | null)[] = [...Array(startDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const iso = (day: number) => `${y}-${pad(m + 1)}-${pad(day)}`;
  const today = todayISO();

  // Agents can browse BACK into past months — they need completed-job history
  // and past earnings. (Customers can't; that calendar is forward-only.) Past
  // *days* are still dimmed + non-actionable below.
  const selJobs = selected ? byDate[selected] ?? [] : [];

  // ---- selected-day summary (jobs / hours / km / earnings) ----
  const summary = useMemo(() => {
    if (!selected) return null;
    const live = selJobs.filter((j) => j.status !== "declined");
    if (live.length === 0) return null;
    const hours = live.reduce((s, j) => s + j.durationHours, 0);
    const earn = live.reduce((s, j) => s + jobEarn(j), 0);
    return { count: live.length, hours, earn };
  }, [selected, selJobs]);

  // ---- gap / overlap check between consecutive jobs on the selected day ----
  // Flags a tight turnaround: previous job's end + travel time overruns the next
  // job's start. Rough travel model: 3 min per km (city driving). Purely a
  // heads-up — the agent still decides.
  function turnaroundWarn(prev: Job, next: Job): string | null {
    const prevEnd = toMin(prev.time) + Math.round(prev.durationHours * 60);
    const travelMin = Math.round((next.distanceFromPrevKm ?? 0) * 3);
    const slack = toMin(next.time) - (prevEnd + travelMin);
    if (slack < 0) return t("overlaps by {n}m", { n: -slack });
    if (slack < 15) return t("only {n}m gap", { n: slack });
    return null;
  }

  const workBands = selected ? (daySchedule[dowShort(selected)] ?? []) : [];

  const upcoming = useMemo(() => jobs
    .filter((j) => j.date >= today && (j.status === "approved" || j.status === "pending"))
    .sort((a, b) => a.date.localeCompare(b.date) || toMin(a.time) - toMin(b.time))
    .slice(0, 5), [jobs, today]);

  const isCurrentMonth = y === now.getFullYear() && m === now.getMonth();

  return (
    <div style={{ marginTop: 4 }}>
     <div className="ccal">
      <div className="ccal__nav">
        <b className="ccal__month">{monthName}</b>
        {!isCurrentMonth && (
          <button className="ccal__today" onClick={() => { setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(today); }}>{t("Today")}</button>
        )}
        <button className="ccal__arrow" onClick={() => setMonth(new Date(y, m - 1, 1))} aria-label={t("Previous month")}><ChevronLeft size={18} /></button>
        <button className="ccal__arrow" onClick={() => setMonth(new Date(y, m + 1, 1))} aria-label={t("Next month")}><ChevronRight size={18} /></button>
      </div>
      <div className="calgrid calhead dotcal">
        {DOW_INITIALS.map((d, i) => <div key={i} className="caldow">{d}</div>)}
      </div>
      <div className="calgrid dotcal">
        {cells.map((day, i) => {
          if (day === null) return <div key={i} />;
          const date = iso(day);
          const list = (byDate[date] ?? []).filter((j) => j.status !== "declined");
          const count = list.length;
          const isPast = date < today;
          const dotStatuses = list.slice(0, 3).map((j) =>
            j.status === "pending" ? "wait" : j.status === "completed" ? "done" : "up");
          const cls =
            "calcell" +
            (count ? " has" : "") +
            (date === today ? " today" : "") +
            (isPast ? " past" : "") +
            (selected === date ? " sel" : "");
          return (
            <button key={i} className={cls} disabled={isPast && count === 0}
              aria-pressed={selected === date}
              onClick={() => { if (!(isPast && count === 0)) setSelected(selected === date ? null : date); }}>
              <span className="calnum">{day}</span>
              <span className="caldots" aria-label={count ? tn(count, "{n} job", "{n} jobs") : undefined}>
                {dotStatuses.length > 0 && (
                  <span className="cdot-pill" data-count={dotStatuses.length} style={pillStyle(dotStatuses)} />
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="ccal__legend">
        <span><i style={{ background: DOT_COLOR.up }} />{t("Accepted")}</span>
        <span><i style={{ background: DOT_COLOR.wait }} />{t("Pending")}</span>
        <span><i style={{ background: DOT_COLOR.done }} />{t("Completed")}</span>
      </div>
     </div>

      {!selected && (
        <div className="dayp">
          <div className="dayp__head"><div className="dayp__date">{t("Upcoming")}</div></div>
          {upcoming.length === 0 ? (
            <div className="emptyday">
              <RiveMascot mood="Sleepy" size={48} fallback={<Mascot mood="sleepy" size={48} />} />
              <div className="emptyday__txt">
                <b style={{ fontSize: 14 }}>{t("No upcoming jobs")}</b>
                <p className="sub" style={{ margin: "3px 0 0", fontSize: 12 }}>{t("New requests show up on the Jobs tab.")}</p>
                <button className="btn sm" onClick={() => nav("/agent/jobs")}>{t("See jobs")}</button>
              </div>
            </div>
          ) : upcoming.map((j) => {
            const d = new Date(j.date + "T00:00:00");
            const tone = j.status === "pending" ? "wait" : "up";
            return (
              <button key={j.id} className={"upnext upnext--" + tone} onClick={() => nav("/agent/job/" + j.id)}>
                <span className="upnext__date">
                  <span>{d.toLocaleDateString(LOCALE, { weekday: "short" })}</span>
                  <b>{d.getDate()}</b>
                  <span>{d.toLocaleDateString(LOCALE, { month: "short" })}</span>
                </span>
                <span className="upnext__body">
                  <span className="upnext__top">
                    <b className="daycard__name">{j.customerName}</b>
                    <span className={"badge " + (j.status === "pending" ? "amber" : "indigo")}>{j.status === "pending" ? t("Pending") : t("Accepted")}</span>
                  </span>
                  <span className="daycard__meta"><Clock size={14} /><span>{j.time}–{addHours(j.time, j.durationHours)} · €{jobEarn(j).toFixed(2)}</span></span>
                  <span className="daycard__meta"><MapPin size={14} /><span>{j.address}</span></span>
                </span>
                <ChevronRight size={16} className="upnext__chev" />
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <div className="dayp">
          <div className="dayp__head">
            <div className="dayp__date">
              {new Date(selected + "T00:00:00").toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}
            </div>
          </div>

          {/* working hours for this weekday (context from the agent's schedule) */}
          {workBands.length > 0 && (
            <div className="tiny muted" style={{ marginBottom: 8 }}>
              {t("Working hours: {hours}", { hours: workBands.map((b) => `${b.start}–${b.end}`).join(", ") })}
            </div>
          )}
          {workBands.length === 0 && (
            <div className="tiny muted" style={{ marginBottom: 8 }}>{t("Day off (no working hours set)")}</div>
          )}

          {/* day summary */}
          {summary && (
            <div className="card daysum">
              <div className="daysum__item"><b>{summary.count}</b><span>{tn(summary.count, "job", "jobs")}</span></div>
              <div className="daysum__item"><b>{t("{n}h", { n: summary.hours })}</b><span>{t("work")}</span></div>
              <div className="daysum__item"><b>€{summary.earn.toFixed(0)}</b><span>{t("earn")}</span></div>
            </div>
          )}

          {selJobs.length === 0 && (
            <div className="emptyday">
              <RiveMascot mood="Sleepy" size={48} fallback={<Mascot mood="sleepy" size={48} />} />
              <div className="emptyday__txt">
                <b style={{ fontSize: 14 }}>{t("No jobs this day.")}</b>
              </div>
            </div>
          )}
          {selJobs.map((j, idx) => {
            const prev = idx > 0 ? selJobs[idx - 1] : null;
            const warn = prev ? turnaroundWarn(prev, j) : null;
            return (
              <div key={j.id}>
                {warn && <div className="turnwarn">{t("Tight turnaround: {warn}", { warn })}</div>}
                <div className="card" onClick={() => nav("/agent/job/" + j.id)} style={{ cursor: "pointer" }}>
                  <div className="between">
                    <b style={{ fontSize: 14 }}>{j.time} – {addHours(j.time, j.durationHours)}</b>
                    <span className={"badge " + (j.status === "pending" ? "amber" : j.status === "completed" ? "green" : "indigo")}>
                      {j.status === "pending" ? t("Pending") : j.status === "completed" ? t("Completed") : t("Accepted")}
                    </span>
                  </div>
                  <div className="tiny muted" style={{ marginTop: 4 }}>{j.customerName} · {j.address}</div>
                  <div className="tiny muted">{t("{n}h", { n: j.durationHours })} · €{jobEarn(j).toFixed(2)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
