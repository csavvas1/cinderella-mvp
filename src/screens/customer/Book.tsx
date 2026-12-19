import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { useStore } from "../../context/AppStore";
import { estimateCleaningHours } from "../../data/cleaners";
import { CY_CITIES, cityFromAddress } from "../../data/addressPresets";
import DatePicker from "../../components/DatePicker";
import Mascot, { type MascotMood } from "../../components/Mascot";
import { PropertySheet } from "./Account";
import PhoneInput, { phoneError } from "../../components/PhoneInput";
import { validatePhone, type CountryCode } from "../../lib/phone";
import { ArrowRight, Building2, Check, ChevronDown, ChevronLeft, ChevronRight, House, HousePlus, MapPin, MapPinPlus, Moon, Plus, Repeat, Sun, Sunrise, X } from "lucide-react";
import type { Recurrence } from "../../types";
import { t, LOCALE, localized } from "../../lib/i18n";

function finishTime(time: string, hours: number) {
  const [hh, mm] = time.split(":").map(Number);
  const totalMin = hh * 60 + mm + Math.round(hours * 60);
  const eh = Math.floor((totalMin / 60) % 24);
  const em = totalMin % 60;
  return `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// display-only labels; the English codes above stay as the stored values
const WD_SHORT: Record<string, string> = localized(() => ({
  Mon: t("Mo"), Tue: t("Tu"), Wed: t("We"), Thu: t("Th"), Fri: t("Fr"), Sat: t("Sa"), Sun: t("Su"),
}));
const MAX_PAGE = 25;
const DAY_GAP = 5; // px, must match .bk-cal__strip gap
const DURATIONS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8];

const pad2 = (n: number) => String(n).padStart(2, "0");
const toISO = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const SLOTS: string[] = [];
for (let m = 6 * 60; m <= 22 * 60; m += 30) SLOTS.push(`${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);
const TIME_GROUPS = localized(() => [
  { label: t("Morning"), Icon: Sunrise, from: "06:00", to: "11:59" },
  { label: t("Afternoon"), Icon: Sun, from: "12:00", to: "16:59" },
  { label: t("Evening"), Icon: Moon, from: "17:00", to: "23:59" },
]);
const groupOf = (t: string) => Math.max(0, TIME_GROUPS.findIndex((g) => t >= g.from && t <= g.to));

export default function Book() {
  const { addresses, userPhone, setUserPhone, userEmail, guest, guestCity, setGuestCity } = useStore();
  const [propOpen, setPropOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
  const nav = useNavigate();
  const location = useLocation();

  // Restore an in-progress form saved when the customer stepped forward to the
  // cleaner list (and pressed Back). Cleared on tab/role switch — see the
  // clearing effect in App.tsx — so it only survives the Book <-> cleaners hop.
  const saved = (() => {
    try { const r = sessionStorage.getItem("book-form"); return r ? JSON.parse(r) : null; }
    catch { return null; }
  })();

  // The property the customer last picked is remembered per account and
  // pre-selected next time; it only changes when they pick another one.
  const propKey = "book-prop:" + (userEmail || "guest");
  const remembered = (() => {
    try { const id = localStorage.getItem(propKey); return id && addresses.some((a) => a.id === id) ? id : ""; }
    catch { return ""; }
  })();
  function pickAddr(id: string) {
    setAddrId(id);
    try { localStorage.setItem(propKey, id); } catch { /* ignore */ }
  }

  const [addrId, setAddrId] = useState<string>(saved?.addrId || remembered || (addresses.length === 1 ? addresses[0].id : ""));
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

  // Properties can arrive after mount (profile hydration): fall back to the
  // remembered one, or the only one, once they load. Drop a deleted selection.
  useEffect(() => {
    if (addrId && !addresses.some((a) => a.id === addrId) && addresses.length > 0) { setAddrId(remembered || (addresses.length === 1 ? addresses[0].id : "")); return; }
    if (addrId) return;
    if (remembered) setAddrId(remembered);
    else if (addresses.length === 1) setAddrId(addresses[0].id);
  }, [addresses, addrId, remembered]);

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
        if (p.clearSlot) { setDate(""); setTime(""); }
        if (p.recurrence) { setRecurrence(p.recurrence); setDays(p.days ?? []); setHasEnd(false); setEndDate(""); }
        // a rebook sends "See available cleaners" straight to this cleaner's profile
        if (p.rebookCleanerId) sessionStorage.setItem("rebook-cleaner", p.rebookCleanerId);
        else sessionStorage.removeItem("rebook-cleaner");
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
  const phoneOk = validatePhone(userPhone).ok;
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
    if (guest && !guestCity) { setTownOpen(true); return; }
    // phone is mandatory before an actual BOOKING (a cleaner must be able to
    // reach the customer). But a no-property user is only browsing cleaners +
    // rates, so don't gate the browse path on phone — otherwise "Browse
    // cleaners & rates" just bounces them to Account and never opens the list.
    if (hasProperty && !phoneOk) { setPhoneDraft(userPhone); setPhoneErr(""); setPhoneOpen(true); return; }
    const draft = {
      addrId,
      addressNickname: addr?.nickname ?? "",
      address: addr?.address ?? "",
      city: guest ? guestCity : cityFromAddress(addr?.address ?? ""),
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
    const rebook = sessionStorage.getItem("rebook-cleaner");
    nav(rebook ? "/cleaner/" + rebook : "/cleaners");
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
  const missingLabel = propMissing ? t("Pick a property")
    : recurInvalid ? t("Pick the repeat days")
    : !date ? t("Pick a date")
    : !timeSet ? t("Pick a start time")
    : t("Pick how long");

  const [locOpen, setLocOpen] = useState(false);
  const [townOpen, setTownOpen] = useState(false);
  const [freqOpen, setFreqOpen] = useState(false);
  const whenRef = useRef<HTMLElement>(null);
  const durRef = useRef<HTMLElement>(null);
  const [flash, setFlash] = useState(-1);
  function goToMissing() {
    if (current < 0) return;
    if (current === 0) { setLocOpen(true); return; }
    if (current === 1) { setFreqOpen(true); return; }
    (current === 2 ? whenRef : durRef).current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(current);
    setTimeout(() => setFlash(-1), 900);
  }
  const durRowRef = useRef<HTMLDivElement>(null);
  const durFocus = durSet ? duration : estimate?.suggested;
  useEffect(() => {
    const row = durRowRef.current;
    const el = row?.querySelector<HTMLElement>(`[data-h="${durFocus}"]`);
    if (!row || !el) return;
    row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
  }, [durFocus]);
  const [durEdge, setDurEdge] = useState({ l: false, r: true });
  function syncDurEdge() {
    const row = durRowRef.current;
    if (!row) return;
    const l = row.scrollLeft > 4, r = row.scrollLeft + row.clientWidth < row.scrollWidth - 4;
    setDurEdge((p) => (p.l === l && p.r === r ? p : { l, r }));
    // only whole chips show; anything cut by an arrow gutter is hidden (gutters match .bk-durrow --fl/--fr)
    const box = row.getBoundingClientRect();
    const minX = box.left + (l ? 32 : 12) - 1, maxX = box.right - (r ? 32 : 12) + 1;
    row.querySelectorAll<HTMLElement>(".bk-chip").forEach((c) => {
      const cr = c.getBoundingClientRect();
      c.classList.toggle("cut", cr.left < minX || cr.right > maxX);
    });
  }
  useEffect(syncDurEdge);
  function nudgeDur(dir: number) {
    const row = durRowRef.current;
    row?.scrollBy({ left: dir * row.clientWidth * 0.6, behavior: "smooth" });
  }
  function pickTime(v: string) {
    setTime(v);
    if (!durSet) setTimeout(() => durRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  }

  // ---- date strip: every bookable week in one native horizontal scroller that
  // snaps to Mondays (same feel as the duration row); arrows scroll one week ----
  const weekStart = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
  const pageOf = (iso: string) => Math.min(MAX_PAGE, Math.max(0, Math.floor((new Date(iso + "T00:00:00").getTime() - weekStart.getTime()) / (7 * 86400000))));
  const [page, setPage] = useState(() => (saved?.date ? pageOf(saved.date) : 0));
  const stripRef = useRef<HTMLDivElement | null>(null);
  const pageW = (el: HTMLDivElement) => el.clientWidth + DAY_GAP;
  function scrollToPage(p: number, smooth = true) {
    const el = stripRef.current;
    if (!el) return;
    el.scrollTo({ left: Math.max(0, Math.min(MAX_PAGE, p)) * pageW(el), behavior: smooth ? "smooth" : "auto" });
  }
  function syncPage() {
    const el = stripRef.current;
    if (el) setPage(Math.max(0, Math.min(MAX_PAGE, Math.round(el.scrollLeft / pageW(el)))));
  }
  useLayoutEffect(() => { scrollToPage(page, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (date && pageOf(date) !== page) scrollToPage(pageOf(date));
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const stripDays = Array.from({ length: (MAX_PAGE + 1) * 7 }, (_, i) => {
    const d = new Date(weekStart); d.setDate(weekStart.getDate() + i);
    return d;
  });
  const gridLabel = (() => {
    const a = stripDays[page * 7], z = stripDays[page * 7 + 6];
    const yr = z.getFullYear() !== new Date().getFullYear() ? ` ${z.getFullYear()}` : "";
    if (a.getMonth() === z.getMonth()) return a.toLocaleDateString(LOCALE, { month: "long" }) + yr;
    return `${a.toLocaleDateString(LOCALE, { month: "short" })} – ${z.toLocaleDateString(LOCALE, { month: "short" })}${yr}`;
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

  const freqLabel = recurrence === "none" ? t("One-off")
    : `${recurrence === "weekly" ? t("Weekly") : t("Every two weeks")} · ${orderedDays.length ? orderedDays.map((d) => WD_SHORT[d]).join(", ") : t("pick days")}`;
  const sheetHost = document.querySelector(".phone") ?? document.body;
  const LocIcon = addr?.propertyType === "house" ? House : addr ? Building2 : MapPin;
  const buddyMood: MascotMood = canSubmit ? "happy" : doneCount >= 2 ? "wave" : "idle";

  return (
    <div className="pad">
      <header className="bk-head">
        <h1 className="h1">{t("Book a cleaner")}</h1>
      </header>

      <section ref={whenRef} className={"bcard" + (flash === 2 ? " bcard--flash" : "")}>
        {guest ? (
          <button type="button" data-tour="add-property"
            className={"bk-where bk-where--guest" + (guestCity ? "" : " bk-where--empty bk-where--todo")}
            onClick={() => setTownOpen(true)}>
            <span className="bk-loc__ic"><LocIcon size={17} strokeWidth={2} /></span>
            <span className="bk-loc__txt">
              <small>{t("Cleaning at")}</small>
              <b><span>{guestCity ? t(guestCity) : t("Choose your town")}</span></b>
            </span>
            <span className="bk-where__chg">
              {guestCity ? <>{t("Change")} <ChevronDown size={14} strokeWidth={2.6} /></> : <MapPinPlus size={18} strokeWidth={2.2} />}
            </span>
          </button>
        ) : (
          <button type="button" data-tour="add-property"
            className={"bk-where" + (addr ? "" : " bk-where--empty") + (hasProperty ? "" : " bk-where--todo")}
            onClick={() => (hasProperty ? setLocOpen(true) : setPropOpen(true))}>
            <span className="bk-loc__ic"><LocIcon size={17} strokeWidth={2} /></span>
            <span className="bk-loc__txt">
              <small>{t("Cleaning at")}</small>
              <b><span>{addr?.nickname ?? (hasProperty ? t("Pick a property") : t("Add a property"))}</span></b>
            </span>
            <span className="bk-where__chg">
              {hasProperty ? <>{t("Change")} <ChevronDown size={14} strokeWidth={2.6} /></> : <HousePlus size={18} strokeWidth={2.2} />}
            </span>
          </button>
        )}
        <div className="bk-sep" role="presentation" />
        <div className="bk-cal">
          <div className="bk-cal__nav">
            <button type="button" className={"bk-freq" + (recurrence !== "none" ? " on" : "") + (recurInvalid ? " warn" : "")} onClick={() => setFreqOpen(true)}>
              <Repeat size={13} strokeWidth={2.4} />
              <span>{freqLabel}</span>
              <ChevronDown size={14} strokeWidth={2.4} />
            </button>
            <span className="bk-cal__lbl">{gridLabel}</span>
          </div>
          <div className={"bk-calwrap" + (page > 0 ? " l" : "") + (page < MAX_PAGE ? " r" : "")}>
          <div className="bk-cal__grid bk-cal__grid--hd">
            {WEEKDAYS.map((w) => <span key={w} className="bk-cal__wd">{WD_SHORT[w]}</span>)}
          </div>
          <div className="bk-cal__strip" ref={stripRef} onScroll={syncPage} data-noswipe>
            {stripDays.map((d) => {
              const iso = toISO(d);
              const past = iso < todayISO;
              const on = iso === date;
              const first = d.getDate() === 1;
              return (
                <button key={iso} type="button" disabled={past || !dayAllowed(d)} aria-pressed={on}
                  aria-label={d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}
                  className={"bk-day" + (on ? " on" : "") + (iso === todayISO ? " today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " wknd" : "")}
                  onClick={() => setDate(iso)}>
                  <span className="bk-day__n">{d.getDate()}</span>
                  <span className="bk-day__mo">{iso === todayISO ? t("Today") : first ? d.toLocaleDateString(LOCALE, { month: "short" }) : ""}</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="bk-durnudge bk-durnudge--l" aria-label={t("Previous week")} disabled={page === 0} onClick={() => scrollToPage(page - 1)}>
            <ChevronLeft size={18} strokeWidth={2.8} />
          </button>
          <button type="button" className="bk-durnudge bk-durnudge--r" aria-label={t("Next week")} disabled={page >= MAX_PAGE} onClick={() => scrollToPage(page + 1)}>
            <ChevronRight size={18} strokeWidth={2.8} />
          </button>
          </div>
        </div>

        {firstOpen < 0 ? (
          <div className="note" style={{ marginTop: 10 }}>{t("No start times left today. Pick another day.")}</div>
        ) : (
          <>
            <div className="bk-tgroups" role="tablist" aria-label={t("Start time")}>
              {TIME_GROUPS.map((g, i) => (
                <button key={g.label} type="button" role="tab" aria-selected={gi === i} disabled={!groupSlots[i].length}
                  className={"bk-tgroup" + (gi === i ? " on" : "") + (time && groupOf(time) === i ? " has" : "")}
                  onClick={() => setTGroup(i)}>
                  <g.Icon size={14} strokeWidth={2} /> {g.label}
                </button>
              ))}
            </div>
            <div className="bk-chips bk-chips--4">
              {groupSlots[gi].map((s) => (
                <button key={s} type="button" aria-pressed={s === time} className={"bk-chip" + (s === time ? " on" : "")} onClick={() => pickTime(s)}>
                  {s}
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <section ref={durRef} className={"bcard" + (flash === 3 ? " bcard--flash" : "")}>
        <div className="bcard__head">
          <b>{t("How long")}</b>
          {timeSet && durSet
            ? <span className="bcard__val">{time} <ArrowRight size={12} strokeWidth={2.6} /> {ends}</span>
            : null}
        </div>
        <div className={"bk-durwrap" + (durEdge.l ? " l" : "") + (durEdge.r ? " r" : "")} data-noswipe>
          <div ref={durRowRef} className="bk-durrow" onScroll={syncDurEdge}>
            {durOptions.map((h) => {
              const sug = estimate?.suggested === h;
              return (
                <button key={h} type="button" data-h={h} aria-pressed={h === duration}
                  className={"bk-chip bk-chip--dur" + (h === duration ? " on" : "") + (sug ? " sug" : "")}
                  onClick={() => setDuration(h)}>
                  {sug && <span className="bk-chip__tag">{t("Best fit")}</span>}
                  {t("{h}h", { h })}
                </button>
              );
            })}
          </div>
          <button type="button" className="bk-durnudge bk-durnudge--l" tabIndex={-1} aria-hidden onClick={() => nudgeDur(-1)}>
            <ChevronLeft size={18} strokeWidth={2.8} />
          </button>
          <button type="button" className="bk-durnudge bk-durnudge--r" tabIndex={-1} aria-hidden onClick={() => nudgeDur(1)}>
            <ChevronRight size={18} strokeWidth={2.8} />
          </button>
        </div>
      </section>

      {hasProperty && !incomplete && !phoneOk && (
        <div className="note amber" style={{ marginTop: 12 }}>
          {t("Add your phone number before booking:")} <button className="linklike" style={{ padding: 0 }} onClick={() => { setPhoneDraft(userPhone); setPhoneErr(""); setPhoneOpen(true); }}>{t("add it now")}</button>.
        </div>
      )}

      <div className="booksum">
        <button className={"btn booksum__go" + (canSubmit ? "" : " booksum__todo")} onClick={canSubmit ? findCleaners : goToMissing}>
          <span key={doneCount} className={"bk-buddy" + (doneCount > 1 ? " bk-buddy--pop" : "")} aria-hidden>
            <Mascot mood={buddyMood} size={50} shadow={false} look={canSubmit ? undefined : { x: 0.8, y: 0.2 }} />
          </span>
          <span className="booksum__lbl">
            {canSubmit
              ? (hasProperty ? t("See available cleaners") : t("Browse cleaners & rates"))
              : t("Next: {step}", { step: missingLabel.toLowerCase() })}
          </span>
          {canSubmit
            ? <ArrowRight size={18} strokeWidth={2.4} className="booksum__end" />
            : <span className="booksum__end booksum__cnt" aria-label={t("{n} of 4 steps done", { n: doneCount })}>{doneCount}/4</span>}
        </button>
      </div>

      {propOpen && <PropertySheet portal editing={null} onClose={() => setPropOpen(false)} onSaved={(a) => pickAddr(a.id)} />}

      {locOpen && createPortal(
        <div className="modal__backdrop" onClick={() => setLocOpen(false)}>
          <div className="modal bk-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 10 }}>
              <b style={{ fontSize: 16 }}>{t("Where should we clean?")}</b>
              <button className="iconbtn" onClick={() => setLocOpen(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="bk-plist">
              {addresses.map((a) => {
                const Icon = a.propertyType === "house" ? House : Building2;
                const on = a.id === addrId;
                return (
                  <button key={a.id} type="button" className={"bk-prow" + (on ? " on" : "")} aria-pressed={on}
                    onClick={() => { pickAddr(a.id); setLocOpen(false); }}>
                    <span className="bk-prop__ic"><Icon size={15} strokeWidth={1.9} /></span>
                    <span className="bk-prow__txt">
                      <b>{a.nickname}</b>
                      <span>{t("{beds} bed · {baths} bath", { beds: a.bedrooms, baths: a.bathrooms })}{a.address ? ` · ${a.address}` : ""}</span>
                    </span>
                    {on && <Check size={18} strokeWidth={2.6} className="bk-prow__ok" />}
                  </button>
                );
              })}
              <button type="button" className="bk-prow bk-prow--add" onClick={() => { setLocOpen(false); setPropOpen(true); }}>
                <span className="bk-prop__ic"><Plus size={15} strokeWidth={2} /></span>
                <span className="bk-prow__txt"><b>{t("Add property")}</b></span>
              </button>
            </div>
          </div>
        </div>,
        sheetHost,
      )}

      {townOpen && createPortal(
        <div className="modal__backdrop" onClick={() => setTownOpen(false)}>
          <div className="modal bk-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 10 }}>
              <b style={{ fontSize: 16 }}>{t("Where do you need cleaning?")}</b>
              <button className="iconbtn" onClick={() => setTownOpen(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="citychips">
              {CY_CITIES.map((c) => (
                <button key={c} type="button" className={"citychip" + (guestCity === c ? " active" : "")} aria-pressed={guestCity === c}
                  onClick={() => { setGuestCity(c); setTownOpen(false); }}>
                  {t(c)}
                </button>
              ))}
            </div>
          </div>
        </div>,
        sheetHost,
      )}

      {freqOpen && createPortal(
        <div className="modal__backdrop" onClick={() => setFreqOpen(false)}>
          <div className="modal bk-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 10 }}>
              <b style={{ fontSize: 16 }}>{t("How often")}</b>
              <button className="iconbtn" onClick={() => setFreqOpen(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="seg">
              <button className={recurrence === "none" ? "active" : ""} onClick={() => { setRecurrence("none"); setFreqOpen(false); }}>{t("One-off")}</button>
              <button className={recurrence === "weekly" ? "active" : ""} onClick={() => setRecurrence("weekly")}>{t("Weekly")}</button>
              <button className={recurrence === "biweekly" ? "active" : ""} onClick={() => setRecurrence("biweekly")}>{t("Every two weeks")}</button>
            </div>
            {recurrence !== "none" && (
              <>
                <div className="bstep__lbl">{t("Repeats on (pick one or more)")}</div>
                <div className="daypick">
                  {WEEKDAYS.map((d) => (
                    <button key={d} className={"daypick__chip" + (d === "Sat" || d === "Sun" ? " wknd" : "") + (days.includes(d) ? " active" : "")}
                      onClick={() => toggleDay(d)}>
                      {WD_SHORT[d]}
                    </button>
                  ))}
                </div>
                <div className="bstep__lbl">{t("Ends")}</div>
                <div className="seg">
                  <button className={!hasEnd ? "active" : ""} onClick={() => setHasEnd(false)}>{t("Never")}</button>
                  <button className={hasEnd ? "active" : ""} onClick={() => setHasEnd(true)}>{t("On a date")}</button>
                </div>
                {hasEnd && (
                  <div style={{ marginTop: 8 }}>
                    <DatePicker value={endDate || date} onChange={setEndDate} allowedDays={days} />
                  </div>
                )}
                <div style={{ height: 16 }} />
                <button className="btn" disabled={recurInvalid} onClick={() => setFreqOpen(false)}>{t("Done")}</button>
              </>
            )}
          </div>
        </div>,
        sheetHost,
      )}

      {phoneOpen && createPortal(
        <div className="modal__backdrop center" onClick={() => setPhoneOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 6 }}>
              <b style={{ fontSize: 16 }}>{t("Your phone number")}</b>
              <button className="iconbtn" onClick={() => setPhoneOpen(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <p className="tiny muted" style={{ margin: "0 0 12px" }}>{t("Your cleaner uses it to reach you on the day.")}</p>
            <PhoneInput value={phoneDraft} onChange={(v) => { setPhoneDraft(v); setPhoneErr(""); }}
              country={phoneCc} onCountry={(c) => { setPhoneCc(c); setPhoneErr(""); }} autoFocus bad={!!phoneErr} />
            {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
            <div style={{ height: 14 }} />
            <button className="btn" disabled={!phoneDraft.trim()}
              onClick={() => {
                const v = validatePhone(phoneDraft, phoneCc);
                if (!v.ok) { setPhoneErr(phoneError(phoneDraft, phoneCc)); return; }
                setUserPhone(v.e164); setPhoneOpen(false);
              }}>{t("Save")}</button>
          </div>
        </div>,
        sheetHost,
      )}
    </div>
  );
}

