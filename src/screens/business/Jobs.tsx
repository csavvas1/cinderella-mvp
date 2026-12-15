import { useEffect, useState } from "react";
import { Check, User, ChevronDown, Search, Users } from "lucide-react";
import Mascot, { PageHeader } from "../../components/Mascot";
import { PushSoftPrompt } from "../../components/PushGate";
import { usePushHealth } from "../../lib/usePushHealth";
import { useStore } from "../../context/AppStore";
import type { Job } from "../../types";
import { addHours, dayLabel, isoDay, useTeam, JobSheet, Sheet, Avatar } from "./shared";
import { t, tn } from "../../lib/i18n";

const rank = (s: Job["status"]) => (s === "pending" ? 0 : s === "modified" ? 1 : s === "cancelled" ? 3 : 2);

export default function BusinessJobs() {
  const { jobs, company } = useStore();
  const { data } = useTeam();
  const pushHealth = usePushHealth();
  const [promptOff, setPromptOff] = useState(() => sessionStorage.getItem("push-prompt-business") === "later");
  const showPrompt = !promptOff && (pushHealth === "off" || pushHealth === "denied" || pushHealth === "needs_install");
  const [who, setWho] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    const on = (e: Event) => setWho((e as CustomEvent<string>).detail ?? null);
    window.addEventListener("biz-filter-staff", on);
    return () => window.removeEventListener("biz-filter-staff", on);
  }, []);

  const staff = data?.staff ?? [];
  const today = isoDay(new Date());
  const mine = jobs.filter((j) => !!company && j.companyId === company.id);
  const relevant = mine.filter((j) =>
    j.status !== "completed" && j.status !== "declined" &&
    (j.date >= today || j.status === "pending" || j.status === "modified") &&
    !(j.status === "cancelled" && j.dismissedByAgent));
  const shown = who ? relevant.filter((j) => j.cleanerUid === who) : relevant;
  const count = (s: Job["status"]) => shown.filter((j) => j.status === s).length;
  const pickStaff = staff.filter((s) => s.state !== "removed");
  const jobsOf = (uid: string) => relevant.filter((j) => j.cleanerUid === uid && j.status !== "cancelled").length;
  const whoName = staff.find((s) => s.userId === who)?.name;
  const found = pickStaff.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));
  const choose = (uid: string | null) => { setWho(uid); setPicking(false); setQ(""); };

  const map: Record<string, Job[]> = {};
  shown.forEach((j) => { (map[j.date] ??= []).push(j); });
  const days = Object.keys(map).sort().map((date) => ({
    date, jobs: map[date].sort((a, b) => rank(a.status) - rank(b.status) || a.time.localeCompare(b.time)),
  }));
  const openJob = mine.find((j) => j.id === openId);

  return (
    <div className="pad">
      <PageHeader title={t("Team jobs")} scene="jobs" />
      {showPrompt && (
        <PushSoftPrompt
          health={pushHealth}
          text="Turn on notifications so you don't miss staff and job updates"
          dismissLabel="Not now"
          onDismiss={() => { sessionStorage.setItem("push-prompt-business", "later"); setPromptOff(true); }}
        />
      )}

      <div className="jobs__summary">
        <span><b style={{ color: "var(--amber)" }}>{count("pending")}</b> {t("waiting")}</span>
        <span className="dot-sep">·</span>
        <span><b style={{ color: "var(--green)" }}>{count("approved")}</b> {t("accepted")}</span>
        {count("modified") > 0 && <><span className="dot-sep">·</span><span><b style={{ color: "var(--indigo)" }}>{count("modified")}</b> {t("changed")}</span></>}
        {count("cancelled") > 0 && <><span className="dot-sep">·</span><span><b style={{ color: "var(--red)" }}>{count("cancelled")}</b> {t("cancelled")}</span></>}
      </div>

      {pickStaff.length > 1 && (
        <button className="whopick" onClick={() => setPicking(true)}>
          {who ? <Avatar name={whoName ?? "?"} photo={staff.find((s) => s.userId === who)?.photoUrl} /> : <span className="teamav whopick__all"><Users size={16} /></span>}
          <span className="whopick__lbl">
            <span className="tiny muted">{t("Showing jobs for")}</span>
            <b>{who ? whoName : t("Everyone")}</b>
          </span>
          <ChevronDown size={18} />
        </button>
      )}

      {days.length === 0 && (
        <div className="emptyjobs">
          <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
          <b style={{ fontSize: 16 }}>{who ? t("No upcoming jobs for them") : t("No team jobs yet")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{who ? t("Pick someone else or see everyone.") : t("Once your staff join, every booking for your team shows up here.")}</p>
        </div>
      )}

      {days.map(({ date, jobs: list }) => {
        const dayPending = list.filter((j) => j.status === "pending").length;
        return (
          <div key={date} style={{ marginBottom: 6 }}>
            <div className="jobs__day">
              <span>{dayLabel(date)}</span>
              <span className="jobs__count">
                {tn(list.length, "{n} job", "{n} jobs")}
                {dayPending > 0 && <span className="jobs__pendtag"> · {t("{n} waiting", { n: dayPending })}</span>}
              </span>
            </div>
            {list.map((j) => {
              const pending = j.status === "pending", modified = j.status === "modified", cancelled = j.status === "cancelled";
              return (
                <div key={j.id}
                  className={"jobrow" + (pending ? " jobrow--pending" : "") + (modified ? " jobrow--modified" : "") + (cancelled ? " jobrow--cancelled" : "")}
                  onClick={() => setOpenId(j.id)}>
                  <div className="jobrow__time"><b>{j.time}</b><span className="tiny muted">{addHours(j.time, j.durationHours)}</span></div>
                  <div className="jobrow__main">
                    <div className="jobrow__name">{j.customerName}</div>
                    <div className="tiny muted">{t(j.type)} · {t("{n}h", { n: j.durationHours })} · {j.address.split(",")[0]}</div>
                    <div className="jobrow__staff"><User size={11} /> {j.cleanerName || t("Unassigned")}</div>
                  </div>
                  {cancelled ? <span className="badge red">{t("Cancelled")}</span>
                    : modified ? <span className="badge indigo">{t("Modified")}</span>
                    : pending ? <span className="badge amber">{t("Waiting")}</span>
                    : <span className="badge green"><Check size={16} /></span>}
                </div>
              );
            })}
          </div>
        );
      })}

      {picking && (
        <Sheet title={t("Whose jobs?")} onClose={() => { setPicking(false); setQ(""); }}>
          {pickStaff.length > 6 && (
            <label className="whopick__search">
              <Search size={15} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search your team")} autoFocus />
            </label>
          )}
          <div className="whopick__list">
            {!q && (
              <button className={"whopick__row" + (!who ? " on" : "")} onClick={() => choose(null)} style={{ animationDelay: "0ms" }}>
                <span className="teamav whopick__all"><Users size={16} /></span>
                <span className="whopick__lbl"><b>{t("Everyone")}</b><span className="tiny muted">{tn(relevant.filter((j) => j.status !== "cancelled").length, "{n} upcoming job", "{n} upcoming jobs")}</span></span>
                {!who && <Check size={18} color="var(--indigo)" />}
              </button>
            )}
            {found.map((s, i) => (
              <button key={s.userId} className={"whopick__row" + (who === s.userId ? " on" : "")} onClick={() => choose(s.userId)} style={{ animationDelay: `${Math.min(i + 1, 12) * 30}ms` }}>
                <Avatar name={s.name} photo={s.photoUrl} />
                <span className="whopick__lbl"><b>{s.name}</b><span className="tiny muted">{tn(jobsOf(s.userId), "{n} upcoming job", "{n} upcoming jobs")}</span></span>
                {who === s.userId && <Check size={18} color="var(--indigo)" />}
              </button>
            ))}
            {found.length === 0 && <p className="sub" style={{ textAlign: "center", padding: 16 }}>{t("No one matches that name")}</p>}
          </div>
        </Sheet>
      )}

      {openJob && <JobSheet job={openJob} staff={staff} onClose={() => setOpenId(null)} />}
    </div>
  );
}
