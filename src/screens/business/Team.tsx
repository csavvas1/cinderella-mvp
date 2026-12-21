import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { UserPlus, RotateCw, X, Mail, Phone, CalendarOff, Euro, CalendarClock, Briefcase, Trash2, Check, ChevronDown, ChevronRight, ShieldCheck, Sparkles } from "lucide-react";
import Mascot, { PageHeader } from "../../components/Mascot";
import { useStore } from "../../context/AppStore";
import {
  inviteStaff, resendInvite, revokeInvite, setStaffSchedule, setStaffRate, setStaffCities, decideRequest, removeStaff, removeAdmin,
  type DaySchedule, type Range, type TeamRequest, type TeamStaff, type TeamAdmin, type TeamRole,
} from "../../lib/team";
import { DAYS, Avatar, StateBadge, teamChanged, useTeam, Sheet, shortDate, type Day } from "./shared";
import { t } from "../../lib/i18n";
import PhoneInput, { phoneError } from "../../components/PhoneInput";
import { validatePhone, type CountryCode } from "../../lib/phone";
import RateCardSheet, { UPCHARGES, upchargeLabel, upchargeOf } from "./RateCardSheet";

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

function reqSummary(r: TeamRequest) {
  if (r.kind === "time_off") return r.payload.from && r.payload.to ? `${shortDate(r.payload.from)} – ${shortDate(r.payload.to)}` : t("Time off");
  const ds = r.payload.daySchedule;
  const on = ds ? DAYS.filter((d) => (ds[d] ?? []).length > 0).map((d) => t(d)) : [];
  return on.length ? on.join(" · ") : t("No hours set");
}

