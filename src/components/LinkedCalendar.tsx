import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PlatformIcon from "./PlatformIcon";
import { platformName } from "../data/ical";
import type { ConnectedListing, ExternalBooking, PropertyAddress, Reservation } from "../types";
import { t, LOCALE, localized } from "../lib/i18n";

// header letters, Monday first (2024-01-01 is a Monday)
const DOW_LETTERS = localized(() => Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(LOCALE, { weekday: "narrow" }).format(new Date(2024, 0, 1 + i))));
const STATUS_LABEL: Record<Reservation["status"], string> = localized(() => ({
  booked: t("Booked"), cancelled: t("Cancelled"), completed: t("Completed"),
}));

// shift a base "HH:MM" by a SIGNED hour offset (negative = earlier).
function shiftTime(base: string, offsetHours: number): string {
  const [h, m] = base.split(":").map(Number);
  const t = Math.max(0, Math.min(23 * 60 + 59, h * 60 + m + Math.round(offsetHours * 60)));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function pad(n: number) { return String(n).padStart(2, "0"); }
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function fmtRange(a: string, b: string) {
  const m = (s: string) => new Date(s + "T00:00:00").toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
  return `${m(a)} – ${m(b)}`;
}
function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);
}

// Lane pitch: bars overlap slightly so a busy day doesn't blow up the row height.
const BAR_H = 16;
const LANE_PITCH = 18; // thin bars, tiny gap between lanes (no overlap)
const TOP_OFFSET = 24; // clears the day-number

