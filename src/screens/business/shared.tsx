import { useCallback, useEffect, useState, type ReactNode } from "react";
import { X, MapPin, Clock, Phone, User, Check, ArrowLeftRight, Home } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { useSwipeDownClose } from "../../lib/useSwipeDownClose";
import { teamList, reassignJob, myCompany, type TeamList, type TeamStaff, type MyCompany } from "../../lib/team";
import type { Job } from "../../types";
import { t, LOCALE } from "../../lib/i18n";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type Day = typeof DAYS[number];

export function addHours(time: string, h: number) {
  const [hh, mm] = time.split(":").map(Number);
  const total = hh * 60 + mm + Math.round(h * 60);
  return `${String(Math.floor((total / 60) % 24)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function isoDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function dayLabel(dateISO: string) {
  const d = new Date(dateISO + "T00:00:00");
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  const rel = diff === 0 ? t("Today") : diff === 1 ? t("Tomorrow") : diff === -1 ? t("Yesterday") : null;
  const nice = d.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" });
  return rel ? `${rel} · ${nice}` : nice;
}

export function shortDate(iso: string) {
  return new Date(iso.length === 10 ? iso + "T00:00:00" : iso).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

export function weekdayOf(dateISO: string): Day {
  return DAYS[(new Date(dateISO + "T00:00:00").getDay() + 6) % 7];
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

export function Avatar({ name, photo, lg }: { name: string; photo?: string | null; lg?: boolean }) {
  return photo
    ? <img className={"teamav" + (lg ? " teamav--lg" : "")} src={photo} alt="" style={{ objectFit: "cover" }} />
    : <span className={"teamav" + (lg ? " teamav--lg" : "")}>{initials(name)}</span>;
}

export function StateBadge({ s }: { s: TeamStaff }) {
  if (s.state === "live") return <span className="badge green">{t("Live")}</span>;
  if (s.state === "paused") return <span className="badge amber">{t("Paused")}</span>;
  if (s.state === "setting_up") return <span className="badge indigo">{t("Setting up")}</span>;
  return <span className="badge red">{t("Removed")}</span>;
}

export function stateLine(s: TeamStaff) {
  if (s.state === "paused") return s.pausedAt ? t("Notifications off since {d}", { d: shortDate(s.pausedAt) }) : t("Notifications off");
  if (s.state === "setting_up") return t("Setting up their app");
  if (s.state === "removed") return s.removedAt ? t("Removed {d}", { d: shortDate(s.removedAt) }) : t("Removed");
  return s.upcoming === 1 ? t("1 upcoming job") : t("{n} upcoming jobs", { n: s.upcoming });
}

// Team data is read by three tab pages at once; any change re-fetches all of them.
export function teamChanged() { window.dispatchEvent(new Event("team-changed")); }

export function useTeam() {
  const { isDemo } = useStore();
  const [data, setData] = useState<TeamList | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    teamList(isDemo).then((d) => { setData(d); setErr(""); }).catch((e: Error) => setErr(e.message));
  }, [isDemo]);
  useEffect(() => {
    load();
    window.addEventListener("team-changed", load);
    return () => window.removeEventListener("team-changed", load);
  }, [load]);
  return { data, err, reload: load };
}

// Staff side: the company they work for plus their own change requests.
export function useMyCompany(enabled = true) {
  const { isDemo } = useStore();
  const [data, setData] = useState<MyCompany | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    if (!enabled) return;
    myCompany(isDemo).then((d) => { setData(d); setErr(""); }).catch((e: Error) => setErr(e.message));
  }, [isDemo, enabled]);
  useEffect(() => {
    load();
    window.addEventListener("team-changed", load);
    return () => window.removeEventListener("team-changed", load);
  }, [load]);
  return { data, err, reload: load };
}

export function Sheet({ title, onClose, tall, children }: { title: ReactNode; onClose: () => void; tall?: boolean; children: ReactNode }) {
  const sw = useSwipeDownClose(onClose);
  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className={"modal" + (tall ? " tall" : "")} onClick={(e) => e.stopPropagation()} ref={sw.ref}
        onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function statusBadge(j: Job) {
  if (j.status === "pending") return <span className="badge amber">{t("Waiting")}</span>;
  if (j.status === "approved") return <span className="badge green">{t("Accepted")}</span>;
  if (j.status === "modified") return <span className="badge indigo">{t("Modified")}</span>;
  if (j.status === "cancelled") return <span className="badge red">{t("Cancelled")}</span>;
  if (j.status === "completed") return <span className="badge green">{t("Completed")}</span>;
  return <span className="badge red">{t("Declined")}</span>;
}

export function JobSheet({ job, staff, onClose }: { job: Job; staff: TeamStaff[]; onClose: () => void }) {
  const { isDemo, setJobStatus, acknowledgeJob, dismissJob, patchJobLocal } = useStore();
  const [mode, setMode] = useState<"view" | "reassign" | "cancel">("view");
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  const doReassign = async () => {
    if (!pick) return;
    setBusy(true); setErr("");
    try {
      const r = await reassignJob(isDemo, job.id, pick);
      patchJobLocal(job.id, { cleanerUid: pick, cleanerName: r.cleanerName });
      setDone(t("Moved to {name}", { name: r.cleanerName }));
      setMode("view"); setPick(null); teamChanged();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const pay = (job.cleanerPay ?? job.ratePerHour * job.durationHours).toFixed(2);
  const rooms = [
    job.bedrooms ? t("{n} bed", { n: job.bedrooms }) : null,
    job.bathrooms ? t("{n} bath", { n: job.bathrooms }) : null,
    job.kitchens ? t("{n} kitchen", { n: job.kitchens }) : null,
  ].filter(Boolean).join(" · ");

  return (
    <Sheet title={mode === "reassign" ? t("Move to someone else") : mode === "cancel" ? t("Cancel this job?") : job.customerName} onClose={onClose} tall={mode === "reassign"}>
      {mode === "view" && <>
        <div className="row" style={{ gap: 8, marginBottom: 12 }}>{statusBadge(job)}<span className="tiny muted">{t(job.type)}</span></div>
        {done && <div className="note" style={{ marginBottom: 10 }}><Check size={14} /> {done}</div>}
        <div className="card setgroup" style={{ marginTop: 0 }}>
          <div className="setrow"><div className="setrow__main"><span className="setrow__ic"><Clock size={16} /></span><div><div className="setrow__label">{dayLabel(job.date)}</div><div className="setrow__sub">{job.time} – {addHours(job.time, job.durationHours)} · {t("{n}h", { n: job.durationHours })}</div></div></div></div>
          <div className="setrow"><div className="setrow__main"><span className="setrow__ic"><MapPin size={16} /></span><div><div className="setrow__label">{job.address}</div>{rooms && <div className="setrow__sub">{rooms}</div>}</div></div></div>
          <div className="setrow"><div className="setrow__main"><span className="setrow__ic"><User size={16} /></span><div><div className="setrow__label">{job.cleanerName || t("Unassigned")}</div><div className="setrow__sub">{t("Cleaner pay €{p}", { p: pay })}</div></div></div></div>
          {job.modifiedNote && <div className="setrow"><div className="setrow__main"><span className="setrow__ic"><Home size={16} /></span><div><div className="setrow__label">{t("Change from customer")}</div><div className="setrow__sub">{job.modifiedNote}</div></div></div></div>}
        </div>
        {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
          {job.status === "pending" && <>
            <button className="btn" onClick={() => { setJobStatus(job.id, "approved"); onClose(); }}>{t("Accept for {name}", { name: (job.cleanerName || "").split(" ")[0] || t("team") })}</button>
            <button className="btn secondary" onClick={() => setMode("reassign")}><ArrowLeftRight size={15} style={{ verticalAlign: -2 }} /> {t("Give to someone else")}</button>
            <button className="btn secondary" onClick={() => { setJobStatus(job.id, "declined"); onClose(); }}>{t("Decline")}</button>
          </>}
          {job.status === "modified" && <button className="btn" onClick={() => { acknowledgeJob(job.id); onClose(); }}>{t("Got it")}</button>}
          {(job.status === "approved" || job.status === "modified") && <>
            <button className="btn secondary" onClick={() => setMode("reassign")}><ArrowLeftRight size={15} style={{ verticalAlign: -2 }} /> {t("Give to someone else")}</button>
            {job.customerPhone && <a className="btn secondary" style={{ textAlign: "center", textDecoration: "none" }} href={"tel:" + job.customerPhone.replace(/\s+/g, "")}><Phone size={15} style={{ verticalAlign: -2 }} /> {t("Call customer")}</a>}
            <button className="linklike" style={{ color: "var(--red)", marginTop: 4 }} onClick={() => setMode("cancel")}>{t("Cancel job")}</button>
          </>}
          {job.status === "cancelled" && <button className="btn secondary" onClick={() => { dismissJob(job.id); onClose(); }}>{t("Remove from list")}</button>}
        </div>
      </>}

      {mode === "reassign" && <>
        <p className="sub" style={{ marginTop: 0 }}>{t("{customer} · {when}", { customer: job.customerName, when: `${dayLabel(job.date)}, ${job.time}` })}</p>
        {staff.filter((s) => s.state !== "removed").map((s) => {
          const blocked = s.state !== "live";
          const current = s.userId === job.cleanerUid;
          return (
            <button key={s.userId} className={"staffpick" + (pick === s.userId ? " active" : "")} disabled={blocked || current} onClick={() => setPick(s.userId)}>
              <Avatar name={s.name} photo={s.photoUrl} />
              <span className="grow">
                <b style={{ fontSize: 14 }}>{s.name}</b>
                <span className="tiny muted" style={{ display: "block" }}>{current ? t("Has this job now") : blocked ? t("Notifications off, can't take jobs") : stateLine(s)}</span>
              </span>
              {pick === s.userId && <Check size={18} color="var(--indigo)" />}
            </button>
          );
        })}
        {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
        <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
          <button className="btn" disabled={!pick || busy} onClick={doReassign}>{busy ? t("Moving…") : t("Move job")}</button>
          <button className="btn secondary" onClick={() => { setMode("view"); setErr(""); }}>{t("Back")}</button>
        </div>
      </>}

      {mode === "cancel" && <>
        <p className="sub" style={{ marginTop: 0 }}>{t("{customer} will be told the job is cancelled. This can't be undone.", { customer: job.customerName })}</p>
        <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
          <button className="btn" style={{ background: "var(--red)" }} onClick={() => { setJobStatus(job.id, "declined"); onClose(); }}>{t("Yes, cancel job")}</button>
          <button className="btn secondary" onClick={() => setMode("view")}>{t("Keep job")}</button>
        </div>
      </>}
    </Sheet>
  );
}
