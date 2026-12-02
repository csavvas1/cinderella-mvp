import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { useStore } from "../../context/AppStore";
import { estimateCleaningHours } from "../../data/cleaners";
import { cityFromAddress } from "../../data/addressPresets";
import DatePicker from "../../components/DatePicker";
import Mascot, { type MascotMood } from "../../components/Mascot";
import { PropertySheet } from "./Account";
import { ArrowRight, Building2, Check, ChevronLeft, ChevronRight, House, Moon, Phone, Plus, Sun, Sunrise, X } from "lucide-react";
import type { Recurrence } from "../../types";

function finishTime(time: string, hours: number) {
  const [hh, mm] = time.split(":").map(Number);
  const totalMin = hh * 60 + mm + Math.round(hours * 60);
  const eh = Math.floor((totalMin / 60) % 24);
  const em = totalMin % 60;
  return `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_PAGE = 12;
const DURATIONS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8];

const pad2 = (n: number) => String(n).padStart(2, "0");
const toISO = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const SLOTS: string[] = [];
for (let m = 6 * 60; m <= 22 * 60; m += 30) SLOTS.push(`${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);
const TIME_GROUPS = [
  { label: "Morning", Icon: Sunrise, from: "06:00", to: "11:59" },
  { label: "Afternoon", Icon: Sun, from: "12:00", to: "16:59" },
  { label: "Evening", Icon: Moon, from: "17:00", to: "23:59" },
];
const groupOf = (t: string) => Math.max(0, TIME_GROUPS.findIndex((g) => t >= g.from && t <= g.to));

export default function Book() {
  const { addresses, userPhone, setUserPhone } = useStore();
  const [propOpen, setPropOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState("");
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
  const [tGroup, setTGroup] = useState<number>(() => (saved?.time ? groupOf(saved.time) : 0));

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
        if (p.time) { setTime(p.time); setTGroup(groupOf(p.time)); }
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
    if (recurrence === "none" || days.length === 0 || !date) return;
    const d = new Date(date + "T00:00:00");
    if (days.includes(DOW[d.getDay()])) return; // already valid
    for (let i = 0; i < 7; i++) {
      const cand = new Date(d);
      cand.setDate(d.getDate() + i);
      if (days.includes(DOW[cand.getDay()])) { setDate(toISO(cand)); return; }
    }
  }, [recurrence, days, date]);

  const hasProperty = addresses.length > 0;
  const addr = addresses.find((a) => a.id === addrId);
  const timeSet = !!time;
  const durSet = duration > 0;
  const ends = timeSet && durSet ? finishTime(time, duration) : "";

  // For today: earliest bookable slot = now + 1h, rounded up to next 30-min mark.
  // minTime is the slot BEFORE the first bookable one (slots must be > minTime).
  const todayISO = toISO(new Date());
  const isToday = date === todayISO;
  const minTime = (() => {
    if (!isToday) return undefined;
    const d = new Date(Date.now() + 60 * 60 * 1000);
    const rounded = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 30) * 30;
    const cutoff = rounded - 30;
    return `${pad2(Math.floor(cutoff / 60) % 24)}:${pad2(cutoff % 60)}`;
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
    if (hasProperty && !userPhone.trim()) { setPhoneDraft(""); setPhoneOpen(true); return; }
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

  // Dock shows while scrolling down, hides while scrolling up so the form reads clean;
  // always shown at the page end, on short pages and the moment every step is done.
  const dockRef = useRef<HTMLDivElement>(null);
  const [dock, setDock] = useState(false);
  useEffect(() => {
    const sc = dockRef.current?.closest(".screen") as HTMLElement | null;
    if (!sc) return;
    let last = sc.scrollTop;
    const onScroll = () => {
      const y = sc.scrollTop;
      if (y + sc.clientHeight >= sc.scrollHeight - 48) setDock(true);
      else if (y > last + 6) setDock(true);
      else if (y < last - 6) setDock(false);
      last = y;
    };
    if (sc.scrollHeight <= sc.clientHeight + 48) setDock(true);
    sc.addEventListener("scroll", onScroll, { passive: true });
    return () => sc.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => { if (canSubmit && hasProperty) setDock(true); }, [canSubmit, hasProperty]);
  const stepRefs = useRef<(HTMLElement | null)[]>([]);
  const [flash, setFlash] = useState(-1);
  function goToMissing() {
    if (current < 0) return;
    stepRefs.current[current]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(current);
    setTimeout(() => setFlash(-1), 900);
  }

  // ---- date grid: two Mon–Sun weeks per page, arrows page forward/back ----
  const weekStart = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
  const pageOf = (iso: string) => Math.max(0, Math.floor((new Date(iso + "T00:00:00").getTime() - weekStart.getTime()) / (14 * 86400000)));
  const [page, setPage] = useState(() => (saved?.date ? Math.min(MAX_PAGE, pageOf(saved.date)) : 0));
  useEffect(() => {
    if (date) setPage(Math.min(MAX_PAGE, pageOf(date)));
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const gridDays = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(weekStart); d.setDate(weekStart.getDate() + page * 14 + i);
    return d;
  });
  const gridLabel = (() => {
    const a = gridDays[0], z = gridDays[13];
    const f = (d: Date, mo: boolean) => d.toLocaleDateString("en-GB", mo ? { day: "numeric", month: "short" } : { day: "numeric" });
    return `${f(a, a.getMonth() !== z.getMonth())} – ${f(z, true)}${z.getFullYear() !== new Date().getFullYear() ? ` ${z.getFullYear()}` : ""}`;
  })();
  const dayAllowed = (d: Date) => recurrence === "none" || days.length === 0 || days.includes(DOW[d.getDay()]);

  // ---- time chips: grouped by part of day; past slots hidden when booking today ----
  const bookable = (t: string) => !minTime || t > minTime;
  const groupSlots = TIME_GROUPS.map((g) => {
    const list = SLOTS.filter((t) => t >= g.from && t <= g.to && bookable(t));
    if (time && groupOf(time) === TIME_GROUPS.indexOf(g) && !list.includes(time) && bookable(time)) list.push(time);
    return list.sort();
  });
  const firstOpen = groupSlots.findIndex((l) => l.length > 0);
  const gi = groupSlots[tGroup]?.length ? tGroup : Math.max(0, firstOpen);

  // ---- duration chips: fixed set plus the property's suggestion ----
  const durOptions = Array.from(new Set([...DURATIONS, ...(estimate ? [estimate.suggested] : []), ...(durSet ? [duration] : [])]))
    .sort((a, b) => a - b);

  const niceDate = date ? new Date(date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
  const freqSummary = recurrence === "none" ? "One-off"
    : `${recurrence === "weekly" ? "Weekly" : "Every two weeks"} · ${orderedDays.join(", ")}`;
  const barSummary = [
    niceDate && (recurrence === "none" ? niceDate : `From ${niceDate}`),
    timeSet && (durSet ? `${time}–${ends}` : time),
    addr?.nickname,
  ].filter(Boolean).join(" · ");

  const buddyMood: MascotMood = doneCount >= 4 ? "happy" : doneCount >= 2 ? "wave" : "idle";
  const buddyLine = !hasProperty ? "Browse cleaners while you set up"
    : doneCount >= 4 ? "All set, let's find your cleaner"
    : doneCount === 3 ? "One more to go"
    : doneCount === 2 ? "Halfway there"
    : "Let's get your home sparkling";

  return (
    <div className="pad">
      <header className="bk-head">
        <h1 className="h1">Book a cleaner</h1>
        <p className="phead__sub">Four quick taps</p>
      </header>

      <BookStep n={1} title="Where" hint="Which property needs cleaning?" done={stepDone[0]} summary={addr?.nickname}
        current={current === 0} flash={flash === 0} innerRef={(el) => { stepRefs.current[0] = el; }}>
        {hasProperty ? (
          <div className="bk-props">
            {addresses.map((a) => {
              const Icon = a.propertyType === "house" ? House : Building2;
              const on = a.id === addrId;
              return (
                <button key={a.id} type="button" className={"bk-prop" + (on ? " on" : "")} aria-pressed={on} onClick={() => setAddrId(a.id)}>
                  <span className="bk-prop__ic"><Icon size={18} strokeWidth={1.9} /></span>
                  <span className="bk-prop__txt">
                    <b>{a.nickname}</b>
                    <span>{a.bedrooms} bed · {a.bathrooms} bath</span>
                  </span>
                  {on && <span className="bk-prop__tick"><Check size={13} strokeWidth={3} /></span>}
                </button>
              );
            })}
            <button type="button" className="bk-prop bk-prop--add" onClick={() => setPropOpen(true)}>
              <span className="bk-prop__ic"><Plus size={18} strokeWidth={2} /></span>
              <span className="bk-prop__txt"><b>Add property</b></span>
            </button>
          </div>
        ) : (
          <div className="note">
            Add a property to book a cleaner. You can browse cleaners and rates in the meantime.
            <div style={{ height: 10 }} />
            <button className="btn sm" onClick={() => setPropOpen(true)}><Plus size={15} style={{ verticalAlign: "-3px" }} /> Add a property</button>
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
        <div className="bstep__lbl bstep__lbl--first">{recurrence === "none" ? "Day" : "First clean on"}</div>
        <div className="bk-cal">
          <div className="bk-cal__nav">
            <button type="button" className="bk-cal__arrow" aria-label="Previous two weeks" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={18} strokeWidth={2.2} />
            </button>
            <span className="bk-cal__lbl">{page === 0 ? "Next two weeks" : gridLabel}</span>
            <button type="button" className="bk-cal__arrow" aria-label="Next two weeks" disabled={page >= MAX_PAGE} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight size={18} strokeWidth={2.2} />
            </button>
          </div>
          <div className="bk-cal__grid">
            {WEEKDAYS.map((w) => <span key={w} className="bk-cal__wd">{w.slice(0, 2)}</span>)}
            {gridDays.map((d) => {
              const iso = toISO(d);
              const past = iso < todayISO;
              const on = iso === date;
              const first = d.getDate() === 1;
              return (
                <button key={iso} type="button" disabled={past || !dayAllowed(d)} aria-pressed={on}
                  aria-label={d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
                  className={"bk-day" + (on ? " on" : "") + (iso === todayISO ? " today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " wknd" : "")}
                  onClick={() => setDate(iso)}>
                  <span className="bk-day__n">{d.getDate()}</span>
                  <span className="bk-day__mo">{iso === todayISO ? "Today" : first ? d.toLocaleDateString("en-GB", { month: "short" }) : ""}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bstep__lbl">Start time</div>
        {firstOpen < 0 ? (
          <div className="note">No start times left today. Pick another day.</div>
        ) : (
          <>
            <div className="bk-tgroups" role="tablist">
              {TIME_GROUPS.map((g, i) => (
                <button key={g.label} type="button" role="tab" aria-selected={gi === i} disabled={!groupSlots[i].length}
                  className={"bk-tgroup" + (gi === i ? " on" : "") + (time && groupOf(time) === i ? " has" : "")}
                  onClick={() => setTGroup(i)}>
                  <g.Icon size={15} strokeWidth={2} /> {g.label}
                </button>
              ))}
            </div>
            <div className="bk-chips bk-chips--4">
              {groupSlots[gi].map((t) => (
                <button key={t} type="button" aria-pressed={t === time} className={"bk-chip" + (t === time ? " on" : "")} onClick={() => setTime(t)}>
                  {t}
                </button>
              ))}
            </div>
          </>
        )}
      </BookStep>

      <BookStep n={4} title="How long" hint={estimate ? `Suggested ${estimate.min}–${estimate.max}h for ${addr!.bedrooms} bed · ${addr!.bathrooms} bath` : "How many hours the clean takes"} done={stepDone[3]}
        summary={`${duration}h${ends ? ` · ends ${ends}` : ""}`}
        current={current === 3} flash={flash === 3} innerRef={(el) => { stepRefs.current[3] = el; }}>
        <div className="bk-chips bk-chips--6">
          {durOptions.map((h) => {
            const sug = estimate?.suggested === h;
            return (
              <button key={h} type="button" aria-pressed={h === duration}
                className={"bk-chip bk-chip--dur" + (h === duration ? " on" : "") + (sug ? " sug" : "")}
                onClick={() => setDuration(h)}>
                {sug && <span className="bk-chip__tag">Best fit</span>}
                {h}h
              </button>
            );
          })}
        </div>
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
          Add your phone number before booking: <button className="linklike" style={{ padding: 0 }} onClick={() => { setPhoneDraft(""); setPhoneOpen(true); }}>add it now</button>.
        </div>
      )}

      <div ref={dockRef} className={"booksum" + (dock ? "" : " booksum--hide")} aria-hidden={!dock}>
        <span key={doneCount} className={"bk-buddy" + (doneCount > 1 ? " bk-buddy--pop" : "")}>
          <Mascot mood={buddyMood} size={46} shadow={false} look={doneCount <= 1 ? { x: -0.6, y: 1 } : undefined} />
        </span>
        <div className="booksum__info">
          <span className="booksum__line">{buddyLine}</span>
          {hasProperty && (
            <span className="booksum__meta">
              <span className="booksum__prog" aria-label={`${doneCount} of 4 steps done`}>
                {stepDone.map((d, i) => <span key={i} className={d ? "on" : ""} />)}
              </span>
              {barSummary && <span className="booksum__txt">{barSummary}</span>}
            </span>
          )}
        </div>
        {canSubmit ? (
          <button className="btn booksum__go" onClick={findCleaners} tabIndex={dock ? 0 : -1}>
            {hasProperty ? "See available cleaners" : "Browse cleaners & rates"} <ArrowRight size={17} />
          </button>
        ) : (
          <button className="btn secondary booksum__go booksum__todo" onClick={goToMissing} tabIndex={dock ? 0 : -1}>
            <span className="booksum__n">{current + 1}</span>Next: {missingLabel.toLowerCase()}
          </button>
        )}
      </div>

      {propOpen && <PropertySheet portal editing={null} onClose={() => setPropOpen(false)} onSaved={(a) => setAddrId(a.id)} />}

      {phoneOpen && createPortal(
        <div className="modal__backdrop center" onClick={() => setPhoneOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 6 }}>
              <b style={{ fontSize: 16 }}>Your phone number</b>
              <button className="iconbtn" onClick={() => setPhoneOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <p className="tiny muted" style={{ margin: "0 0 12px" }}>Your cleaner uses it to reach you on the day.</p>
            <div className="phonefield">
              <Phone size={16} className="phonefield__ic" />
              <input className="input" type="tel" inputMode="tel" autoComplete="tel" autoFocus placeholder="+357 99 123456"
                value={phoneDraft} onChange={(e) => setPhoneDraft(e.target.value)} />
            </div>
            <div style={{ height: 14 }} />
            <button className="btn" disabled={phoneDraft.replace(/\D/g, "").length < 8}
              onClick={() => { setUserPhone(phoneDraft.trim()); setPhoneOpen(false); }}>Save</button>
          </div>
        </div>,
        document.querySelector(".phone") ?? document.body,
      )}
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
