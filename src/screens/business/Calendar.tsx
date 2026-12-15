import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarOff, BellOff } from "lucide-react";
import { PageHeader } from "../../components/Mascot";
import { useStore } from "../../context/AppStore";
import { addHours, dayLabel, isoDay, weekdayOf, useTeam, JobSheet, Avatar, statusBadge } from "./shared";
import { t, LOCALE } from "../../lib/i18n";

const SPAN = 28;

export default function BusinessCalendar() {
  const { jobs, company } = useStore();
  const { data } = useTeam();
  const days = useMemo(() => {
    const base = new Date(); base.setHours(0, 0, 0, 0);
    return Array.from({ length: SPAN }, (_, i) => { const d = new Date(base); d.setDate(base.getDate() + i); return isoDay(d); });
  }, []);
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState<"l" | "r" | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const go = (n: number) => {
    const next = Math.max(0, Math.min(SPAN - 1, n));
    if (next === idx) return;
    setDir(next > idx ? "l" : "r");
    setIdx(next);
  };

  useEffect(() => {
    const el = strip.current?.children[idx] as HTMLElement | undefined;
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [idx]);

  const date = days[idx];
  const wd = weekdayOf(date);
  const staff = (data?.staff ?? []).filter((s) => s.state !== "removed");
  const mine = jobs.filter((j) => !!company && j.companyId === company.id && j.status !== "declined" && !(j.status === "cancelled" && j.dismissedByAgent));
  const busyDays = new Set(mine.filter((j) => j.status !== "cancelled").map((j) => j.date));
  const dayJobs = mine.filter((j) => j.date === date).sort((a, b) => a.time.localeCompare(b.time));
  const openJob = mine.find((j) => j.id === openId);

  const onStart = (e: React.TouchEvent) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onEnd = (e: React.TouchEvent) => {
    const s = touch.current; touch.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(idx + (dx < 0 ? 1 : -1));
  };

  return (
    <div className="pad">
      <PageHeader title={t("Team calendar")} scene="calendar" />
      <div className="calstrip" ref={strip} data-noswipe>
        {days.map((d, i) => {
          const dt = new Date(d + "T00:00:00");
          return (
            <button key={d} className={"calday" + (i === idx ? " active" : "") + (i === 0 ? " today" : "")} onClick={() => go(i)}>
              <small>{dt.toLocaleDateString(LOCALE, { weekday: "short" })}</small>
              <b>{dt.getDate()}</b>
              <i className={busyDays.has(d) ? "on" : ""} />
            </button>
          );
        })}
      </div>

      <div className="calswipe">
        <button className="iconbtn" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label={t("Previous day")}><ChevronLeft size={16} /></button>
        <b>{dayLabel(date)}</b>
        <button className="iconbtn" onClick={() => go(idx + 1)} disabled={idx === SPAN - 1} aria-label={t("Next day")}><ChevronRight size={16} /></button>
      </div>

      <div className="calbody" data-noswipe onTouchStart={onStart} onTouchEnd={onEnd}>
        <div key={date} className={dir ? "calbody__in-" + dir : ""}>
          {!data && <div className="tiny muted" style={{ textAlign: "center", padding: 24 }}>{t("Loading…")}</div>}
          {data && staff.length === 0 && <div className="tiny muted" style={{ textAlign: "center", padding: 24 }}>{t("Add staff on the Team tab to see their days here.")}</div>}
          {staff.map((s) => {
            const sj = dayJobs.filter((j) => j.cleanerUid === s.userId);
            const off = s.timeOff.find((r) => r.from <= date && date <= r.to);
            const hours = s.daySchedule[wd]?.[0];
            return (
              <div key={s.userId} className="calstaff">
                <div className="calstaff__h">
                  <Avatar name={s.name} photo={s.photoUrl} />
                  <span className="grow">{s.name}</span>
                  {s.state === "paused" && <span className="badge amber"><BellOff size={11} style={{ verticalAlign: -1 }} /> {t("Paused")}</span>}
                  {s.state === "setting_up" && <span className="badge indigo">{t("Setting up")}</span>}
                  {hours && !off && <span className="tiny muted">{hours.start}–{hours.end}</span>}
                </div>
                {off && <div className="calslot calslot--off"><CalendarOff size={14} /> {t("Time off")}{off.note ? ` · ${off.note}` : ""}</div>}
                {sj.map((j) => (
                  <div key={j.id} className="calslot" onClick={() => setOpenId(j.id)} style={j.status === "cancelled" ? { opacity: .55, textDecoration: "line-through" } : undefined}>
                    <span className="calslot__t">{j.time}–{addHours(j.time, j.durationHours)}</span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <b style={{ fontSize: 14, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{j.customerName}</b>
                      <span className="tiny muted">{j.address.split(",")[0]}</span>
                    </span>
                    {statusBadge(j)}
                  </div>
                ))}
                {!off && sj.length === 0 && (
                  <div className="calslot calslot--free">{hours ? t("Free all day") : t("Not working")}</div>
                )}
              </div>
            );
          })}
          {dayJobs.filter((j) => !staff.some((s) => s.userId === j.cleanerUid)).map((j) => (
            <div key={j.id} className="calslot" onClick={() => setOpenId(j.id)}>
              <span className="calslot__t">{j.time}</span>
              <span className="grow"><b style={{ fontSize: 14 }}>{j.customerName}</b><span className="tiny muted" style={{ display: "block" }}>{j.cleanerName || t("Unassigned")}</span></span>
              {statusBadge(j)}
            </div>
          ))}
        </div>
      </div>

      {openJob && <JobSheet job={openJob} staff={data?.staff ?? []} onClose={() => setOpenId(null)} />}
    </div>
  );
}