// Same grid/nav as the Standard (cleaning) calendar, with the Pro booking bars
// overlaid. Tap a bar → detail card renders below the grid.
export default function LinkedCalendar({ extra = [], addresses = [], listings = [], onRemove, onEditDates, onSetLate, onPickCleaner, defaultLateHours = 3 }: {
  extra?: ExternalBooking[];
  addresses?: PropertyAddress[];
  listings?: ConnectedListing[];
  onRemove?: (id: string) => void;
  onEditDates?: (id: string) => void;
  onSetLate?: (bookingId: string, late: boolean, hours?: number) => void;
  onPickCleaner?: (bookingId: string) => void;
  defaultLateHours?: number;
}) {
  const nav = useNavigate();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [sel, setSel] = useState<Reservation | null>(null);
  // scroll the reservation detail into view when a bar is tapped, so it's clear
  // that a card popped below the calendar.
  const rescardRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (sel) requestAnimationFrame(() => rescardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }, [sel]);
  const manualIds = useMemo(() => new Set(extra.map((b) => b.id)), [extra]);

  // resolve a stay's property: direct addressId, else via its listing's address
  // (synced OTA stays often carry only listingId).
  const propForBooking = (b: ExternalBooking): PropertyAddress | undefined => {
    if (b.addressId) { const p = addresses.find((a) => a.id === b.addressId); if (p) return p; }
    const l = listings.find((x) => x.id === b.listingId);
    return l?.addressId ? addresses.find((a) => a.id === l.addressId) : undefined;
  };

  // real reservations synced from connected channels (external_bookings)
  const allRes: Reservation[] = useMemo(() => {
    return extra.map((b) => {
      const prop = propForBooking(b);
      return {
        id: b.id, platform: b.platform, guest: b.guest,
        property: prop?.nickname || t("Reservation"),
        propertyPhoto: prop?.photoUrl || "", checkIn: b.checkIn, checkOut: b.checkOut,
        nights: Math.max(1, daysBetween(b.checkIn, b.checkOut)),
        guests: 1, status: "booked",
      };
    });
  }, [extra, addresses, listings]);

  const y = month.getFullYear();
  const m = month.getMonth();
  const startDow = (new Date(y, m, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const monthName = month.toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
  const today = todayISO();
  const nowD = new Date();
  const atCurrentMonth = y === nowD.getFullYear() && m === nowD.getMonth();

  const flat: (number | null)[] = [...Array(startDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (flat.length % 7 !== 0) flat.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < flat.length; i += 7) weeks.push(flat.slice(i, i + 7));
  const iso = (day: number) => `${y}-${pad(m + 1)}-${pad(day)}`;

  const monthRes = useMemo(
    () => allRes.filter((r) => {
      const s = new Date(r.checkIn + "T00:00:00"), e = new Date(r.checkOut + "T00:00:00");
      const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
      return e >= first && s <= last;
    }),
    [allRes, y, m]
  );

  function weekBars(week: (number | null)[]) {
    const days = week.filter((d): d is number => d !== null);
    if (!days.length) return [];
    const rowStart = iso(days[0]);
    const rowEnd = iso(days[days.length - 1]);
    type Seg = { r: Reservation; col: number; span: number; clipL: boolean; clipR: boolean; lane: number };
    const segs: Seg[] = [];
    monthRes.forEach((r) => {
      if (r.checkOut < rowStart || r.checkIn > rowEnd) return;
      const startInRow = r.checkIn < rowStart ? rowStart : r.checkIn;
      const endInRow = r.checkOut > rowEnd ? rowEnd : r.checkOut;
      const firstColDay = week.findIndex((d) => d !== null && iso(d) === startInRow);
      const col = firstColDay >= 0 ? firstColDay : week.findIndex((d) => d !== null);
      const span = Math.max(1, daysBetween(startInRow, endInRow) + 1);
      segs.push({ r, col, span: Math.min(span, 7 - col), clipL: r.checkIn < rowStart, clipR: r.checkOut > rowEnd, lane: 0 });
    });
    segs.sort((a, b) => a.col - b.col);
    const laneEnds: number[] = [];
    segs.forEach((s) => {
      let lane = laneEnds.findIndex((end) => end <= s.col);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(0); }
      laneEnds[lane] = s.col + s.span;
      s.lane = lane;
    });
    return segs;
  }

  return (
    <div style={{ marginTop: 8 }}>
      {/* nav — identical to the Standard calendar */}
      <div className="between" style={{ marginBottom: 10 }}>
        <button className="iconbtn" disabled={atCurrentMonth} style={{ opacity: atCurrentMonth ? 0.35 : 1 }}
          onClick={() => { if (!atCurrentMonth) setMonth(new Date(y, m - 1, 1)); }} aria-label={t("Previous month")}><ChevronLeft size={18} /></button>
        <b>{monthName}</b>
        <button className="iconbtn" onClick={() => setMonth(new Date(y, m + 1, 1))} aria-label={t("Next month")}><ChevronRight size={18} /></button>
      </div>
      <div className="calgrid calhead">
        {DOW_LETTERS.map((d, i) => <div key={i} className="caldow">{d}</div>)}
      </div>

      {(() => {
        // uniform row height across the whole month = tallest week's bar stack,
        // so every day square is the same size (not per-week variable).
        const rowH = weeks.reduce((mx, wk) => {
          const lanes = weekBars(wk).reduce((m, s) => Math.max(m, s.lane + 1), 0);
          const h = lanes ? TOP_OFFSET + (lanes - 1) * LANE_PITCH + BAR_H + 3 : 0;
          return Math.max(mx, h + 6);
        }, 52);
        return weeks.map((week, wi) => (
          <div key={wi} className="lcw">
            <div className="calgrid lcw__cells">
              {week.map((d, di) => (
                <div key={di} className={"calcell lcw__cell"
                    + (d && iso(d) === today ? " today" : "")
                    + (d && iso(d) < today ? " past" : "")
                    + (d ? "" : " lcw__cell--empty")}
                  style={{ minHeight: rowH, height: rowH }}>
                  {d && <span className="calhd"><span className="calnum">{d}</span></span>}
                </div>
              ))}
            </div>
            {/* bar overlay */}
            <div className="lcw__bars">
              {weekBars(week).map((s, i) => (
                <button key={i}
                  className={"lc__bar lc__bar--" + s.r.platform + (s.clipL ? " clipL" : "") + (s.clipR ? " clipR" : "") + (s.r.checkOut < today ? " lc__bar--past" : "")}
                  style={{ left: `calc(${(s.col / 7) * 100}% + 3px)`, width: `calc(${(s.span / 7) * 100}% - 6px)`, top: TOP_OFFSET + s.lane * LANE_PITCH, height: BAR_H, zIndex: 5 + s.lane }}
                  onClick={() => setSel(s.r)}>
                  <PlatformIcon platform={s.r.platform} size={11} />
                  <span className="lc__barname">{s.r.property}</span>
                </button>
              ))}
            </div>
          </div>
        ));
      })()}

      {sel && (
        <div className="rescard" ref={rescardRef}>
          <div className="between" style={{ marginBottom: 8 }}>
            <b style={{ fontSize: 16 }}>{t("Booking")}</b>
            <button className="iconbtn" onClick={() => setSel(null)} aria-label={t("Close")}><X size={16} /></button>
          </div>
          {sel.propertyPhoto && <img className="rescard__photo" src={sel.propertyPhoto} alt={sel.property} loading="lazy" />}
          <b style={{ fontSize: 18, display: "block", marginTop: 12 }}>{sel.property}</b>
          <div className="tiny muted" style={{ marginBottom: 12 }}>{t("Guest: {guest}", { guest: sel.guest })}</div>
          <div className="rescard__rows">
            <div className="between"><span className="muted">{t("Channel")}</span><span className="row" style={{ gap: 6 }}><PlatformIcon platform={sel.platform} size={16} />{platformName(sel.platform)}</span></div>
            <div className="between"><span className="muted">{t("Status")}</span><b>{STATUS_LABEL[sel.status] ?? sel.status}</b></div>
            <div className="between"><span className="muted">{t("Nights")}</span><b>{sel.nights}</b></div>
            <div className="between"><span className="muted">{t("Guests")}</span><b>{sel.guests}</b></div>
            <div className="between"><span className="muted">{t("Dates")}</span><b>{fmtRange(sel.checkIn, sel.checkOut)}</b></div>
            {sel.total != null && <div className="between"><span className="muted">{t("Total")}</span><b>€{sel.total.toFixed(2)}</b></div>}
          </div>
          {(() => {
            // late / early checkout controls for the tapped stay. Shown for any
            // stay we can resolve to a property; when auto-cleaning is off it
            // only sets the intended time (no job to shift yet).
            const bk = extra.find((b) => b.id === sel.id);
            const prop = bk ? propForBooking(bk) : undefined;
            if (!bk || !prop) return null;
            const needs = bk.dispatchedJobId === "PENDING_OWNER";
            const base = prop.dispatchTime || "11:00";
            // signed offset: >0 late, <0 early, absent/0 = on time
            const rawOffset = bk.lateCheckout ? (bk.lateHours ?? defaultLateHours) : 0;
            const mode: "early" | "on" | "late" = rawOffset > 0 ? "late" : rawOffset < 0 ? "early" : "on";
            const mag = Math.abs(rawOffset) || defaultLateHours; // step magnitude, min 1
            const cleanAt = shiftTime(base, rawOffset);
            const setMode = (m: "early" | "on" | "late") => {
              if (m === "on") { onSetLate?.(sel.id, false); return; }
              const h = m === "late" ? Math.abs(mag) : -Math.abs(mag);
              onSetLate?.(sel.id, true, h);
            };
            const bump = (deltaMag: number) => {
              // deltaMag adjusts the MAGNITUDE (+1 bigger shift, -1 smaller);
              // direction (early/late) is kept from the current mode.
              const nextMag = Math.max(0, Math.min(12, Math.abs(rawOffset) + deltaMag));
              if (nextMag === 0) { onSetLate?.(sel.id, false); return; }
              onSetLate?.(sel.id, true, mode === "early" ? -nextMag : nextMag);
            };
            return (
              <div className="lc__clean">
                <div className="lc__cleanhd">{t("Checkout")}</div>
                <div className="between">
                  <span className="muted tiny">{t("Cleaning starts")}</span>
                  <b>{needs ? t("Needs a cleaner") : cleanAt}</b>
                </div>
                {!prop.autoDispatch && (
                  <p className="tiny muted" style={{ marginTop: 6 }}>
                    {t("Auto-cleaning is off for {name}. Turn it on in Account → My properties to book automatically.", { name: prop.nickname })}
                  </p>
                )}
                {needs ? (
                  <button className="btn agent" style={{ marginTop: 10 }} onClick={() => { onPickCleaner?.(sel.id); setSel(null); }}>
                    {t("Pick a cleaner")}
                  </button>
                ) : (
                  <>
                    <div className="seg3" style={{ marginTop: 10 }}>
                      <button className={mode === "early" ? "active" : ""} onClick={() => setMode("early")}>{t("Early")}</button>
                      <button className={mode === "on" ? "active" : ""} onClick={() => setMode("on")}>{t("On time")}</button>
                      <button className={mode === "late" ? "active" : ""} onClick={() => setMode("late")}>{t("Late")}</button>
                    </div>
                    {mode !== "on" && (
                      <div className="row between" style={{ gap: 10, marginTop: 10, alignItems: "center" }}>
                        <span className="muted tiny">{mode === "late" ? t("Hours later than {time}", { time: base }) : t("Hours earlier than {time}", { time: base })}</span>
                        <div className="stepper" style={{ width: "auto" }}>
                          <button className="stepper__btn" onClick={() => bump(-1)}>−</button>
                          <span className="stepper__val">{t("{n}h", { n: Math.abs(rawOffset) })}</span>
                          <button className="stepper__btn" onClick={() => bump(1)}>+</button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {manualIds.has(sel.id) ? (
            <div className="row" style={{ gap: 8, marginTop: 14 }}>
              <button className="btn secondary grow" onClick={() => { onEditDates?.(sel.id); setSel(null); }}>{t("Edit dates")}</button>
              <button className="btn danger grow" onClick={() => { onRemove?.(sel.id); setSel(null); }}>{t("Remove")}</button>
            </div>
          ) : (
            <button className="btn" style={{ marginTop: 14 }} onClick={() => nav("/messages")}>{t("Message guest")}</button>
          )}
        </div>
      )}
    </div>
  );
}

