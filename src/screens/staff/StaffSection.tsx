import { useState } from "react";
import { Building2, CalendarClock, CalendarOff, ChevronRight, Inbox, Pencil, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { requestChange, cancelRequest, type DaySchedule, type TeamRequest } from "../../lib/team";
import { DAYS, Sheet, shortDate, teamChanged, useMyCompany, type Day } from "../business/shared";
import { t } from "../../lib/i18n";

const DAY_NAME: Record<Day, string> = {
  Mon: t("Monday"), Tue: t("Tuesday"), Wed: t("Wednesday"), Thu: t("Thursday"),
  Fri: t("Friday"), Sat: t("Saturday"), Sun: t("Sunday"),
};
const todayISO = () => new Date().toISOString().slice(0, 10);

function requestLine(r: TeamRequest) {
  if (r.kind === "time_off") {
    const p = r.payload;
    return p.from === p.to ? t("Time off · {d}", { d: shortDate(p.from!) }) : t("Time off · {a} – {b}", { a: shortDate(p.from!), b: shortDate(p.to!) });
  }
  return t("New weekly hours");
}

function statusBadge(s: string) {
  if (s === "approved") return <span className="badge green">{t("Approved")}</span>;
  if (s === "declined") return <span className="badge red">{t("Declined")}</span>;
  if (s === "cancelled") return <span className="badge">{t("Cancelled")}</span>;
  return <span className="badge amber">{t("Waiting")}</span>;
}

// Account section for staff of a company: their hours are set by the company,
// so everything here is view-only or a request the owner approves.
export default function StaffSection() {
  const { isDemo, agentProfile } = useStore();
  const { data, err } = useMyCompany();
  const [sheet, setSheet] = useState<"schedule" | "weekly" | "timeoff" | "requests" | null>(null);
  const sched = (agentProfile.daySchedule ?? {}) as DaySchedule;
  const timeOff = (agentProfile.timeOff ?? []).filter((r) => r.to >= todayISO());
  const company = data?.company;
  const requests = data?.requests ?? [];
  const pending = requests.filter((r) => r.status === "pending").length;
  const close = () => setSheet(null);

  return (
    <>
      <div className="acct-sec">{t("Your company")}</div>
      <div className="card staffco">
        <span className="staffco__logo">
          {company?.logoUrl ? <img src={company.logoUrl} alt="" /> : company ? company.name.slice(0, 1).toUpperCase() : <Building2 size={18} />}
        </span>
        <div style={{ minWidth: 0 }}>
          <b className="staffco__name">{company?.name ?? (err ? t("Couldn't load your company") : t("Loading…"))}</b>
          <div className="tiny muted">{t("Your company sets your hours and sends you jobs.")}</div>
        </div>
      </div>

      <div className="card setgroup acct-grp">
        <div className="setrow setrow--tap" onClick={() => setSheet("schedule")}>
          <div className="setrow__main">
            <span className="setrow__ic setrow__ic--agent"><CalendarClock size={17} /></span>
            <span className="setrow__label">{t("My schedule")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        <div className="setrow setrow--tap" onClick={() => setSheet("weekly")}>
          <div className="setrow__main">
            <span className="setrow__ic setrow__ic--agent"><Pencil size={17} /></span>
            <span className="setrow__label">{t("Request a change")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        <div className="setrow setrow--tap" onClick={() => setSheet("timeoff")}>
          <div className="setrow__main">
            <span className="setrow__ic setrow__ic--agent"><CalendarOff size={17} /></span>
            <span className="setrow__label">{t("Request time off")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        <div className="setrow setrow--tap" onClick={() => setSheet("requests")}>
          <div className="setrow__main">
            <span className="setrow__ic setrow__ic--agent"><Inbox size={17} /></span>
            <span className="setrow__label">{t("My requests")}</span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {pending > 0 && <span className="setrow__badge">{pending}</span>}
            <span className="dayrow__chev"><ChevronRight size={16} /></span>
          </div>
        </div>
      </div>

      <div className="tiny muted" style={{ textAlign: "center", margin: "10px 16px 4px" }}>
        {t("Only {company} can remove you from the team.", { company: company?.name ?? t("your company") })}
      </div>

      {sheet === "schedule" && (
        <Sheet title={t("My schedule")} onClose={close} tall>
          <div className="schedview">
            {DAYS.map((d) => {
              const slots = sched[d] ?? [];
              return (
                <div key={d} className="schedview__row">
                  <span>{DAY_NAME[d]}</span>
                  {slots.length ? <b>{slots.map((s) => `${s.start}–${s.end}`).join(", ")}</b> : <span className="muted">{t("Off")}</span>}
                </div>
              );
            })}
          </div>
          <div className="teamsec">{t("Time off")}</div>
          {timeOff.length === 0
            ? <div className="tiny muted">{t("No time off booked.")}</div>
            : timeOff.map((r) => (
              <div key={r.from} className="schedview__row">
                <span><CalendarOff size={13} style={{ verticalAlign: -2 }} /> {r.from === r.to ? shortDate(r.from) : `${shortDate(r.from)} – ${shortDate(r.to)}`}</span>
              </div>
            ))}
          <div className="note" style={{ marginTop: 14 }}>{t("Only your company can change your hours. Send a request and they'll approve it.")}</div>
          <div style={{ height: 12 }} />
          <button className="btn secondary" onClick={() => setSheet("weekly")}>{t("Request a change")}</button>
        </Sheet>
      )}
      {sheet === "weekly" && <WeeklySheet initial={sched} isDemo={isDemo} onClose={close} />}
      {sheet === "timeoff" && <TimeOffSheet isDemo={isDemo} onClose={close} />}
      {sheet === "requests" && <RequestsSheet requests={requests} isDemo={isDemo} onClose={close} />}
    </>
  );
}

function RequestRow({ r, isDemo }: { r: TeamRequest; isDemo: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function cancel() {
    setBusy(true); setErr("");
    try { await cancelRequest(isDemo, r.id); teamChanged(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="setrow" style={{ alignItems: "flex-start" }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="setrow__label">{requestLine(r)}</div>
        <div className="setrow__sub">{t("Sent {d}", { d: shortDate(r.created_at) })}{r.payload.note ? ` · ${r.payload.note}` : ""}</div>
        {err && <div className="loginerr">{err}</div>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {statusBadge(r.status)}
        {r.status === "pending" && (
          <button className="iconbtn" disabled={busy} onClick={cancel} aria-label={t("Cancel request")}><X size={14} /></button>
        )}
      </div>
    </div>
  );
}

function WeeklySheet({ initial, isDemo, onClose }: { initial: DaySchedule; isDemo: boolean; onClose: () => void }) {
  const [week, setWeek] = useState<DaySchedule>(() => JSON.parse(JSON.stringify(initial)));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);
  const toggle = (d: Day) => setWeek((w) => ({ ...w, [d]: w[d]?.length ? [] : [{ start: "09:00", end: "17:00" }] }));
  const setTime = (d: Day, k: "start" | "end", v: string) => setWeek((w) => ({ ...w, [d]: [{ ...(w[d]?.[0] ?? { start: "09:00", end: "17:00" }), [k]: v }] }));

  async function send() {
    setErr("");
    for (const d of DAYS) {
      const s = week[d]?.[0];
      if (s && s.start >= s.end) { setErr(t("On {day} the end time must be after the start.", { day: DAY_NAME[d] })); return; }
    }
    setBusy(true);
    try { await requestChange(isDemo, "weekly", { daySchedule: week, note: note.trim() || undefined }); teamChanged(); setSent(true); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  if (sent) return (
    <Sheet title={t("Request sent")} onClose={onClose}>
      <p className="sub">{t("Your company will review your new hours. You'll get a notification when they decide.")}</p>
      <div style={{ height: 12 }} />
      <button className="btn" onClick={onClose}>{t("Done")}</button>
    </Sheet>
  );

  return (
    <Sheet title={t("Request a change")} onClose={onClose} tall>
      <p className="tiny muted" style={{ marginTop: -4, marginBottom: 10 }}>{t("Pick the hours you'd like to work each week.")}</p>
      {DAYS.map((d) => {
        const s = week[d]?.[0];
        return (
          <div key={d} className="weekedit">
            <button type="button" className={"chip" + (s ? " active" : "")} onClick={() => toggle(d)}>{DAY_NAME[d].slice(0, 3)}</button>
            {s ? (
              <div className="row" style={{ gap: 6, flex: 1 }}>
                <input className="input" type="time" value={s.start} onChange={(e) => setTime(d, "start", e.target.value)} />
                <span className="muted">–</span>
                <input className="input" type="time" value={s.end} onChange={(e) => setTime(d, "end", e.target.value)} />
              </div>
            ) : <span className="tiny muted" style={{ flex: 1 }}>{t("Off")}</span>}
          </div>
        );
      })}
      <label className="flabel" style={{ marginTop: 10 }}>{t("Note for your company (optional)")}</label>
      <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("e.g. School run on Tuesdays")} />
      {err && <div className="loginerr" role="alert">{err}</div>}
      <div style={{ height: 12 }} />
      <button className="btn agent" disabled={busy} onClick={send}>{busy ? t("Sending…") : t("Send request")}</button>
    </Sheet>
  );
}

function TimeOffSheet({ isDemo, onClose }: { isDemo: boolean; onClose: () => void }) {
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);

  async function send() {
    setErr("");
    if (!from || !to) { setErr(t("Pick the first and last day.")); return; }
    if (from < todayISO()) { setErr(t("Pick a day from today onwards.")); return; }
    if (to < from) { setErr(t("The last day can't be before the first day.")); return; }
    setBusy(true);
    try { await requestChange(isDemo, "time_off", { from, to, note: note.trim() || undefined }); teamChanged(); setSent(true); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  if (sent) return (
    <Sheet title={t("Request sent")} onClose={onClose}>
      <p className="sub">{t("Your company will review your time off. You'll get a notification when they decide.")}</p>
      <div style={{ height: 12 }} />
      <button className="btn" onClick={onClose}>{t("Done")}</button>
    </Sheet>
  );

  return (
    <Sheet title={t("Request time off")} onClose={onClose}>
      <div className="row" style={{ gap: 8 }}>
        <div className="grow"><label className="flabel">{t("First day")}</label>
          <input className="input" type="date" min={todayISO()} value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></div>
        <div className="grow"><label className="flabel">{t("Last day")}</label>
          <input className="input" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      <label className="flabel" style={{ marginTop: 10 }}>{t("Reason (optional)")}</label>
      <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("e.g. Family trip")} />
      {err && <div className="loginerr" role="alert">{err}</div>}
      <div style={{ height: 12 }} />
      <button className="btn agent" disabled={busy} onClick={send}>{busy ? t("Sending…") : t("Send request")}</button>
    </Sheet>
  );
}

function RequestsSheet({ requests, isDemo, onClose }: { requests: TeamRequest[]; isDemo: boolean; onClose: () => void }) {
  const waiting = requests.filter((r) => r.status === "pending");
  const past = requests.filter((r) => r.status !== "pending");
  const [tab, setTab] = useState<"waiting" | "past">(waiting.length || !past.length ? "waiting" : "past");
  const list = tab === "waiting" ? waiting : past;
  return (
    <Sheet title={t("My requests")} onClose={onClose} tall>
      <div className="segmini segmini--full" style={{ marginBottom: 12 }}>
        <button className={tab === "waiting" ? "active" : ""} onClick={() => setTab("waiting")}>{t("Waiting ({n})", { n: waiting.length })}</button>
        <button className={tab === "past" ? "active" : ""} onClick={() => setTab("past")}>{t("Past")}</button>
      </div>
      {list.length === 0
        ? <div className="tiny muted" style={{ textAlign: "center", padding: "24px 0" }}>{tab === "waiting" ? t("No requests waiting.") : t("No past requests yet.")}</div>
        : <div className="card setgroup">{list.map((r) => <RequestRow key={r.id} r={r} isDemo={isDemo} />)}</div>}
    </Sheet>
  );
}
