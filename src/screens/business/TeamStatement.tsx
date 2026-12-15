import { useState } from "react";
import { ChevronDown, Download, Users } from "lucide-react";
import Mascot from "../../components/Mascot";
import { useStore } from "../../context/AppStore";
import type { Job } from "../../types";
import { Avatar, PeoplePicker, Sheet, addHours, dayLabel, isoDay, useTeam } from "./shared";
import { t, tn, LOCALE } from "../../lib/i18n";

type Period = "month" | "last" | "year" | "all";
const PERIODS: [Period, string][] = [["month", "This month"], ["last", "Last month"], ["year", "This year"], ["all", "All time"]];

const earned = (j: Job) => j.cleanerPay ?? j.ratePerHour * j.durationHours;
const eur = (n: number) => "€" + n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function range(p: Period): [string, string] {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "month") return [isoDay(new Date(y, m, 1)), isoDay(now)];
  if (p === "last") return [isoDay(new Date(y, m - 1, 1)), isoDay(new Date(y, m, 0))];
  if (p === "year") return [isoDay(new Date(y, 0, 1)), isoDay(now)];
  return ["0000-00-00", isoDay(now)];
}

function periodName(p: Period) {
  const now = new Date();
  if (p === "month") return now.toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
  if (p === "last") return new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
  if (p === "year") return String(now.getFullYear());
  return t("All time");
}

function downloadCsv(rows: Job[], name: string) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [[t("Date"), t("Time"), t("Customer"), t("Cleaner"), t("Hours"), t("Earned")].map(esc).join(",")]
    .concat(rows.map((j) => [j.date, j.time, j.customerName, j.cleanerName || "", j.durationHours, earned(j).toFixed(2)].map(esc).join(",")));
  const url = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `team-statement-${name}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function TeamStatement({ onClose }: { onClose: () => void }) {
  const { jobs, company } = useStore();
  const { data } = useTeam();
  const [period, setPeriod] = useState<Period>("month");
  const [who, setWho] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const staff = data?.staff ?? [];
  const [from, to] = range(period);
  const done = jobs.filter((j) => !!company && j.companyId === company.id && j.status === "completed" && j.date >= from && j.date <= to);
  const rows = (who ? done.filter((j) => j.cleanerUid === who) : done).sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
  const total = rows.reduce((s, j) => s + earned(j), 0);
  const hours = rows.reduce((s, j) => s + j.durationHours, 0);

  const per = new Map<string, { name: string; jobs: number; hours: number; sum: number }>();
  done.forEach((j) => {
    const k = j.cleanerUid ?? "_";
    const r = per.get(k) ?? { name: j.cleanerName || t("Unassigned"), jobs: 0, hours: 0, sum: 0 };
    r.jobs++; r.hours += j.durationHours; r.sum += earned(j);
    per.set(k, r);
  });
  const people = [...per.entries()].sort((a, b) => b[1].sum - a[1].sum);
  const top = people[0]?.[1].sum || 1;
  const whoName = staff.find((s) => s.userId === who)?.name ?? per.get(who ?? "")?.name;
  const photoOf = (uid: string) => staff.find((s) => s.userId === uid)?.photoUrl;

  return (
    <Sheet title={t("Team statement")} onClose={onClose} tall>
      <div className="bhfilters" style={{ marginBottom: 12 }}>
        {PERIODS.map(([k, label]) => (
          <button key={k} className={`chip${period === k ? " active" : ""}`} onClick={() => setPeriod(k)}>{t(label)}</button>
        ))}
      </div>

      <div className="tst__hero" key={period + (who ?? "")}>
        <span className="tst__lbl">{who ? t("{name} earned", { name: (whoName || "").split(" ")[0] }) : t("Your team earned")} · {periodName(period)}</span>
        <b className="tst__sum">{eur(total)}</b>
        <div className="tst__meta">
          <span><b>{rows.length}</b> {tn(rows.length, "job done", "jobs done")}</span>
          <span><b>{hours % 1 ? hours.toFixed(1) : hours}</b> {t("hours")}</span>
          {rows.length > 0 && <span><b>{eur(total / rows.length)}</b> {t("per job")}</span>}
        </div>
      </div>

      {done.length === 0 ? (
        <div className="emptyjobs" style={{ paddingTop: 18 }}>
          <Mascot mood="wave" size={72} style={{ marginBottom: 10 }} />
          <b style={{ fontSize: 15 }}>{t("No finished jobs in this period")}</b>
          <p className="sub" style={{ marginTop: 4 }}>{t("Jobs your team completes show up here with what they earned.")}</p>
        </div>
      ) : <>
        {!who && people.length > 1 && <>
          <div className="tst__h">{t("By cleaner")}</div>
          <div className="card setgroup tst__people">
            {people.map(([uid, r], i) => (
              <button key={uid} type="button" className="tst__person" style={{ animationDelay: `${i * 45}ms` }} onClick={() => uid !== "_" && setWho(uid)}>
                <Avatar name={r.name} photo={photoOf(uid)} />
                <span className="tst__pmain">
                  <span className="tst__prow"><b>{r.name}</b><b>{eur(r.sum)}</b></span>
                  <span className="tst__bar"><i style={{ width: `${Math.max(6, (r.sum / top) * 100)}%` }} /></span>
                  <span className="tst__psub">{tn(r.jobs, "{n} job", "{n} jobs")} · {t("{n}h", { n: r.hours % 1 ? r.hours.toFixed(1) : r.hours })}</span>
                </span>
              </button>
            ))}
          </div>
        </>}

        <div className="tst__h tst__h--row">
          <span>{t("Completed jobs")}</span>
          <button type="button" className="tst__who" onClick={() => setPicking(true)}>
            {who ? <Avatar name={whoName || "?"} photo={photoOf(who)} /> : <span className="teamav pptile__all"><Users size={12} /></span>}
            <span>{who ? (whoName || "").split(" ")[0] : t("Everyone")}</span>
            <ChevronDown size={14} />
          </button>
        </div>
        {rows.map((j) => (
          <div key={j.id} className="bhrow tst__job">
            <div className="bhrow__main">
              <b>{j.customerName}</b>
              <span className="tiny muted">{dayLabel(j.date)} · {j.time}–{addHours(j.time, j.durationHours)}{!who && j.cleanerName ? ` · ${j.cleanerName.split(" ")[0]}` : ""}</span>
            </div>
            <span className="bhrow__amt tst__amt">+{eur(earned(j))}</span>
          </div>
        ))}
        {rows.length === 0 && <p className="sub" style={{ textAlign: "center", padding: "14px 0" }}>{t("No finished jobs in this period")}</p>}

        <div className="tst__foot">
          <span className="tiny muted">{t("Amounts are what your company earns after the Cinderella fee.")}</span>
          {rows.length > 0 && (
            <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => downloadCsv(rows, period === "all" ? "all" : from.slice(0, 7))}>
              <Download size={16} style={{ verticalAlign: -3 }} /> {t("Download statement (CSV)")}
            </button>
          )}
        </div>
      </>}

      {picking && (
        <PeoplePicker title={t("Whose jobs?")} value={who} allLabel={t("Everyone")} onClose={() => setPicking(false)} onPick={setWho}
          people={people.filter(([uid]) => uid !== "_").map(([uid, r]) => ({ id: uid, name: r.name, photo: photoOf(uid), sub: eur(r.sum) }))} />
      )}
    </Sheet>
  );
}
