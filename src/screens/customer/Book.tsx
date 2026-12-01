import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useStore } from "../../context/AppStore";
import { estimateCleaningHours } from "../../data/cleaners";
import { cityFromAddress } from "../../data/addressPresets";
import TimeSelect from "../../components/TimeSelect";
import PropertyPicker from "../../components/PropertyPicker";
import DatePicker from "../../components/DatePicker";
import { PageHeader } from "../../components/Mascot";
import { ArrowRight, Check } from "lucide-react";
import type { Recurrence } from "../../types";

function finishTime(time: string, hours: number) {
  const [hh, mm] = time.split(":").map(Number);
  const totalMin = hh * 60 + mm + Math.round(hours * 60);
  const eh = Math.floor((totalMin / 60) % 24);
  const em = totalMin % 60;
  return `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function Book() {
  const { addresses, userPhone, openAccount } = useStore();
  const nav = useNavigate();
  const location = useLocation();

  // Restore an in-progress form saved when the customer stepped forward to the
  // cleaner list (and pressed Back). Cleared on tab/role switch — see the
  // clearing effect in App.tsx — so it only survives the Book <-> cleaners hop.
  const saved = (() => {
    try { const r = sessionStorage.getItem("book-form"); return r ? JSON.parse(r) : null; }
    catch { return null; }
  })();

  // Empty by default to avoid confusion / wrong bookings. Only auto-select the
  // property when the customer has exactly ONE saved.
  const [addrId, setAddrId] = useState<string>(saved?.addrId ?? (addresses.length === 1 ? addresses[0].id : ""));
  const [date, setDate] = useState<string>(saved?.date ?? "");
  const [time, setTime] = useState<string>(saved?.time ?? "");
  const [duration, setDuration] = useState<number>(saved?.duration ?? 0); // 0 = not chosen yet
  const [recurrence, setRecurrence] = useState<Recurrence>(saved?.recurrence ?? "none");
  const [days, setDays] = useState<string[]>(saved?.days ?? []);
  const [hasEnd, setHasEnd] = useState<boolean>(saved?.hasEnd ?? false);
  const [endDate, setEndDate] = useState<string>(saved?.endDate ?? "");
  // Pass-through: set when arriving from a guest-checkout turnaround so the
  // resulting booking can be linked back to that guest stay.
  const [externalBookingId, setExternalBookingId] = useState<string | undefined>(undefined);

  // If the customer later ends up with exactly one property, default to it.
  useEffect(() => {
    if (addresses.length === 1 && !addrId) setAddrId(addresses[0].id);
  }, [addresses, addrId]);

  // Apply a one-shot calendar preset on every navigation into Book.
  // location.key changes on each nav even when the path is identical, so this
  // fires even though the component stays mounted across tab switches.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("book-preset");
      if (raw) {
        sessionStorage.removeItem("book-preset");
        const p = JSON.parse(raw);
        if (p.addrId) setAddrId(p.addrId);
        if (p.date) setDate(p.date);
        if (p.time) setTime(p.time);
        if (p.duration) setDuration(p.duration);
        setExternalBookingId(p.externalBookingId ?? undefined);
        // carry the "replaces this cancelled booking" id through to CleanerDetail,
        // which dismisses that booking once the replacement is placed.
        if (p.replacesBookingId) sessionStorage.setItem("replaces-booking", p.replacesBookingId);
        else sessionStorage.removeItem("replaces-booking");
      }
    } catch { /* ignore */ }
  }, [location.key]);

  // Keep the in-progress form persisted so a Back from the cleaner list restores
  // everything the customer entered. (Cleared on tab/role switch elsewhere.)
  useEffect(() => {
    sessionStorage.setItem("book-form", JSON.stringify({
      addrId, date, time, duration, recurrence, days, hasEnd, endDate,
    }));
  }, [addrId, date, time, duration, recurrence, days, hasEnd, endDate]);

  // when recurring, keep "first clean on" pinned to a selected weekday
  useEffect(() => {
    if (recurrence === "none" || days.length === 0) return;
    const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const d = new Date(date + "T00:00:00");
    if (days.includes(DOW[d.getDay()])) return; // already valid
    // advance to the next allowed weekday
    for (let i = 0; i < 7; i++) {
      const cand = new Date(d);
      cand.setDate(d.getDate() + i);
      if (days.includes(DOW[cand.getDay()])) {
        const iso = `${cand.getFullYear()}-${String(cand.getMonth() + 1).padStart(2, "0")}-${String(cand.getDate()).padStart(2, "0")}`;
        setDate(iso);
        return;
      }
    }
  }, [recurrence, days, date]);

  const hasProperty = addresses.length > 0;
  const addr = addresses.find((a) => a.id === addrId);
  const timeSet = !!time;
  const durSet = duration > 0;
  const ends = timeSet && durSet ? finishTime(time, duration) : "";

  // For today: earliest bookable slot = now + 1h, rounded up to next 30-min mark.
  // minTime is the slot BEFORE the first visible one (TimeSelect filters t > min).
  const todayISO = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const isToday = date === todayISO;
  const minTime = (() => {
    if (!isToday) return undefined;
    const now = new Date();
    const plusOneHour = now.getTime() + 60 * 60 * 1000;
    const d = new Date(plusOneHour);
    const totalMin = d.getHours() * 60 + d.getMinutes();
    // round up to next 30-min boundary, then subtract 30 so TimeSelect's t > min shows that slot
    const rounded = Math.ceil(totalMin / 30) * 30;
    const cutoff = rounded - 30; // first VISIBLE slot will be `rounded`
    const h = Math.floor(cutoff / 60) % 24;
    const m = cutoff % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  })();
  // clear selected time when it becomes invalid (date switched to today and time is now in the past)
  useEffect(() => {
    if (isToday && minTime && time && time <= minTime) setTime("");
  }, [isToday, minTime]); // eslint-disable-line react-hooks/exhaustive-deps

  // cleaning-time estimate from the selected property
  const estimate = addr ? estimateCleaningHours(addr) : null;

  function toggleDay(d: string) {
    setDays((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));
  }

  const orderedDays = WEEKDAYS.filter((d) => days.includes(d));

  function findCleaners() {
    // phone is mandatory before an actual BOOKING (a cleaner must be able to
    // reach the customer). But a no-property user is only browsing cleaners +
    // rates, so don't gate the browse path on phone — otherwise "Browse
    // cleaners & rates" just bounces them to Account and never opens the list.
    if (hasProperty && !userPhone.trim()) { openAccount(); return; }
    const draft = {
      addrId,
      addressNickname: addr?.nickname ?? "",
      address: addr?.address ?? "",
      city: cityFromAddress(addr?.address ?? ""),
      scope: "whole",
      date,
      time,
      duration,
      recurrence,
      recurDays: recurrence === "none" ? [] : orderedDays,
      endDate: recurrence !== "none" && hasEnd && endDate ? endDate : "",
      externalBookingId,
    };
    sessionStorage.setItem("booking-draft", JSON.stringify(draft));
    nav("/cleaners");
  }

  const recurInvalid = recurrence !== "none" && days.length === 0;
  // when a customer HAS properties, they must pick one + a date; everyone must
  // pick a time + duration. (No-property users can still browse rates.)
  const propMissing = hasProperty && !addrId;
  const dateMissing = recurInvalid || !date;
  const incomplete = propMissing || dateMissing || !timeSet || !durSet;
  const canSubmit = hasProperty ? !incomplete : true; // browse-only path always allowed

  const stepDone = [hasProperty && !!addrId, !recurInvalid, !!date && timeSet, durSet];
  const doneCount = stepDone.filter(Boolean).length;
  const current = hasProperty ? stepDone.indexOf(false) : -1;
  const missingLabel = propMissing ? "Pick a property"
    : recurInvalid ? "Pick the repeat days"
    : !date ? "Pick a date"
    : !timeSet ? "Pick a start time"
    : "Pick how long";
  const stepRefs = useRef<(HTMLElement | null)[]>([]);
  const [flash, setFlash] = useState(-1);
  function goToMissing() {
    if (current < 0) return;
    stepRefs.current[current]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(current);
    setTimeout(() => setFlash(-1), 900);
  }

  const niceDate = date ? new Date(date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
  const freqSummary = recurrence === "none" ? "One-off"
    : `${recurrence === "weekly" ? "Weekly" : "Every two weeks"} · ${orderedDays.join(", ")}`;
  const barSummary = [
    niceDate && (recurrence === "none" ? niceDate : `From ${niceDate}`),
    timeSet && (durSet ? `${time}–${ends}` : time),
    addr?.nickname,
  ].filter(Boolean).join(" · ");

  return (
    <div className="pad">
      <PageHeader title="Book a cleaner" sub="Four quick steps" scene="pool" />

      <BookStep n={1} title="Where" hint="Which property needs cleaning?" done={stepDone[0]} summary={addr?.nickname}
        current={current === 0} flash={flash === 0} innerRef={(el) => { stepRefs.current[0] = el; }}>
        {hasProperty ? (
          <PropertyPicker addresses={addresses} value={addrId} onChange={setAddrId} />
        ) : (
          <div className="note">
            Add a property to book a cleaner. You can browse cleaners and rates in the meantime.
            <div style={{ height: 10 }} />
            <button className="btn sm" onClick={openAccount}>Go to Account</button>
          </div>
        )}
      </BookStep>

      <BookStep n={2} title="How often" hint="A single clean or a regular routine" done={stepDone[1]} summary={freqSummary}
        current={current === 1} flash={flash === 1} innerRef={(el) => { stepRefs.current[1] = el; }}>
        <div className="seg">
          <button className={recurrence === "none" ? "active" : ""} onClick={() => setRecurrence("none")}>One-off</button>
          <button className={recurrence === "weekly" ? "active" : ""} onClick={() => setRecurrence("weekly")}>Weekly</button>
          <button className={recurrence === "biweekly" ? "active" : ""} onClick={() => setRecurrence("biweekly")}>Every two weeks</button>
        </div>
        {recurrence !== "none" && (
          <>
            <div className="bstep__lbl">Repeats on (pick one or more)</div>
            <div className="daypick">
            {WEEKDAYS.map((d) => {
              const weekend = d === "Sat" || d === "Sun";
              return (
                <button
                  key={d}
                  className={"daypick__chip" + (weekend ? " wknd" : "") + (days.includes(d) ? " active" : "")}
                  onClick={() => toggleDay(d)}
                >
                  {d.slice(0, 2)}
                </button>
              );
            })}
            </div>
            <div className="bstep__lbl">Ends</div>
            <div className="seg">
              <button className={!hasEnd ? "active" : ""} onClick={() => setHasEnd(false)}>Never</button>
              <button className={hasEnd ? "active" : ""} onClick={() => setHasEnd(true)}>On a date</button>
            </div>
            {hasEnd && (
              <div style={{ marginTop: 8 }}>
                <DatePicker value={endDate || date} onChange={setEndDate} allowedDays={days} openUp />
              </div>
            )}
          </>
        )}
      </BookStep>

      <BookStep n={3} title="When" hint="The day and the time the cleaner arrives" done={stepDone[2]}
        summary={`${recurrence === "none" ? niceDate : `From ${niceDate}`} · ${time}`}
        current={current === 2} flash={flash === 2} innerRef={(el) => { stepRefs.current[2] = el; }}>
        <div className="bstep__lbl bstep__lbl--first">{recurrence === "none" ? "Date" : "First clean on"}</div>
        {recurrence === "none"
          ? <DatePicker value={date} onChange={setDate} />
          : <DatePicker value={date} onChange={setDate} allowedDays={days} />}
        <div className="bstep__lbl">Start time</div>
        <TimeSelect value={time} onChange={setTime} min={minTime} />
      </BookStep>

      <BookStep n={4} title="How long" hint={estimate ? "Suggested from your property size" : "How many hours the clean takes"} done={stepDone[3]}
        summary={`${duration}h${ends ? ` · ends ${ends}` : ""}`}
        current={current === 3} flash={flash === 3} innerRef={(el) => { stepRefs.current[3] = el; }}>
        {estimate && (
          <div className="estcard" style={{ marginTop: 0, marginBottom: 10 }}>
            <div className="grow">
              <div className="estcard__top">
                Suggested: <b>{estimate.min}–{estimate.max} h</b>
              </div>
              <div className="tiny muted">
                {addr!.bedrooms} bed · {addr!.bathrooms} bath · whole home
              </div>
            </div>
            {duration !== estimate.suggested && (
              <button className="estcard__use" onClick={() => setDuration(estimate.suggested)}>
                Use {estimate.suggested}h
              </button>
            )}
          </div>
        )}
        <Stepper value={duration} setValue={setDuration} min={1} max={10} step={0.5} />
        {timeSet && durSet && (
          <div className="timerange">
            <div className="timerange__leg">
              <span className="timerange__lbl">Start</span>
              <span className="timerange__val">{time}</span>
            </div>
            <span className="timerange__arrow"><ArrowRight size={14} /></span>
            <div className="timerange__leg">
              <span className="timerange__lbl">End</span>
              <span className="timerange__val">{ends}</span>
            </div>
            <div className="timerange__dur">{duration}h</div>
          </div>
        )}
      </BookStep>

      {hasProperty && !incomplete && !userPhone.trim() && (
        <div className="note amber" style={{ marginTop: 12 }}>
          Add your phone number before booking: <button className="linklike" style={{ padding: 0 }} onClick={openAccount}>add it now</button>.
        </div>
      )}

      <div className="booksum">
        {hasProperty && (
          <div className="booksum__top">
            <span className="booksum__prog" aria-label={`${doneCount} of 4 steps done`}>
              {stepDone.map((d, i) => <span key={i} className={d ? "on" : ""} />)}
            </span>
            <span className={"booksum__txt" + (barSummary ? "" : " muted")}>{barSummary || `${doneCount} of 4 steps done`}</span>
          </div>
        )}
        {canSubmit ? (
          <button className="btn" onClick={findCleaners}>
            {hasProperty ? "See available cleaners" : "Browse cleaners & rates"} <ArrowRight size={16} style={{ verticalAlign: "-3px" }} />
          </button>
        ) : (
          <button className="btn secondary booksum__todo" onClick={goToMissing}>
            <span className="booksum__n">{current + 1}</span>{missingLabel}
          </button>
        )}
      </div>
    </div>
  );
}

function BookStep({ n, title, hint, done, summary, current, flash, innerRef, children }: {
  n: number; title: string; hint: string; done: boolean; summary?: string; current: boolean; flash: boolean;
  innerRef: (el: HTMLElement | null) => void; children: ReactNode;
}) {
  return (
    <section ref={innerRef}
      className={"bstep" + (done ? " bstep--done" : "") + (current ? " bstep--cur" : "") + (flash ? " bstep--flash" : "")}>
      <div className="bstep__head">
        <span className="bstep__num">{done ? <Check size={15} strokeWidth={3} /> : n}</span>
        <div className="bstep__ttl">
          <b>{title}</b>
          <span className={done && summary ? "bstep__sum" : "bstep__hint"}>{done && summary ? summary : hint}</span>
        </div>
      </div>
      {children}
    </section>
  );
}

function Stepper({
  value, setValue, min, max, step = 1,
}: { value: number; setValue: (n: number) => void; min: number; max: number; step?: number; }) {
  const unset = value <= 0;
  return (
    <div className="between card" style={{ padding: 8 }}>
      <button className="iconbtn" onClick={() => setValue(unset ? min : Math.max(min, +(value - step).toFixed(1)))} disabled={unset}>−</button>
      <div style={{ fontWeight: 800, fontSize: 18, color: unset ? "var(--muted)" : "inherit" }}>{unset ? "—" : `${value}h`}</div>
      <button className="iconbtn" onClick={() => setValue(unset ? min : Math.min(max, +(value + step).toFixed(1)))}>+</button>
    </div>
  );
}