function RequestRow({ r, who, onDone }: { r: TeamRequest; who: TeamStaff | undefined; onDone: (msg: string) => void }) {
  const { isDemo } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState<"ok" | "no" | null>(null);
  const decide = async (approve: boolean) => {
    setBusy(true); setErr("");
    try {
      await decideRequest(isDemo, r.id, approve);
      setLeaving(approve ? "ok" : "no");
      setTimeout(() => { onDone(approve ? t("Approved") : t("Declined")); teamChanged(); }, 380);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const name = who?.name ?? t("Someone");
  const off = r.kind === "time_off";
  const more = off ? !!r.payload.note : !!r.payload.daySchedule;
  return (
    <div className={"reqrow" + (leaving ? " reqrow--" + leaving : "")}>
      <div className="reqrow__top">
        <button type="button" className="reqrow__main" onClick={() => more && setOpen((o) => !o)} aria-expanded={more ? open : undefined}>
          <Avatar name={name} photo={who?.photoUrl} />
          <span className="reqrow__txt">
            <b>{name.split(" ")[0]} <span className={"reqrow__kind " + (off ? "amber" : "indigo")}>{off ? t("Time off") : t("New hours")}</span></b>
            <span className="reqrow__sum">{off ? <CalendarOff size={12} /> : <CalendarClock size={12} />} {reqSummary(r)}</span>
          </span>
          {more && <ChevronDown size={15} className={"reqrow__chev" + (open ? " on" : "")} />}
        </button>
        <button type="button" className="reqbtn reqbtn--no" aria-label={t("Decline")} disabled={busy} onClick={() => decide(false)}><X size={17} /></button>
        <button type="button" className="reqbtn reqbtn--ok" aria-label={t("Approve")} disabled={busy} onClick={() => decide(true)}><Check size={17} /></button>
      </div>
      {open && (
        <div className="reqrow__more">
          {off ? <div className="tiny muted">“{r.payload.note}”</div> : r.payload.daySchedule && <WeekGrid ds={r.payload.daySchedule} />}
        </div>
      )}
      {err && <div className="loginerr" style={{ marginTop: 6 }}>{err}</div>}
    </div>
  );
}

function AddStaffSheet({ isOwner, onClose, onSent }: { isOwner: boolean; onClose: () => void; onSent: (email: string) => void }) {
  const { isDemo } = useStore();
  const [role, setRole] = useState<TeamRole>("cleaner");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async () => {
    const pv = validatePhone(phone, phoneCc);
    if (!pv.ok) { setErr(phoneError(phone, phoneCc)); return; }
    setBusy(true); setErr("");
    try {
      const r = await inviteStaff(isDemo, { firstName: first, lastName: last, email, phone: pv.e164, role });
      teamChanged(); onSent(r.invite.email);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Sheet title={isOwner ? t("Add to team") : t("Add staff")} onClose={onClose} tall>
      {isOwner && (
        <div className="rolepick" role="radiogroup" aria-label={t("Role")}>
          <button type="button" role="radio" aria-checked={role === "cleaner"} data-testid="role-cleaner" className={role === "cleaner" ? "on" : ""} onClick={() => setRole("cleaner")}>
            <span className="rolepick__ic"><Sparkles size={17} /></span>
            <b>{t("Cleaner")}</b>
            <span>{t("Takes jobs in the work app")}</span>
          </button>
          <button type="button" role="radio" aria-checked={role === "admin"} data-testid="role-admin" className={role === "admin" ? "on" : ""} onClick={() => setRole("admin")}>
            <span className="rolepick__ic"><ShieldCheck size={17} /></span>
            <b>{t("Admin")}</b>
            <span>{t("Helps you manage the business")}</span>
          </button>
        </div>
      )}
      <p className="sub" style={{ marginTop: 0 }}>{role === "admin"
        ? t("We'll email them a link to set up their account. Admins can manage staff, jobs and the calendar, but don't take jobs. It's valid for 7 days.")
        : t("We'll email them a link to set up their work app. It's valid for 7 days.")}</p>
      <div className="row" style={{ gap: 8 }}>
        <div className="grow"><label className="flabel">{t("First name")}</label><input className="input" value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="off" /></div>
        <div className="grow"><label className="flabel">{t("Last name")}</label><input className="input" value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" /></div>
      </div>
      <label className="flabel" style={{ marginTop: 10 }}>{t("Email")}</label>
      <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      <label className="flabel" style={{ marginTop: 10 }}>{t("Phone")}</label>
      <PhoneInput value={phone} onChange={(v) => { setPhone(v); setErr(""); }} country={phoneCc} onCountry={(c) => { setPhoneCc(c); setErr(""); }} />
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
  const coCities = company?.cities ?? [];
  const initCities = s.citiesOverride?.filter((c) => coCities.includes(c)) ?? [];
  const [cities, setCities] = useState<string[]>(initCities.length ? initCities : coCities);
  const citiesDirty = [...cities].sort().join() !== [...(initCities.length ? initCities : coCities)].sort().join();
  const toggleCity = (c: string) => setCities((p) => p.includes(c) ? p.filter((x) => x !== c) : [...p, c]);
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
  const saveRate = () => run(() => setStaffRate(isDemo, s.userId, custom ? { weekday: Number(wd), weekend: Number(we) } : null), t("Pay rate saved"));
  const saveCities = () => run(() => setStaffCities(isDemo, s.userId, cities.length === coCities.length ? null : cities), t("Cities saved"));
  const doRemove = async () => { if (await run(() => removeStaff(isDemo, s.userId), t("Removed"))) onClose(); };

  const showJobs = () => {
    onClose();
    nav("/business/jobs");
    setTimeout(() => window.dispatchEvent(new CustomEvent("biz-filter-staff", { detail: s.userId })), 60);
  };

  return (
    <Sheet title="" onClose={onClose} tall>
      <div className="staffhero">
        <span className={"teamface teamface--lg teamface--" + s.state}><Avatar name={s.name} photo={s.photoUrl} lg /></span>
        <div className="staffhero__name">{s.name}</div>
        <div className="staffhero__meta">
          <StateBadge s={s} />
          {s.joinedAt && <span className="tiny muted">{t("Joined {d}", { d: shortDate(s.joinedAt) })}</span>}
        </div>
        {!removed && (
          <div className="qacts">
            {s.phone && <a className="qact" href={"tel:" + s.phone.replace(/\s+/g, "")}><span className="qact__ic"><Phone size={18} /></span>{t("Call")}</a>}
            <a className="qact" href={"mailto:" + s.email}><span className="qact__ic"><Mail size={18} /></span>{t("Email")}</a>
            <button type="button" className="qact" onClick={showJobs}>
              <span className="qact__ic"><Briefcase size={18} />{s.upcoming > 0 && <i>{s.upcoming}</i>}</span>{t("Jobs")}
            </button>
          </div>
        )}
      </div>
      {s.state === "paused" && <div className="note amber" style={{ marginBottom: 10 }}>{t("{name}'s phone has notifications off, so they can't get new jobs. Their app stays locked until they turn them back on. Current jobs stay with them.", { name: s.name.split(" ")[0] })}</div>}
      {s.state === "setting_up" && <div className="note" style={{ marginBottom: 10 }}>{t("{name} accepted your invite but hasn't finished setting up their app yet.", { name: s.name.split(" ")[0] })}</div>}
      {flash && <div className="note" style={{ marginBottom: 10 }}><Check size={14} /> {flash}</div>}
      {err && <div className="loginerr" style={{ marginBottom: 10 }}>{err}</div>}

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

        {coCities.length > 1 && <>
          <div className="teamsec">{t("Cities")}</div>
          <div className="card" style={{ padding: 12 }}>
            <div className="tiny muted" style={{ marginBottom: 8 }}>{t("Where {name} takes jobs", { name: s.name.split(" ")[0] })}</div>
            <div className="chips">
              {coCities.map((c) => <button key={c} type="button" className={"citychip" + (cities.includes(c) ? " active" : "")} onClick={() => toggleCity(c)}>{t(c)}</button>)}
            </div>
            {citiesDirty && <button className="btn" style={{ width: "100%", marginTop: 10 }} disabled={busy || !cities.length} onClick={saveCities}>{t("Save cities")}</button>}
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

function AdminRow({ a, canRemove, onDone }: { a: TeamAdmin; canRemove: boolean; onDone: (msg: string) => void }) {
  const { isDemo } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const doRemove = async () => {
    setBusy(true); setErr("");
    try { await removeAdmin(isDemo, a.userId); onDone(t("{name} is no longer an admin", { name: a.name.split(" ")[0] })); teamChanged(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="teamrow" style={{ cursor: "default", flexWrap: "wrap" }}>
      <Avatar name={a.name} />
      <div className="teamrow__main">
        <div className="teamrow__name">{a.name}{a.isMe && <span className="tiny muted"> · {t("you")}</span>}</div>
        <div className="tiny muted">{a.email}</div>
      </div>
      <span className={"badge " + (a.role === "owner" ? "indigo" : "")}><ShieldCheck size={11} /> {a.role === "owner" ? t("Owner") : t("Admin")}</span>
      {canRemove && a.role === "admin" && !confirm &&
        <button className="iconbtn" aria-label={t("Remove admin")} onClick={() => setConfirm(true)}><X size={15} /></button>}
      {confirm && (
        <div className="adminconfirm">
          <span className="grow tiny">{t("Remove {name} as admin? They lose access straight away.", { name: a.name.split(" ")[0] })}</span>
          <button className="btn secondary sm" onClick={() => setConfirm(false)}>{t("Keep")}</button>
          <button className="btn sm" style={{ background: "var(--red)" }} disabled={busy} onClick={doRemove}>{t("Remove")}</button>
        </div>
      )}
      {err && <div className="loginerr" style={{ width: "100%", marginTop: 6 }}>{err}</div>}
    </div>
  );
}

export default function BusinessTeam() {
  const { isDemo } = useStore();
  const [rates, setRates] = useState(false);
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
      <button className="btn" style={{ width: "100%", marginBottom: 12 }} onClick={() => setAdding(true)}><UserPlus size={16} style={{ verticalAlign: -3 }} /> {data?.isOwner ? t("Add staff or admin") : t("Add staff")}</button>
      {flash && <div className="note" style={{ marginBottom: 10 }}><Check size={14} /> {flash}</div>}
      {err && <div className="loginerr">{err}</div>}
      {!data && !err && <div className="tiny muted" style={{ textAlign: "center", padding: 24 }}>{t("Loading…")}</div>}

      {data && data.requests.length > 0 && <>
        <div className="teamsec">{t("Needs your OK")} <span className="teamsec__n">{data.requests.length}</span></div>
        <div className="card reqlist">
          {data.requests.map((r) => <RequestRow key={r.id} r={r} who={staff.find((s) => s.userId === r.user_id)} onDone={say} />)}
        </div>
      </>}

      {data && current.length === 0 && data.invites.length === 0 && (
        <div className="emptyjobs">
          <Mascot mood="letsgo" size={96} style={{ marginBottom: 14 }} />
          <b style={{ fontSize: 16 }}>{t("Add your first cleaner")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Invite them by email. They get a work-only app and their jobs show up here.")}</p>
        </div>
      )}

      {current.length > 0 && <>
        <div className="between">
          <div className="teamsec">{t("Staff")} · {current.length}</div>
          <button className="linklike tiny" onClick={() => setRates(true)}><Euro size={12} style={{ verticalAlign: -1 }} /> {t("Rates")}</button>
        </div>
        <div className="card teamlist">
          {current.map((s, i) => (
            <button key={s.userId} className="teamline" style={{ animationDelay: `${i * 40}ms` }} onClick={() => setOpen(s.userId)}>
              <span className={"teamface teamface--" + s.state}><Avatar name={s.name} photo={s.photoUrl} /></span>
              <span className="teamline__name">{s.name}</span>
              {s.state !== "live" && <StateBadge s={s} />}
              <ChevronRight size={16} className="teamline__chev" />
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
                <div className="teamrow__name">{i.first_name} {i.last_name}{i.role === "admin" && <span className="badge" style={{ marginLeft: 6 }}><ShieldCheck size={11} /> {t("Admin")}</span>}</div>
                <div className="tiny muted">{i.email}</div>
                <div className="tiny muted">{t("Link valid until {d}", { d: shortDate(i.expires_at) })}</div>
              </div>
              {(i.role !== "admin" || data.isOwner) && <>
                <button className="iconbtn" aria-label={t("Send again")} disabled={busyInv === i.id} onClick={() => invAct(i.id, "resend")}><RotateCw size={15} /></button>
                <button className="iconbtn" aria-label={t("Cancel invite")} disabled={busyInv === i.id} onClick={() => invAct(i.id, "revoke")}><X size={15} /></button>
              </>}
            </div>
          ))}
        </div>
      </>}

      {data?.admins && data.admins.length > 0 && <>
        <div className="teamsec">{t("Admins")} · {data.admins.length}</div>
        <div className="card setgroup" style={{ marginTop: 0 }}>
          {data.admins.map((a) => <AdminRow key={a.userId} a={a} canRemove={!!data.isOwner} onDone={say} />)}
        </div>
        {data.isOwner && data.admins.length === 1 &&
          <p className="tiny muted" style={{ margin: "6px 4px 0" }}>{t("Add an admin so someone else can help run the team.")}</p>}
      </>}

      {adding && <AddStaffSheet isOwner={!!data?.isOwner} onClose={() => setAdding(false)} onSent={(email) => { setAdding(false); say(t("Invite sent to {email}", { email })); }} />}
      {openStaff && <StaffSheet key={openStaff.userId} s={openStaff} onClose={() => setOpen(null)} />}
      {rates && <RateCardSheet onClose={() => setRates(false)} />}
    </div>
  );
}
