import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { UserPlus, RotateCw, X, Mail, Phone, CalendarOff, Euro, CalendarClock, Briefcase, Trash2, Check, BellRing } from "lucide-react";
import Mascot, { PageHeader } from "../../components/Mascot";
import { useStore } from "../../context/AppStore";
import {
  inviteStaff, resendInvite, revokeInvite, setStaffSchedule, setStaffRate, setAlertsLock, decideRequest, removeStaff,
  type DaySchedule, type Range, type TeamRequest, type TeamStaff,
} from "../../lib/team";
import { DAYS, Avatar, StateBadge, stateLine, teamChanged, useTeam, Sheet, shortDate, type Day } from "./shared";
import { t } from "../../lib/i18n";
import RateCardSheet, { UPCHARGES, upchargeLabel, upchargeOf } from "./RateCardSheet";

function hoursSummary(ds: DaySchedule) {
  const on = DAYS.filter((d) => (ds[d] ?? []).length > 0);
  if (!on.length) return t("No hours set");
  return on.map((d) => `${t(d)} ${ds[d]![0].start}–${ds[d]![0].end}`).join(" · ");
}

function WeekGrid({ ds }: { ds: DaySchedule }) {
  return (
    <div className="wkgrid">
      {DAYS.map((d) => {
        const s = ds[d]?.[0];
        return <span key={d} className={s ? "on" : ""}><b>{t(d)}</b>{s ? <i>{s.start}<br />{s.end}</i> : <i>{t("Off")}</i>}</span>;
      })}
    </div>
  );
}

