import { useEffect, useState } from "react";
import { Check, User, ChevronDown } from "lucide-react";
import Mascot, { PageHeader } from "../../components/Mascot";
import RiveMascot from "../../components/RiveMascot";
import { PushSoftPrompt } from "../../components/PushGate";
import { usePushHealth } from "../../lib/usePushHealth";
import { useStore } from "../../context/AppStore";
import type { Job } from "../../types";
import { addHours, dayLabel, isoDay, useTeam, JobSheet, Avatar, PeoplePicker } from "./shared";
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
  const [st, setSt] = useState<Job["status"] | null>(null);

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
  const forWho = who ? relevant.filter((j) => j.cleanerUid === who) : relevant;
  const count = (s: Job["status"]) => forWho.filter((j) => j.status === s).length;
  const stats = ([
    { s: "pending", label: t("Waiting"), tone: "amber" },
    { s: "approved", label: t("Accepted"), tone: "green" },
    { s: "modified", label: t("Changed"), tone: "indigo" },
    { s: "cancelled", label: t("Cancelled"), tone: "red" },
  ] as const).filter((x) => x.s === "pending" || x.s === "approved" || count(x.s) > 0);
  const stOn = st && count(st) > 0 ? st : null;
  const shown = stOn ? forWho.filter((j) => j.status === stOn) : forWho;
  const pickStaff = staff.filter((s) => s.state !== "removed");
  const jobsOf = (uid: string) => relevant.filter((j) => j.cleanerUid === uid && j.status !== "cancelled").length;
  const whoName = staff.find((s) => s.userId === who)?.name;
  const upcoming = relevant.filter((j) => j.status !== "cancelled").length;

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

      {pickStaff.length > 1 && (
        <button className={"whopick" + (who ? " whopick--one" : "")} onClick={() => setPicking(true)}>
          {who ? <Avatar name={whoName ?? "?"} photo={staff.find((s) => s.userId === who)?.photoUrl} />
            : (
              <span className="whopick__stack">
                {pickStaff.slice(0, 3).map((s) => <Avatar key={s.userId} name={s.name} photo={s.photoUrl} />)}
              </span>
            )}
          <span className="whopick__lbl">
            <span className="tiny muted">{t("Showing jobs for")}</span>
            <b key={who ?? "_all"} className="whopick__name">{who ? whoName : t("Everyone")}</b>
          </span>
          <span className="whopick__chev"><ChevronDown size={16} /></span>
        </button>
      )}

      <div className="jstats" style={{ gridTemplateColumns: `repeat(${stats.length}, 1fr)` }}>
        {stats.map((x) => (
          <button key={x.s} type="button" className={`jstat jstat--${x.tone}` + (stOn === x.s ? " on" : "") + (stOn && stOn !== x.s ? " dim" : "")}
            onClick={() => setSt(stOn === x.s ? null : x.s)} aria-pressed={stOn === x.s}>
            <b key={(who ?? "_") + count(x.s)} className="jstat__n">{count(x.s)}</b>
            <span className="jstat__l">{x.label}</span>
          </button>
        ))}
      </div>
      {stOn && (
        <button type="button" className="jstats__clear" onClick={() => setSt(null)}>
          {t("Showing {what} only", { what: stats.find((x) => x.s === stOn)!.label.toLowerCase() })} · <u>{t("Show all")}</u>
        </button>
      )}

      {days.length === 0 && (
        <div className="emptyjobs">
          <RiveMascot mood="Sleepy" size={96} style={{ marginBottom: 14 }} fallback={<Mascot mood="sleepy" size={96} />} />
          <b style={{ fontSize: 16 }}>{stOn ? t("Nothing here right now") : who ? t("No upcoming jobs for them") : t("No team jobs yet")}</b>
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
        <PeoplePicker
          title={t("Whose jobs?")}
          value={who}
          allLabel={t("Everyone")}
          allSub={tn(upcoming, "{n} job", "{n} jobs")}
          people={pickStaff.map((s) => ({ id: s.userId, name: s.name, photo: s.photoUrl, sub: tn(jobsOf(s.userId), "{n} job", "{n} jobs") }))}
          onPick={setWho}
          onClose={() => setPicking(false)}
        />
      )}

      {openJob && <JobSheet job={openJob} staff={staff} onClose={() => setOpenId(null)} />}
    </div>
  );
}