function RequestCard({ r, who, onDone }: { r: TeamRequest; who: TeamStaff | undefined; onDone: (msg: string) => void }) {
  const { isDemo } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const decide = async (approve: boolean) => {
    setBusy(true); setErr("");
    try {
      await decideRequest(isDemo, r.id, approve);
      onDone(approve ? t("Approved") : t("Declined"));
      teamChanged();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const name = who?.name ?? t("Someone");
  return (
    <div className="card reqcard">
      <div className="row" style={{ gap: 10 }}>
        <Avatar name={name} photo={who?.photoUrl} />
        <div className="grow">
          <b style={{ fontSize: 14 }}>{name}</b>
          <div className="tiny muted">{r.kind === "time_off" ? t("Asked for time off") : t("Asked to change their hours")} · {shortDate(r.created_at)}</div>
        </div>
        <span className={"badge " + (r.kind === "time_off" ? "amber" : "indigo")}>{r.kind === "time_off" ? t("Time off") : t("New hours")}</span>
      </div>
      {r.kind === "time_off" && r.payload.from && r.payload.to && (
        <div style={{ marginTop: 10, fontSize: 14 }}>
          <CalendarOff size={14} style={{ verticalAlign: -2 }} /> {shortDate(r.payload.from)} – {shortDate(r.payload.to)}
          {r.payload.note && <div className="tiny muted" style={{ marginTop: 4 }}>“{r.payload.note}”</div>}
        </div>
      )}
      {r.kind === "weekly" && r.payload.daySchedule && <div style={{ marginTop: 10 }}><WeekGrid ds={r.payload.daySchedule} /></div>}
      {err && <div className="loginerr" style={{ marginTop: 8 }}>{err}</div>}
      <div className="reqcard__acts">
        <button className="btn secondary" disabled={busy} onClick={() => decide(false)}>{t("Decline")}</button>
        <button className="btn" disabled={busy} onClick={() => decide(true)}>{t("Approve")}</button>
      </div>
    </div>
  );
}

function AddStaffSheet({ onClose, onSent }: { onClose: () => void; onSent: (email: string) => void }) {
  const { isDemo } = useStore();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async () => {
    setBusy(true); setErr("");
    try {
      const r = await inviteStaff(isDemo, { firstName: first, lastName: last, email, phone: phone.trim() });
      teamChanged(); onSent(r.invite.email);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Sheet title={t("Add staff")} onClose={onClose} tall>
      <p className="sub" style={{ marginTop: 0 }}>{t("We'll email them a link to set up their work app. It's valid for 7 days.")}</p>
      <div className="row" style={{ gap: 8 }}>
        <div className="grow"><label className="flabel">{t("First name")}</label><input className="input" value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="off" /></div>
        <div className="grow"><label className="flabel">{t("Last name")}</label><input className="input" value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" /></div>
      </div>
      <label className="flabel" style={{ marginTop: 10 }}>{t("Email")}</label>
      <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      <label className="flabel" style={{ marginTop: 10 }}>{t("Phone")}</label>
      <input className="input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
      {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
      <button className="btn" style={{ marginTop: 16, width: "100%" }} disabled={busy || !first.trim() || !last.trim() || !email.trim() || !phone.trim()} onClick={send}>
        {busy ? t("Sending…") : t("Send invite")}
      </button>
    </Sheet>
  );
}

function StaffSheet({ s, onClose }: { s: TeamStaff; onClose: () => void }) {
  const { isDemo, company } = useStore();
  const nav = useNavigate();
  const [editHours, setEditHours] = useState(false);
  const [ds, setDs] = useState<DaySchedule>(() => JSON.parse(JSON.stringify(s.daySchedule || {})));
  const [timeOff, setTimeOff] = useState<Range[]>(s.timeOff || []);
  const [addOff, setAddOff] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [custom, setCustom] = useState(!!s.rateOverride);
  const base = company?.rateCard ?? { weekday: 12, weekend: 14 };
  const [wd, setWd] = useState(String(s.rateOverride?.weekday ?? base.weekday));
  const [we, setWe] = useState(String(s.rateOverride?.weekend ?? base.weekend));
  const ownUp = Number(wd) > 0 && Number(we) > 0 ? upchargeOf({ weekday: Number(wd), weekend: Number(we) }, base) : null;
  const [locked, setLocked] = useState(!!s.alertsLocked);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState("");
  const removed = s.state === "removed";

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr("");
    try { await fn(); setFlash(ok); teamChanged(); setTimeout(() => setFlash(""), 2200); return true; }
    catch (e) { setErr((e as Error).message); return false; }
    finally { setBusy(false); }
  };

  const toggleDay = (d: Day) => setDs((p) => {
    const n = { ...p };
    if ((n[d] ?? []).length) delete n[d]; else n[d] = [{ start: "08:00", end: "16:00" }];
    return n;
  });
  const setSlot = (d: Day, k: "start" | "end", v: string) => setDs((p) => ({ ...p, [d]: [{ ...(p[d]?.[0] ?? { start: "08:00", end: "16:00" }), [k]: v }] }));

  const saveHours = async () => { if (await run(() => setStaffSchedule(isDemo, s.userId, { daySchedule: ds }), t("Hours saved"))) setEditHours(false); };
  const saveOff = async (next: Range[]) => { if (await run(() => setStaffSchedule(isDemo, s.userId, { timeOff: next }), t("Time off saved"))) { setTimeOff(next); setAddOff(false); setFrom(""); setTo(""); } };
  const toggleLock = async () => {
    const next = !locked;
    if (await run(() => setAlertsLock(isDemo, s.userId, next), next ? t("Job alerts locked on") : t("Job alerts unlocked"))) setLocked(next);
  };
  const saveRate = () => run(() => setStaffRate(isDemo, s.userId, custom ? { weekday: Number(wd), weekend: Number(we) } : null), t("Pay rate saved"));
  const doRemove = async () => { if (await run(() => removeStaff(isDemo, s.userId), t("Removed"))) onClose(); };

  const showJobs = () => {
    onClose();
    nav("/business/jobs");
    setTimeout(() => window.dispatchEvent(new CustomEvent("biz-filter-staff", { detail: s.userId })), 60);
  };

  return (
    <Sheet title={s.name} onClose={onClose} tall>
      <div className="row" style={{ gap: 12, marginBottom: 12 }}>
        <Avatar name={s.name} photo={s.photoUrl} lg />
        <div className="grow">
          <StateBadge s={s} />
          <div className="tiny muted" style={{ marginTop: 4 }}>{stateLine(s)}</div>
          {s.joinedAt && <div className="tiny muted">{t("Joined {d}", { d: shortDate(s.joinedAt) })}</div>}
        </div>
      </div>
      {s.state === "paused" && <div className="note amber" style={{ marginBottom: 10 }}>{t("{name}'s phone has notifications off, so they can't get new jobs. Their app stays locked during working hours until they turn them on. Current jobs stay with them.", { name: s.name.split(" ")[0] })}</div>}
      {s.state === "setting_up" && <div className="note" style={{ marginBottom: 10 }}>{t("{name} accepted your invite but hasn't finished setting up their app yet.", { name: s.name.split(" ")[0] })}</div>}
      {flash && <div className="note" style={{ marginBottom: 10 }}><Check size={14} /> {flash}</div>}
      {err && <div className="loginerr" style={{ marginBottom: 10 }}>{err}</div>}

      <div className="card setgroup" style={{ marginTop: 0 }}>
        <a className="setrow setrow--tap" href={"mailto:" + s.email} style={{ textDecoration: "none", color: "inherit" }}>
          <div className="setrow__main"><span className="setrow__ic"><Mail size={16} /></span><div><div className="setrow__label">{s.email}</div><div className="setrow__sub">{t("Email")}</div></div></div>
        </a>
        {s.phone && <a className="setrow setrow--tap" href={"tel:" + s.phone.replace(/\s+/g, "")} style={{ textDecoration: "none", color: "inherit" }}>
          <div className="setrow__main"><span className="setrow__ic"><Phone size={16} /></span><div><div className="setrow__label">{s.phone}</div><div className="setrow__sub">{t("Call")}</div></div></div>
        </a>}
        {!removed && <button className="setrow setrow--tap" onClick={showJobs}>
          <div className="setrow__main"><span className="setrow__ic"><Briefcase size={16} /></span><div><div className="setrow__label">{s.upcoming === 1 ? t("1 upcoming job") : t("{n} upcoming jobs", { n: s.upcoming })}</div><div className="setrow__sub">{t("See their jobs")}</div></div></div>
        </button>}
      </div>

      {!removed && <>
        <div className="teamsec">{t("Weekly hours")}</div>
        {!editHours ? (
          <div className="card" style={{ padding: 12 }}>
            <WeekGrid ds={ds} />
            <button className="linklike" style={{ marginTop: 10 }} onClick={() => setEditHours(true)}><CalendarClock size={14} style={{ verticalAlign: -2 }} /> {t("Change hours")}</button>
          </div>
        ) : (
          <div className="card" style={{ padding: 12 }}>
            {DAYS.map((d) => {
              const slot = ds[d]?.[0];
              return (
                <div key={d} className="dayedit">
                  <span className="dayedit__d">{t(d)}</span>
                  {slot ? <>
                    <input className="input" type="time" value={slot.start} onChange={(e) => setSlot(d, "start", e.target.value)} />
                    <span className="tiny muted">–</span>
                    <input className="input" type="time" value={slot.end} onChange={(e) => setSlot(d, "end", e.target.value)} />
                  </> : <span className="dayedit__off grow">{t("Off")}</span>}
                  <button className={"switch sm" + (slot ? " on" : "")} onClick={() => toggleDay(d)} aria-label={t(d)}><span className="switch__dot" /></button>
                </div>
              );
            })}
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn secondary grow" onClick={() => { setDs(JSON.parse(JSON.stringify(s.daySchedule || {}))); setEditHours(false); }}>{t("Cancel")}</button>
              <button className="btn grow" disabled={busy} onClick={saveHours}>{t("Save hours")}</button>
            </div>
          </div>
        )}

        <div className="teamsec">{t("Time off")}</div>
        <div className="card" style={{ padding: 12 }}>
          {timeOff.length === 0 && !addOff && <div className="tiny muted">{t("No time off booked")}</div>}
          {timeOff.map((r, i) => (
            <div key={r.from + i} className="tofrow">
              <CalendarOff size={14} />
              <span className="grow">{shortDate(r.from)} – {shortDate(r.to)}{r.note ? ` · ${r.note}` : ""}</span>
              <button className="iconbtn" aria-label={t("Remove")} disabled={busy} onClick={() => saveOff(timeOff.filter((_, k) => k !== i))}><X size={14} /></button>
            </div>
          ))}
          {addOff ? <>
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <div className="grow"><label className="flabel">{t("From")}</label><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="grow"><label className="flabel">{t("To")}</label><input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
            </div>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn secondary grow" onClick={() => setAddOff(false)}>{t("Cancel")}</button>
              <button className="btn grow" disabled={busy || !from || !to || to < from} onClick={() => saveOff([...timeOff, { from, to }])}>{t("Add")}</button>
            </div>
          </> : <button className="linklike" style={{ marginTop: 8 }} onClick={() => setAddOff(true)}>+ {t("Add time off")}</button>}
        </div>

        {!removed && <>
          <div className="teamsec">{t("Job alerts")}</div>
          <div className="card setgroup" style={{ margin: 0 }}>
            <div className="setrow">
              <div className="setrow__main" style={{ alignItems: "flex-start" }}>
                <span className="setrow__ic setrow__ic--agent"><BellRing size={17} /></span>
                <div style={{ minWidth: 0 }}>
                  <div className="setrow__label">{t("Always on")}</div>
                  <div className="setrow__sub">{locked
                    ? t("{name} can't turn job alerts off. Only you can change this.", { name: s.name.split(" ")[0] })
                    : t("{name} manages their own job alerts.", { name: s.name.split(" ")[0] })}</div>
                </div>
              </div>
              <button className={"switch" + (locked ? " on" : "")} disabled={busy} onClick={toggleLock} aria-label={t("Always on")}><span className="switch__dot" /></button>
            </div>
          </div>
        </>}

        <div className="teamsec">{t("Pay rate")}</div>
        <div className="card" style={{ padding: 12 }}>
          <div className="segmini segmini--full">
            <button className={!custom ? "active" : ""} onClick={() => setCustom(false)}>{t("Company rate")}</button>
            <button className={custom ? "active" : ""} onClick={() => setCustom(true)}>{t("Custom")}</button>
          </div>
          {!custom ? (
            <div className="tiny muted" style={{ marginTop: 10 }}>{t("€{a}/h weekdays · €{b}/h weekends", { a: base.weekday ?? 0, b: base.weekend ?? 0 })}</div>
          ) : (
            <>
              <div className="tiny muted" style={{ marginTop: 10, marginBottom: 6 }}>{t("Upcharge on the company rate (€{a} / €{b})", { a: base.weekday ?? 0, b: base.weekend ?? 0 })}</div>
              <div className="chips">
                {UPCHARGES.map((n) => <button key={n} className={"chip" + (ownUp === n ? " active" : "")}
                  onClick={() => { setWd(String((base.weekday ?? 0) + n)); setWe(String((base.weekend ?? 0) + n)); }}>+€{n}</button>)}
              </div>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <div className="grow"><label className="flabel"><Euro size={12} /> {t("Weekday")}</label><input className="input" type="number" inputMode="decimal" value={wd} onChange={(e) => setWd(e.target.value)} /></div>
                <div className="grow"><label className="flabel"><Euro size={12} /> {t("Weekend")}</label><input className="input" type="number" inputMode="decimal" value={we} onChange={(e) => setWe(e.target.value)} /></div>
              </div>
              {ownUp !== null && ownUp !== 0 && <div className="tiny" style={{ marginTop: 6, color: "var(--indigo-ink)" }}>{t("{u}/h on the company rate", { u: upchargeLabel(ownUp) })}</div>}
            </>
          )}
          {(custom !== !!s.rateOverride || (custom && (Number(wd) !== s.rateOverride?.weekday || Number(we) !== s.rateOverride?.weekend))) &&
            <button className="btn" style={{ width: "100%", marginTop: 10 }} disabled={busy} onClick={saveRate}>{t("Save pay rate")}</button>}
        </div>

        <div style={{ marginTop: 18 }}>
          {!confirmRemove ? (
            <button className="linklike" style={{ color: "var(--red)" }} onClick={() => setConfirmRemove(true)}><Trash2 size={14} style={{ verticalAlign: -2 }} /> {t("Remove from team")}</button>
          ) : (
            <div className="card" style={{ padding: 12 }}>
              <b style={{ fontSize: 14 }}>{t("Remove {name}?", { name: s.name.split(" ")[0] })}</b>
              <p className="sub" style={{ margin: "4px 0 10px" }}>{s.upcoming > 0
                ? t("They still have {n} upcoming jobs. Move them to someone else first.", { n: s.upcoming })
                : t("They'll lose access to your jobs straight away. Their past jobs stay in your records.")}</p>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn secondary grow" onClick={() => setConfirmRemove(false)}>{t("Keep")}</button>
                <button className="btn grow" style={{ background: "var(--red)" }} disabled={busy} onClick={doRemove}>{t("Remove")}</button>
              </div>
            </div>
          )}
        </div>
      </>}
    </Sheet>
  );
}

function rateLine(s: TeamStaff, base: { weekday?: number; weekend?: number }) {
  const o = s.rateOverride;
  if (!o) return t("Company rate · €{a} / €{b} weekend", { a: base.weekday ?? 0, b: base.weekend ?? 0 });
  const up = upchargeOf(o, base);
  return up !== null && up !== 0
    ? t("Own rate {u} · €{a} / €{b} weekend", { u: upchargeLabel(up), a: o.weekday, b: o.weekend })
    : t("Own rate · €{a} / €{b} weekend", { a: o.weekday, b: o.weekend });
}

export default function BusinessTeam() {
  const { isDemo, company } = useStore();
  const [rates, setRates] = useState(false);
  const base = company?.rateCard ?? {};
  const { data, err } = useTeam();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [flash, setFlash] = useState("");
  const [busyInv, setBusyInv] = useState<string | null>(null);

  const say = (m: string) => { setFlash(m); setTimeout(() => setFlash(""), 2600); };
  const staff = data?.staff ?? [];
  const current = staff.filter((s) => s.state !== "removed");
  const openStaff = staff.find((s) => s.userId === open);

  const invAct = async (id: string, kind: "resend" | "revoke") => {
    setBusyInv(id);
    try {
      if (kind === "resend") { await resendInvite(isDemo, id); say(t("Invite sent again")); }
      else { await revokeInvite(isDemo, id); say(t("Invite cancelled")); }
      teamChanged();
    } catch (e) { say((e as Error).message); }
    setBusyInv(null);
  };

  return (
    <div className="pad">
      <PageHeader title={t("Team")} scene="hello" />
      <button className="btn" style={{ width: "100%", marginBottom: 12 }} onClick={() => setAdding(true)}><UserPlus size={16} style={{ verticalAlign: -3 }} /> {t("Add staff")}</button>
      {flash && <div className="note" style={{ marginBottom: 10 }}><Check size={14} /> {flash}</div>}
      {err && <div className="loginerr">{err}</div>}
      {!data && !err && <div className="tiny muted" style={{ textAlign: "center", padding: 24 }}>{t("Loading…")}</div>}

      {data && data.requests.length > 0 && <>
        <div className="teamsec">{t("Needs your OK")} · {data.requests.length}</div>
        {data.requests.map((r) => <RequestCard key={r.id} r={r} who={staff.find((s) => s.userId === r.user_id)} onDone={say} />)}
      </>}

      {data && current.length === 0 && data.invites.length === 0 && (
        <div className="emptyjobs">
          <Mascot mood="happy" size={96} style={{ marginBottom: 14 }} />
          <b style={{ fontSize: 16 }}>{t("Add your first cleaner")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Invite them by email. They get a work-only app and their jobs show up here.")}</p>
        </div>
      )}

      {current.length > 0 && <>
        <div className="between">
          <div className="teamsec">{t("Staff")} · {current.length}</div>
          <button className="linklike tiny" onClick={() => setRates(true)}><Euro size={12} style={{ verticalAlign: -1 }} /> {t("Rates")}</button>
        </div>
        <div className="card setgroup" style={{ marginTop: 0 }}>
          {current.map((s) => (
            <button key={s.userId} className="teamrow" onClick={() => setOpen(s.userId)}>
              <Avatar name={s.name} photo={s.photoUrl} />
              <div className="teamrow__main">
                <div className="teamrow__name">{s.name}</div>
                <div className="tiny" style={{ color: s.state === "paused" ? "var(--amber)" : "var(--muted)" }}>{stateLine(s)}</div>
                <div className="tiny muted">{hoursSummary(s.daySchedule)}</div>
                <div className="tiny" style={{ color: s.rateOverride ? "var(--indigo-ink)" : "var(--muted)" }}>{rateLine(s, base)}</div>
              </div>
              <StateBadge s={s} />
            </button>
          ))}
        </div>
      </>}

      {data && data.invites.length > 0 && <>
        <div className="teamsec">{t("Invited")} · {data.invites.length}</div>
        <div className="card setgroup" style={{ marginTop: 0 }}>
          {data.invites.map((i) => (
            <div key={i.id} className="teamrow" style={{ cursor: "default" }}>
              <Avatar name={`${i.first_name} ${i.last_name}`} />
              <div className="teamrow__main">
                <div className="teamrow__name">{i.first_name} {i.last_name}</div>
                <div className="tiny muted">{i.email}</div>
                <div className="tiny muted">{t("Link valid until {d}", { d: shortDate(i.expires_at) })}</div>
              </div>
              <button className="iconbtn" aria-label={t("Send again")} disabled={busyInv === i.id} onClick={() => invAct(i.id, "resend")}><RotateCw size={15} /></button>
              <button className="iconbtn" aria-label={t("Cancel invite")} disabled={busyInv === i.id} onClick={() => invAct(i.id, "revoke")}><X size={15} /></button>
            </div>
          ))}
        </div>
      </>}


      {adding && <AddStaffSheet onClose={() => setAdding(false)} onSent={(email) => { setAdding(false); say(t("Invite sent to {email}", { email })); }} />}
      {openStaff && <StaffSheet key={openStaff.userId} s={openStaff} onClose={() => setOpen(null)} />}
      {rates && <RateCardSheet onClose={() => setRates(false)} />}
    </div>
  );
}
