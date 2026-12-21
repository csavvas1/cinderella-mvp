import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Clock, MapPin, MessageCircle, Pencil, Plus, Repeat, Star, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useStore } from "../../context/AppStore";
import { CLEANERS, isCleanerFree, estimateCleaningHours, isWeekend } from "../../data/cleaners";
import TimeSelect from "../../components/TimeSelect";
import PaymentPicker from "../../components/PaymentPicker";
import PropertyPicker from "../../components/PropertyPicker";
import DatePicker from "../../components/DatePicker";
import Dropdown from "../../components/Dropdown";
import CameraCapture, { type CapturedPhoto } from "../../components/CameraCapture";
import LinkedCalendar from "../../components/LinkedCalendar";
import DispatchCleanerPicker from "../../components/DispatchCleanerPicker";
import Mascot, { PageHeader } from "../../components/Mascot";
import RiveMascot from "../../components/RiveMascot";
import { priceJob, monetisationEnabled, customerMonthHours } from "../../data/platform";
import type { Booking, Review, ListingPlatform, ExternalBooking, PropertyAddress, Recurrence } from "../../types";
import { t, tn, LOCALE, fmtDate } from "../../lib/i18n";
import { sendEmailToUser } from "../../lib/notify";
import { feel } from "../../lib/feel";

const PLATFORMS: { v: ListingPlatform; t: string }[] = [
  { v: "airbnb", t: "Airbnb" },
  { v: "booking", t: "Booking.com" },
];

const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const platformLabel = (p: ListingPlatform) => PLATFORMS.find((x) => x.v === p)?.t ?? t("Listing");

// "2026-07-11" -> "Fri 11"
const fmtDayShort = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString(LOCALE, { weekday: "short", day: "numeric" });

// distinct colors assigned per connected listing (stable by connect order)
const LISTING_COLORS = ["#0e7c7b", "#c2462b", "#d99a1e", "#3d5a6c", "#2bb3a8", "#7a8b94"];

type PropertySummary = {
  addrId?: string; color: string; nick: string; platforms: ListingPlatform[];
  nextCheckout?: string; nextCheckoutId?: string; nextCheckin?: string; cover?: Booking;
};

function statusLabel(s: string) {
  return s === "confirmed" ? t("Confirmed")
    : s === "awaiting" ? t("Awaiting")
    : s === "completed" ? t("Completed")
    : s === "upcoming" ? t("Confirmed")
    : s;
}
function statusBadge(s: string) {
  return s === "completed" ? "green"
    : s === "awaiting" ? "amber"
    : "indigo";
}

export default function Bookings() {
  const { bookings, addresses, cancelBooking, addReview, updateBooking, updateSeries, cancelSeries,
    externalBookings, connectedListings, notify, openAccount, dismissBooking, addManualStay, removeExternalBooking,
    setBookingLate, assignDispatchCleaner, jobs, createThread, ensureThread, myUid, userName,
    cleaners: realCleaners, accountOpen, supportOpen, guest, requireAccount,
    } = useStore();
  const [manualOpen, setManualOpen] = useState(false);
  const [editManual, setEditManual] = useState<import("../../types").ExternalBooking | null>(null);
  // owner-pick fallback for a checkout with no free favourite cleaner
  const [pickForBooking, setPickForBooking] = useState<string | null>(null);
  const nav = useNavigate();
  // Linked (channel-manager reservations) vs Unlinked (cleaning) calendar. Unlocks
  // once at least one property is connected to a channel. Toggle shows when both exist.
  // Reservations calendar only when a property is linked via the channel manager API.
  const hasLinked = connectedListings.some((l) => l.billingActive && l.beds24PropertyId);
  const [calMode, setCalMode] = useState<"linked" | "unlinked">(hasLinked ? "linked" : "unlinked");
  const [reviewFor, setReviewFor] = useState<Booking | null>(null);
  const [editFor, setEditFor] = useState<Booking | null>(null);
  const [refundFor, setRefundFor] = useState<Booking | null>(null);
  const [tipFor, setTipFor] = useState<Booking | null>(null);
  const [seriesFor, setSeriesFor] = useState<string | null>(null);
  const [propFilter, setPropFilter] = useState("all");
  const [cancelTicket, setCancelTicket] = useState<Booking | null>(null);

  // "Sparkling!" pop-up: once per booking, newest completed + unrated cleaning
  // from the last 7 days, only on Book/Calendar and never over another sheet.
  const { pathname } = useLocation();
  const [sparkle, setSparkle] = useState<Booking | null>(null);
  useEffect(() => {
    if (sparkle || (pathname !== "/book" && pathname !== "/bookings")) return;
    const cutoff = localISO(new Date(Date.now() - 7 * 864e5));
    const eligible = bookings
      .filter((x) => x.status === "completed" && !x.rating && !x.dismissedByCustomer && x.date >= cutoff)
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const latest = eligible[0];
    if (!latest || localStorage.getItem("sparkle-seen:" + latest.id)) return;
    const tryOpen = () => {
      if (accountOpen || supportOpen || reviewFor || editFor || refundFor || tipFor || seriesFor
        || cancelTicket || manualOpen || editManual || pickForBooking) return false;
      if (new URLSearchParams(window.location.search).has("review")) return false;
      if (document.querySelector(".modal__backdrop, .tour")) return false;
      for (const x of eligible) localStorage.setItem("sparkle-seen:" + x.id, "1");
      setSparkle(latest);
      return true;
    };
    if (tryOpen()) return;
    const id = setInterval(() => { if (tryOpen()) clearInterval(id); }, 800);
    return () => clearInterval(id);
  }, [pathname, bookings, sparkle, accountOpen, supportOpen, reviewFor, editFor, refundFor, tipFor, seriesFor,
    cancelTicket, manualOpen, editManual, pickForBooking]);

  // Deep-link from a review-reminder email: ?review=<bookingId> jumps to that
  // booking's day AND opens the review sheet. Retries until bookings load, then
  // strips the param so a refresh is clean.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const rid = sp.get("review");
    if (!rid) return;
    const bk = bookings.find((b) => b.id === rid);
    if (!bk) return; // bookings not loaded yet — effect reruns when they are
    sessionStorage.setItem("focus-booking", rid); // calendar jumps to its day
    setReviewFor(bk);
    sp.delete("review");
    const clean = window.location.pathname + (sp.toString() ? `?${sp}` : "") + window.location.hash;
    window.history.replaceState({}, "", clean);
  }, [bookings]);

  // color + nickname per PROPERTY (asset). Two listings on one home share color.
  const propMeta = useMemo(() => {
    // stable color per distinct property, keyed by first-seen order
    const colorByAddr: Record<string, string> = {};
    const order: string[] = [];
    connectedListings.forEach((l) => {
      const key = l.addressId ?? "unlinked";
      if (!(key in colorByAddr)) { colorByAddr[key] = LISTING_COLORS[order.length % LISTING_COLORS.length]; order.push(key); }
    });
    const nickByAddr = (addrId: string | undefined) =>
      addresses.find((a) => a.id === addrId)?.nickname ?? t("Unlinked listing");
    return { colorByAddr, nickByAddr };
  }, [connectedListings, addresses]);
  // guest-stay color resolves via the stay's listing → its property
  const colorForListing = (listingId: string) => {
    const l = connectedListings.find((x) => x.id === listingId);
    return propMeta.colorByAddr[l?.addressId ?? "unlinked"];
  };
  // color + nickname for a guest stay by its property (used in day panel cards)
  const propForAddr = (addrId: string | undefined) => ({
    color: propMeta.colorByAddr[addrId ?? "unlinked"],
    nick: propMeta.nickByAddr(addrId),
  });
  // distinct properties for legend (one swatch per asset, not per listing).
  // Skip listings whose property no longer exists (orphaned) so no "unlinked".
  const legendProps = useMemo(() => {
    const validIds = new Set(addresses.map((a) => a.id));
    const seen = new Set<string>();
    const out: { color: string; nick: string }[] = [];
    connectedListings.forEach((l) => {
      if (!l.addressId || !validIds.has(l.addressId)) return;
      if (seen.has(l.addressId)) return;
      seen.add(l.addressId);
      out.push({ color: propMeta.colorByAddr[l.addressId], nick: propMeta.nickByAddr(l.addressId) });
    });
    return out;
  }, [connectedListings, addresses, propMeta]);

  // Per-property summary for the default (no day selected) panel: next checkout,
  // next check-in, and whether a cleaning already covers that checkout.
  const propertySummaries = useMemo(() => {
    const todayISO = localISO();
    const validIds = new Set(addresses.map((a) => a.id));
    const byAddr: Record<string, { addrId?: string; color: string; nick: string; platforms: ListingPlatform[] }> = {};
    connectedListings.forEach((l) => {
      if (!l.addressId || !validIds.has(l.addressId)) return; // skip orphaned
      const key = l.addressId;
      const e = (byAddr[key] ??= { addrId: l.addressId, color: propMeta.colorByAddr[key], nick: propMeta.nickByAddr(l.addressId), platforms: [] });
      if (!e.platforms.includes(l.platform)) e.platforms.push(l.platform);
    });
    return Object.values(byAddr).map((p) => {
      const stays = externalBookings.filter((b) => (b.addressId ?? "unlinked") === (p.addrId ?? "unlinked"));
      const nextStay = stays.filter((s) => s.checkOut >= todayISO).sort((a, b) => a.checkOut.localeCompare(b.checkOut))[0];
      const nextCheckout = nextStay?.checkOut;
      const nextCheckoutId = nextStay?.id;
      const nextCheckin = stays.filter((s) => s.checkIn >= todayISO).map((s) => s.checkIn).sort()[0];
      // cleaning covering the checkout = a live booking for this property on that date
      const cover = nextCheckout
        ? bookings.find((b) => b.status !== "cancelled" && b.status !== "declined" && b.addressNickname === p.nick && b.date === nextCheckout)
        : undefined;
      return { ...p, nextCheckout, nextCheckoutId, nextCheckin, cover };
    });
  }, [connectedListings, externalBookings, bookings, addresses, propMeta]);

  // active = not cancelled/declined AND the property still exists. Deleting a
  // property removes its bookings (incl. completed history) from the calendar.
  const liveNicknames = new Set(addresses.map((a) => a.nickname));
  const visible = bookings.filter(
    (b) => b.status !== "cancelled" && b.status !== "declined" && liveNicknames.has(b.addressNickname)
  );

  // Cleaner-driven cancellations / declines the customer hasn't cleared yet —
  // surfaced as crossed-out rows (mirror of the agent's cancelled Jobs) so the
  // customer can't miss that a cleaner dropped their booking. Newest first.
  const cancelledList = bookings
    .filter((b) =>
      !b.dismissedByCustomer &&
      ((b.status === "cancelled" && b.cancelledBy === "cleaner") || b.status === "declined"))
    .sort((a, b) => (b.cancelledAt ?? 0) - (a.cancelledAt ?? 0));

  // group active recurring bookings into series (one row each)
  const seriesList = useMemo(() => {
    const map: Record<string, Booking[]> = {};
    visible.forEach((b) => { if (b.seriesId) (map[b.seriesId] ??= []).push(b); });
    return Object.entries(map).map(([sid, bs]) => ({
      seriesId: sid,
      sample: bs.slice().sort((a, b) => a.date.localeCompare(b.date))[0],
      count: bs.filter((b) => b.status !== "completed").length,
    }));
  }, [bookings]);

  const seriesBooking = seriesFor ? visible.find((b) => b.seriesId === seriesFor) : null;

  // property filter (multi-property customers); falls back to "all" if the
  // chosen property was deleted
  const activeProp = propFilter !== "all" && liveNicknames.has(propFilter) ? propFilter : "all";
  const byProp = (b: Booking) => activeProp === "all" || b.addressNickname === activeProp;
  const showLinked = hasLinked && (calMode === "linked" || visible.length === 0);

  // Prefill the Book form for a guest checkout (property + date + suggested time
  // + duration), then land on Book so the host can still change the time before
  // picking a cleaner.
  function bookTurnaround(addressId: string | undefined, date: string, externalBookingId?: string) {
    const prop = addresses.find((a) => a.id === addressId);
    if (!prop) { openAccount(); return; }
    const est = estimateCleaningHours(prop);
    sessionStorage.setItem("book-preset", JSON.stringify({
      addrId: prop.id, date, time: "11:00", duration: est.suggested, externalBookingId,
    }));
    nav("/book");
  }

  // Rebook a cancelled booking: reuse its exact date/time/duration + property,
  // then land on Book so the customer picks a DIFFERENT cleaner.
  function rebookCancelled(b: Booking) {
    const prop = addresses.find((a) => a.nickname === b.addressNickname);
    sessionStorage.setItem("book-preset", JSON.stringify({
      addrId: prop?.id, date: b.date, time: b.time, duration: b.durationHours,
      // when the replacement booking is placed, dismiss this cancelled one so it
      // drops off the cancelled view (a new booking replaced it).
      replacesBookingId: b.id,
    }));
    nav("/book");
  }

  // Persist a review and tell the cleaner. Shared by the review modal and the
  // Sparkling pop-up so both write through the same path.
  function saveReview(b: Booking, rating: number, text: string) {
    if (bookings.find((x) => x.id === b.id)?.rating) return;
    const r: Review = {
      // author = the reviewer's real account name (was hardcoded
      // "Savvas (you)" which mislabelled every review). id must be a real
      // UUID or the Postgres insert (id uuid) silently fails and the
      // review never persists for the agent to see.
      id: crypto.randomUUID(), author: (userName || "Customer").trim(), rating, text,
      date: localISO(),
    };
    addReview(b.cleanerId, r);
    updateBooking(b.id, { rating, reviewText: text });
    notify({
      audience: "agent", kind: "review_new", jobId: b.jobId,
      title: "New review", body: `You got a ${rating}-star review for ${b.addressNickname} (${fmtDate(b.date, false, "en-GB")}).`,
    });
    // branded email to the cleaner that a review was left
    const revJob = b.jobId ? jobs.find((j) => j.id === b.jobId) : undefined;
    if (revJob?.cleanerUid && revJob.cleanerUid !== myUid)
      void sendEmailToUser(revJob.cleanerUid, revJob.id, {
        subject: `New ${rating}-star review for ${b.addressNickname}`,
        heading: `You received a ${rating}-star review`,
        intro: rating >= 4
          ? `Great work. Your customer rated the cleaning at ${b.addressNickname} ${rating} out of 5. Strong reviews move you up in search results.`
          : `Your customer rated the cleaning at ${b.addressNickname} ${rating} out of 5. Take a look at their feedback, it helps you keep improving.`,
        rows: [
          { label: "Property", value: b.addressNickname },
          { label: "Date", value: fmtDate(b.date, true, "en-GB") },
          { label: "Rating", value: `${rating} / 5` },
          ...(text ? [{ label: "Comment", value: text }] : []),
        ],
        cta: { label: "Open the job", url: `${window.location.origin}/agent/job/${revJob.id}` },
      });
  }

  // Book the same cleaner again: property + 4h (+ recurrence on the cleaning's
  // weekday) prefilled on Book with the day and time empty. "See available
  // cleaners" then opens this cleaner's profile directly.
  function rebookCleaner(b: Booking, recurrence: Recurrence) {
    const prop = addresses.find((a) => a.id === b.addressId) ?? addresses.find((a) => a.nickname === b.addressNickname);
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(b.date + "T00:00:00").getDay()];
    sessionStorage.setItem("book-preset", JSON.stringify({
      addrId: prop?.id, duration: 4, clearSlot: true, recurrence,
      days: recurrence === "none" ? [] : [weekday],
      rebookCleanerId: realCleaners.some((c) => c.id === b.cleanerId) ? b.cleanerId : undefined,
    }));
    nav("/book");
  }

  return (
    <div className="pad">
      <PageHeader title={t("Calendar")} scene="calendar" />
      {(manualOpen || editManual) && (
        <ManualStayModal
          addresses={addresses}
          initial={editManual}
          onClose={() => { setManualOpen(false); setEditManual(null); }}
          onSave={(s) => {
            if (editManual) removeExternalBooking(editManual.id);
            addManualStay(s);
            setManualOpen(false); setEditManual(null);
          }}
        />
      )}
      {guest && (
        <div className="propchips" data-noswipe>
          <button className="propchip active">{t("All")}</button>
          <button className="propchip propchip--add" onClick={() => requireAccount("addHome")}>
            <Plus size={13} strokeWidth={2.4} />{t("Your home")}
          </button>
        </div>
      )}
      {!guest && !showLinked && addresses.length > 1 && (
        <div className="propchips" data-noswipe>
          {[{ key: "all", label: t("All") }, ...addresses.map((a) => ({ key: a.nickname, label: a.nickname }))].map((c) => (
            <button key={c.key} className={"propchip" + (activeProp === c.key ? " active" : "")} onClick={() => setPropFilter(c.key)}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      {!showLinked && seriesList.some((s) => byProp(s.sample)) && (
        <>
          <div className="label" style={{ marginTop: 4 }}>{t("Recurring schedules")}</div>
          <div className="serieslist">
            {seriesList.filter((s) => byProp(s.sample)).map((s) => (
              <button key={s.seriesId} className="daycard daycard--up seriescard" onClick={() => setSeriesFor(s.seriesId)}>
                <div className="daycard__main">
                  <div className="daycard__body">
                    <div className="daycard__top">
                      {s.sample.cleanerPhoto
                        ? <img className="daycard__av" src={s.sample.cleanerPhoto} alt="" />
                        : <span className="daycard__av">{(s.sample.cleanerName || "C").trim().charAt(0).toUpperCase()}</span>}
                      <b className="daycard__name">{s.sample.cleanerName}</b>
                      <span className="badge indigo">{s.sample.recurrence === "biweekly" ? t("Every 2 wks") : t("Weekly")}</span>
                    </div>
                    <div className="daycard__meta"><MapPin size={14} /><span>{s.sample.addressNickname}</span></div>
                    <div className="daycard__meta"><Repeat size={14} /><span>{(s.sample.recurDays || []).map((d) => t(d)).join(", ")}</span></div>
                    <div className="daycard__meta"><Clock size={14} /><span>{s.sample.time}–{endTime(s.sample.time, s.sample.durationHours)} · {t("{n}h", { n: s.sample.durationHours })}</span></div>
                  </div>
                  <span className="seriescard__manage">{t("Manage")}<ChevronRight size={14} /></span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {(() => {
        return (
          <>
            {/* toggle (own row, fixed size) */}
            {hasLinked && visible.length > 0 && (
              <div className="segmini segmini--full" style={{ marginBottom: 10 }}>
                <button className={calMode === "linked" ? "active" : ""} onClick={() => setCalMode("linked")}>{t("Reservations")}</button>
                <button className={calMode === "unlinked" ? "active" : ""} onClick={() => setCalMode("unlinked")}>{t("Cleanings")}</button>
              </div>
            )}
            {/* manual-booking button below the toggle (Pro only) */}
            {showLinked && (
              <button className="btn sm secondary" style={{ marginBottom: 12 }} onClick={() => setManualOpen(true)}>{t("+ Add booking manually")}</button>
            )}

            {showLinked ? (
              <LinkedCalendar
                extra={externalBookings}
                addresses={addresses}
                listings={connectedListings}
                onRemove={(id) => removeExternalBooking(id)}
                onEditDates={(id) => { const b = externalBookings.find((x) => x.id === id); if (b) setEditManual(b); }}
                onSetLate={(id, late, hours) => setBookingLate(id, late, hours)}
                onPickCleaner={(id) => setPickForBooking(id)}
              />
            ) : (
              <CalendarView
                bookings={visible.filter(byProp)}
                cancelledBookings={cancelledList.filter(byProp)}
                onBook={() => nav("/book")}
                onEdit={(b) => setEditFor(b)}
                onMessage={async (b) => {
                  // resolve the booking's real agent via its linked job. Match ONLY
                  // a job where I am the customer and the cleaner is a different
                  // real account — avoids picking a job where I'm the cleaner
                  // (which would build a self-thread).
                  const job = jobs.find((j) =>
                    (j.id === b.jobId || j.bookingId === b.id) &&
                    j.customerUid === myUid &&
                    !!j.cleanerUid && j.cleanerUid !== myUid);
                  // no linked job loaded yet: a real cleaner's id IS their uid
                  const cleanerUid = job?.cleanerUid
                    ?? (realCleaners.some((c) => c.id === b.cleanerId) ? b.cleanerId : undefined);
                  if (myUid && cleanerUid && cleanerUid !== myUid) {
                    const tid = await createThread(myUid, cleanerUid, job?.id ?? b.jobId, `Cleaning · ${fmtDate(b.date, true, "en-GB")}`);
                    if (tid) { nav("/messages?thread=" + tid); return; }
                  }
                  // demo cleaner: open (or start) the local per-cleaner thread
                  const tid = ensureThread({
                    id: "tc_" + b.cleanerId, kind: "cleaner", guest: b.cleanerName, cleanerId: b.cleanerId,
                    property: b.addressNickname, platform: "other",
                    subject: "About your cleaning", dateRange: "", lastAt: Date.now(), unread: false,
                  });
                  nav("/messages?thread=" + tid);
                }}
                onReview={(b) => setReviewFor(b)}
                onRebook={(b) => rebookCleaner(b, "none")}
                onRefund={(b) => setRefundFor(b)}
                onTip={(b) => setTipFor(b)}
                onAddForDay={(date) => {
                  sessionStorage.setItem("book-preset", JSON.stringify({ date }));
                  nav("/book");
                }}
              />
            )}
          </>
        );
      })()}

      {cancelledList.length > 0 && (
        <>
          <div className="label" style={{ marginTop: 16, color: "var(--red)" }}>
            {cancelledList.length === 1 ? t("Cancelled booking") : t("Cancelled bookings")}
          </div>
          {cancelledList.map((b) => {
            const bookingDate = new Date(b.date + "T00:00:00")
              .toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
            const cancelledStamp = b.cancelledAt
              ? t("{date} at {time}", {
                date: new Date(b.cancelledAt).toLocaleDateString(LOCALE, { day: "numeric", month: "short" }),
                time: new Date(b.cancelledAt).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }),
              })
              : null;
            return (
              <div key={b.id} className="jobrow jobrow--cancelled" style={{ cursor: "pointer" }}
                onClick={() => setCancelTicket(b)}>
                <div className="jobrow__main">
                  <div className="jobrow__name">{b.cleanerName}</div>
                  <div className="jobrow__bookingwhen">{bookingDate} · {b.time} · {t("{n}h", { n: b.durationHours })}</div>
                  <div className="tiny muted">{b.addressNickname}</div>
                  {cancelledStamp && (
                    <div className="jobrow__cancelmeta">{cancelledStamp}</div>
                  )}
                </div>
                <div className="jobrow__cancel">
                  <span className="badge red">{b.status === "declined" ? t("Declined") : t("Cancelled")}</span>
                  <button
                    className="jobrow__dismiss"
                    aria-label={t("Remove cancelled booking")}
                    title={t("Remove from list")}
                    onClick={(e) => { e.stopPropagation(); dismissBooking(b.id); }}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {sparkle && (
        <SparklingPopup
          booking={sparkle}
          onRate={(n) => saveReview(sparkle, n, "")}
          onLowRate={(n) => { const b = sparkle; setSparkle(null); setReviewFor({ ...b, rating: n }); }}
          onRebook={() => { const b = sparkle; setSparkle(null); rebookCleaner(b, "none"); }}
          onClose={() => setSparkle(null)}
        />
      )}

      {reviewFor && (
        <ReviewModal
          booking={reviewFor}
          onClose={() => setReviewFor(null)}
          // do not close here: the modal shows its own thank-you step
          onSubmit={(rating, text) => saveReview(reviewFor, rating, text)}
          onRebook={(rec) => { const b = reviewFor; setReviewFor(null); rebookCleaner(b, rec); }}
        />
      )}

      {editFor && (
        <EditModal
          booking={editFor}
          onClose={() => setEditFor(null)}
          onSave={(patch) => {
            // updateBooking alerts the agent itself when the schedule/cleaner changes
            updateBooking(editFor.id, patch);
            setEditFor(null);
          }}
        />
      )}

      {tipFor && (
        <TipModal
          booking={tipFor}
          onClose={() => setTipFor(null)}
          onSubmit={(amt) => {
            updateBooking(tipFor.id, { tip: amt });
            notify({
              audience: "agent", kind: "tip_new", jobId: tipFor.jobId,
              title: "You got a tip", body: `A customer tipped you €${amt} for ${tipFor.addressNickname}.`,
            });
            setTipFor(null);
          }}
        />
      )}

      {refundFor && (
        <RefundModal
          booking={refundFor}
          onClose={() => setRefundFor(null)}
          onSubmit={(reason, note, photos) => {
            updateBooking(refundFor.id, {
              refund: { status: "pending", reason, note, hasPhoto: photos.length > 0, photos, date: localISO() },
            });
            notify({
              audience: "agent", kind: "refund_requested", jobId: refundFor.jobId,
              title: "Refund requested", body: `A customer opened a refund on ${refundFor.addressNickname} (${fmtDate(refundFor.date, false, "en-GB")}): "${reason}".`,
            });
            setRefundFor(null);
          }}
        />
      )}

      {seriesFor && seriesBooking && (
        <SeriesModal
          sample={seriesBooking}
          onClose={() => setSeriesFor(null)}
          onSave={(patch) => {
            updateSeries(seriesFor, patch);
            setSeriesFor(null);
          }}
          onCancelSeries={() => { cancelSeries(seriesFor); setSeriesFor(null); }}
        />
      )}

      {cancelTicket && (
        <CancelledTicketModal
          booking={cancelTicket}
          onClose={() => setCancelTicket(null)}
          onRebook={() => { rebookCancelled(cancelTicket); setCancelTicket(null); }}
          onRemove={() => { dismissBooking(cancelTicket.id); setCancelTicket(null); }}
        />
      )}

      {pickForBooking && (
        <DispatchCleanerPicker
          mode="single"
          onPick={(cleanerId) => { assignDispatchCleaner(pickForBooking, cleanerId); setPickForBooking(null); }}
          onClose={() => setPickForBooking(null)}
        />
      )}
    </div>
  );
}

/* ---------------- Cancelled booking ticket ---------------- */
function CancelledTicketModal({ booking, onClose, onRebook, onRemove }: {
  booking: Booking; onClose: () => void; onRebook: () => void; onRemove: () => void;
}) {
  const b = booking;
  const base = +(b.cleanerPay ?? b.ratePerHour * b.durationHours).toFixed(2) || 0;
  const fee = b.commission ?? priceJob(base).commission;
  const total = b.total ?? priceJob(base).customerTotal;
  const bookingDate = new Date(b.date + "T00:00:00")
    .toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const stamp = b.cancelledAt
    ? t("{date} at {time}", {
      date: new Date(b.cancelledAt).toLocaleDateString(LOCALE, { day: "numeric", month: "short" }),
      time: new Date(b.cancelledAt).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }),
    })
    : null;
  const declined = b.status === "declined";
  const label = declined ? t("Declined") : t("Cancelled");
  return (
    <Modal title={t("Cancelled booking")} onClose={onClose}>
      <div className="card" style={{ borderLeft: "3px solid var(--red)", marginBottom: 12 }}>
        <div className="between">
          <b style={{ fontSize: 16 }}>{b.cleanerName}</b>
          <span className="badge red">{label}</span>
        </div>
        <div className="tiny muted" style={{ marginTop: 4 }}>{b.addressNickname}</div>
        <div className="divider" />
        <div className="between"><span className="muted tiny">{t("When")}</span><b>{bookingDate}</b></div>
        <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Time")}</span><b>{b.time} · {t("{n}h", { n: b.durationHours })}</b></div>
        <div className="divider" />
        <div className="between"><span className="muted tiny">{t("Cleaning")}</span><b>€{base.toFixed(2)}</b></div>
        {monetisationEnabled() && (
          <>
            <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Service fee")}</span><b>€{fee.toFixed(2)}</b></div>
            <div className="between" style={{ marginTop: 6 }}><b>{t("Total")}</b><span className="price">€{total.toFixed(2)}</span></div>
          </>
        )}
        {stamp && <div className="jobrow__cancelmeta" style={{ marginTop: 10 }}>{declined ? t("Declined on {stamp}", { stamp }) : t("Cancelled on {stamp}", { stamp })}</div>}
      </div>
      <button className="btn agent" onClick={onRebook}>{t("Rebook · find another cleaner")}</button>
      <div style={{ height: 8 }} />
      <button className="btn secondary" onClick={onRemove}>{t("Remove from list")}</button>
    </Modal>
  );
}

/* ---------------- Series modal (edit recurring) ---------------- */
function SeriesModal({ sample, onClose, onSave, onCancelSeries }: {
  sample: Booking; onClose: () => void;
  onSave: (patch: Partial<Booking>) => void;
  onCancelSeries: () => void;
}) {
  const [time, setTime] = useState(sample.time);
  const [duration, setDuration] = useState(sample.durationHours);
  const [confirmCancel, setConfirmCancel] = useState(false);
  return (
    <Modal onClose={onClose} title={t("{name}, recurring", { name: sample.cleanerName })}>
      <div className="tiny muted" style={{ marginBottom: 4 }}>{sample.addressNickname}</div>
      <div className="tiny muted" style={{ marginBottom: 12 }}>
        {sample.recurrence === "biweekly" ? t("Every 2 weeks") : t("Weekly")} · {(sample.recurDays || []).map((d) => t(d)).join(", ")} · {t("applies to all upcoming cleans")}
      </div>
      <div className="label">{t("Time")}</div>
      <TimeSelect value={time} onChange={setTime} />
      <div className="label">{t("Duration (hours)")}</div>
      <div className="between card" style={{ padding: 8 }}>
        <button className="iconbtn" onClick={() => setDuration((d) => Math.max(1, +(d - 0.5).toFixed(1)))}>−</button>
        <div style={{ fontWeight: 800, fontSize: 18 }}>{duration}</div>
        <button className="iconbtn" onClick={() => setDuration((d) => Math.min(10, +(d + 0.5).toFixed(1)))}>+</button>
      </div>
      <div style={{ height: 14 }} />
      <button className="btn" onClick={() => {
        // Pass only time + duration; updateSeries recomputes each booking's price
        // from its own per-day rate (weekday vs weekend differ across the series).
        onSave({ time, durationHours: duration });
      }}>{t("Save to all upcoming cleans")}</button>
      <div style={{ height: 10 }} />
      {confirmCancel ? (
        <div className="cancelconfirm">
          <b style={{ fontSize: 14 }}>{t("Cancel the whole schedule?")}</b>
          <div className="tiny muted" style={{ margin: "4px 0 12px" }}>
            {t("All upcoming cleans in this recurring series will be cancelled.")}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm secondary grow" onClick={() => setConfirmCancel(false)}>{t("Keep schedule")}</button>
            <button className="btn sm danger grow" onClick={onCancelSeries}>{t("Yes, cancel all")}</button>
          </div>
        </div>
      ) : (
        <button className="btn danger" onClick={() => setConfirmCancel(true)}>{t("Cancel whole schedule")}</button>
      )}
    </Modal>
  );
}

/* ---------------- Review modal ---------------- */
function ReviewModal({ booking, onClose, onSubmit, onRebook }: {
  booking: Booking; onClose: () => void; onSubmit: (rating: number, text: string) => void;
  onRebook?: (recurrence: Recurrence) => void;
}) {
  // Two guided steps then a thank-you: pick stars → optional comment → confirm.
  // One review per completed job — no edit, so this only ever opens unreviewed.
  const [rating, setRating] = useState(booking.rating ?? 0);
  const [hover, setHover] = useState(0);
  const [text, setText] = useState(booking.reviewText ?? "");
  const [step, setStep] = useState<1 | 2 | "done">(1);

  const LABELS = ["", t("Poor"), t("Fair"), t("Good"), t("Great"), t("Excellent")];
  const shown = hover || rating;

  function submit() {
    onSubmit(rating, text.trim()); // persists + notifies
    setStep("done");
  }

  return (
    <Modal onClose={onClose} title={step === "done" ? "" : t("Rate {name}", { name: booking.cleanerName })}>
      {/* progress (hidden on the thank-you step) */}
      {step !== "done" && (
        <div className="revsteps" aria-hidden>
          <span className={"revstep" + ((step === 1 || step === 2) ? " on" : "")} />
          <span className={"revstep" + (step === 2 ? " on" : "")} />
        </div>
      )}

      {step === 1 && (
        <div className="revpane">
          <p className="sub revpane__q">{t("How was your cleaning with {name}?", { name: booking.cleanerName })}</p>
          <div className="revstars" role="radiogroup" aria-label={t("Star rating")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={tn(n, "{n} star", "{n} stars")}
                className={"revstar" + (n <= shown ? " on" : "")}
                onMouseEnter={() => setHover(n)}
                onMouseLeave={() => setHover(0)}
                onClick={() => { setRating(n); setHover(0); feel("star"); }}
              >
                <Star size={40} fill={n <= shown ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
          <div className={"revlabel" + (shown ? " show" : "")}>{LABELS[shown] || t("Tap a star")}</div>
          <div style={{ height: 14 }} />
          <button className="btn" disabled={rating === 0} style={{ opacity: rating === 0 ? 0.5 : 1 }}
            onClick={() => setStep(2)}>{t("Continue")}</button>
        </div>
      )}

      {step === 2 && (
        <div className="revpane">
          <div className="revrecap">
            <span className="revrecap__stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} size={18} fill={n <= rating ? "currentColor" : "none"} />
              ))}
            </span>
            {/* "Change" is the only way back to the stars — no separate Back
                button, which kept the layout tall and pushed Submit off-screen. */}
            <button className="revrecap__edit" type="button" onClick={() => setStep(1)}>{t("Change rating")}</button>
          </div>
          <p className="sub revpane__q" style={{ marginBottom: 8 }}>{t("Add a comment")} <span className="muted">{t("(optional)")}</span></p>
          <textarea className="input revcomment" rows={3} placeholder={t("What went well? Anything they could improve?")}
            value={text} onChange={(e) => setText(e.target.value)} />
          <div style={{ height: 12 }} />
          <button className="btn" style={{ width: "100%" }} onClick={submit}>
            {t("Submit review")}
          </button>
        </div>
      )}

      {step === "done" && (
        <div className="revpane revthanks">
          <span className="revthanks__badge">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>
          </span>
          <b className="revthanks__title">{t("Thank you!")}</b>
          <span className="revthanks__stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <Star key={n} size={20} fill={n <= rating ? "currentColor" : "none"} />
            ))}
          </span>
          <p className="sub" style={{ textAlign: "center", margin: "6px 0 0" }}>
            {t("Your review for {name} has been sent.", { name: booking.cleanerName })}
          </p>
          {onRebook && rating >= 4 ? (
            <div style={{ width: "100%", marginTop: 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <Mascot mood="nice" size={64} />
              <b>{t("Book {name} again", { name: booking.cleanerName })}</b>
              <div className="row" style={{ gap: 8, width: "100%" }}>
                {([["weekly", t("Every week")], ["biweekly", t("Every 2 weeks")], ["none", t("Just once")]] as const).map(([rec, label]) => (
                  <button key={rec} type="button" className="btn sm secondary grow" onClick={() => onRebook(rec)}>{label}</button>
                ))}
              </div>
              <button type="button" className="linkbtn" onClick={onClose}>{t("Maybe later")}</button>
            </div>
          ) : (
            <>
              <div style={{ height: 14 }} />
              <button className="btn" style={{ width: "100%" }} onClick={onClose}>{t("Done")}</button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Sparkling pop-up ---------------- */
function SparklingPopup({ booking, onRate, onLowRate, onRebook, onClose }: {
  booking: Booking; onRate: (n: number) => void; onLowRate: (n: number) => void;
  onRebook: () => void; onClose: () => void;
}) {
  const [hover, setHover] = useState(0);
  const [rated, setRated] = useState(0);
  useEffect(() => { feel("sparkling"); }, []);

  function pick(n: number) {
    feel("star");
    if (n <= 3) { onLowRate(n); return; }
    onRate(n);
    setRated(n);
  }

  return (
    <Modal onClose={onClose} title="">
      <div className="revpane revthanks">
        <Mascot mood="sparkle" size={96} />
        <b className="revthanks__title">
          {rated ? t("Thank you!") : t("{property} is sparkling!", { property: booking.addressNickname })}
        </b>
        {rated ? (
          <>
            <span className="revthanks__stars">
              {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={20} fill={n <= rated ? "currentColor" : "none"} />)}
            </span>
            <div style={{ height: 14 }} />
            <button className="btn" onClick={onRebook}
              style={{ width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Repeat size={16} />{t("Book {name} again", { name: booking.cleanerName })}
            </button>
          </>
        ) : (
          <>
            <p className="sub" style={{ textAlign: "center", margin: "6px 0 0" }}>
              {t("How was your cleaning with {name}?", { name: booking.cleanerName })}
            </p>
            <div className="revstars" role="group" aria-label={t("Star rating")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button"
                  aria-label={tn(n, "Rate {n} star", "Rate {n} stars")}
                  className={"revstar" + (n <= hover ? " on" : "")}
                  onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)}
                  onFocus={() => setHover(n)} onBlur={() => setHover(0)}
                  onClick={() => pick(n)}>
                  <Star size={40} fill={n <= hover ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
            <button type="button" className="linkbtn" onClick={onClose}>{t("Not now")}</button>
          </>
        )}
      </div>
    </Modal>
  );
}

/* ---------------- Tip modal ---------------- */
function TipModal({ booking, onClose, onSubmit }: {
  booking: Booking; onClose: () => void; onSubmit: (amount: number) => void;
}) {
  const [amount, setAmount] = useState(5);
  const presets = [3, 5, 10, 15];
  return (
    <Modal onClose={onClose} title={t("Tip {name}", { name: booking.cleanerName })}>
      <p className="sub" style={{ marginTop: 0 }}>{t("100% goes to the cleaner. A little thanks for a great job.")}</p>
      <div className="row" style={{ gap: 8 }}>
        {presets.map((p) => (
          <button key={p} className={"sortbtn" + (amount === p ? " active" : "")} style={{ flex: 1 }} onClick={() => setAmount(p)}>€{p}</button>
        ))}
      </div>
      <div className="label">{t("Custom amount")}</div>
      <div className="fieldbox"><span className="fieldbox__ic">€</span>
        <input type="number" value={amount} min={1} onChange={(e) => setAmount(+e.target.value)} />
      </div>
      <div style={{ height: 14 }} />
      <button className="btn" disabled={amount < 1} style={{ opacity: amount < 1 ? 0.5 : 1 }} onClick={() => onSubmit(amount)}>{t("Send €{amount} tip", { amount })}</button>
    </Modal>
  );
}

/* ---------------- Refund modal ---------------- */
// Values stay English (persisted + sent to the cleaner); only the display is translated.
const REFUND_REASONS = ["Cleaner didn't show up", "Poor quality", "Didn't finish the job", "Arrived very late", "Damage caused", "Other"];

// Refund request window: 24 hours after the cleaning. Kept short so the window
// closes before the cleaner is paid out — no disputes after payout.
const REFUND_WINDOW_MS = 24 * 60 * 60 * 1000;
// True while a completed booking is still inside its 24h refund window.
function refundOpen(booking: Booking): boolean {
  return (Date.now() - new Date(booking.date + "T23:59:59").getTime()) < REFUND_WINDOW_MS;
}

function RefundModal({ booking, onClose, onSubmit }: {
  booking: Booking; onClose: () => void; onSubmit: (reason: string, note: string, photos: string[]) => void;
}) {
  const [reason, setReason] = useState(REFUND_REASONS[0]);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [cam, setCam] = useState(false);
  const hasPhoto = photos.length > 0;

  // Refunds must be requested within 24h of the cleaning. Measured from the end
  // of the cleaning day so a same-day request always qualifies.
  const withinWindow = (Date.now() - new Date(booking.date + "T23:59:59").getTime()) < REFUND_WINDOW_MS;

  return (
    <Modal onClose={onClose} title={t("Request a refund")}>
      {!withinWindow ? (
        <div className="note amber">{t("Refunds can only be requested within 24 hours of the cleaning.")}</div>
      ) : (
        <>
          <p className="sub" style={{ marginTop: 0 }}>{booking.cleanerName} · {fmtDate(booking.date)} · €{(booking.total ?? 0).toFixed(2)}</p>
          <div className="label">{t("Reason")}</div>
          <Dropdown value={t(reason)} options={REFUND_REASONS.map((r) => t(r))}
            onChange={(v) => setReason(REFUND_REASONS.find((r) => t(r) === v) ?? REFUND_REASONS[0])} />
          <div className="label">{t("Tell us what happened")}</div>
          <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Describe the issue…")} />
          <button className={"photoadd" + (hasPhoto ? " on" : "")} onClick={() => setCam(true)}>
            {hasPhoto ? tn(photos.length, "{n} photo captured", "{n} photos captured") : t("Take photos in-app (recommended)")}
          </button>
          <div className="note" style={{ marginTop: 12 }}>
            {t("This is a request, not an instant refund. Our team reviews it with the cleaner and decides within a few days. In-app photos are time-stamped at capture, so they prove when the issue was seen.")}
          </div>
          <div style={{ height: 14 }} />
          <button className="btn" disabled={!note.trim()} style={{ opacity: !note.trim() ? 0.5 : 1 }}
            onClick={() => onSubmit(reason, note, photos.map((p) => p.url).filter((u): u is string => !!u))}>{t("Submit request")}</button>
        </>
      )}
      {cam && (
        <CameraCapture
          title={t("Photograph the issue")}
          folder="dispute"
          onClose={() => setCam(false)}
          onDone={(p) => { setPhotos(p); setCam(false); }}
        />
      )}
    </Modal>
  );
}

/* ---------------- Edit modal ---------------- */
function EditModal({ booking, onClose, onSave }: {
  booking: Booking; onClose: () => void; onSave: (patch: Partial<Booking>) => void;
}) {
  const { cards, addresses, cancelBooking, slotBookings, cleaners, bookings: myBookings } = useStore();
  const monthHrs = (d: string) => customerMonthHours(myBookings, d, booking.id);
  const [date, setDate] = useState(booking.date);
  const [time, setTime] = useState(booking.time);
  const [duration, setDuration] = useState(booking.durationHours);
  const [cardId, setCardId] = useState(booking.cardId ?? cards[0]?.id ?? "");
  const [cleanerId, setCleanerId] = useState(booking.cleanerId);
  // property: match by nickname (bookings store nickname+address, not id)
  const startAddr = addresses.find((a) => a.nickname === booking.addressNickname);
  const [addrId, setAddrId] = useState(startAddr?.id ?? addresses[0]?.id ?? "");
  const addr = addresses.find((a) => a.id === addrId);

  // Modify grace window: changes allowed for 3 hours after booking, then it
  // locks to cancel-only. Bookings already in the past are always locked.
  // Seed bookings without a createdAt are treated as outside the window.
  const GRACE_MS = 3 * 60 * 60 * 1000;
  const isFuture = new Date(booking.date + "T23:59:59").getTime() > Date.now();
  const graceLeftMs = booking.createdAt ? booking.createdAt + GRACE_MS - Date.now() : -1;
  const editable = isFuture && graceLeftMs > 0;
  const tooLate = !editable;
  const graceMins = Math.max(0, Math.round(graceLeftMs / 60000));

  const [confirmCancel, setConfirmCancel] = useState(false);

  const todayISO = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const isToday = date === todayISO;
  const minTime = (() => {
    if (!isToday) return undefined;
    const now = new Date();
    const plusOneHour = now.getTime() + 60 * 60 * 1000;
    const d = new Date(plusOneHour);
    const totalMin = d.getHours() * 60 + d.getMinutes();
    const rounded = Math.ceil(totalMin / 30) * 30;
    const cutoff = rounded - 30;
    const h = Math.floor(cutoff / 60) % 24;
    const m = cutoff % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  })();

  const realChosen = cleaners.find((c) => c.id === cleanerId);
  const chosen = realChosen ?? CLEANERS.find((c) => c.id === cleanerId);
  const currentAvailable = isCleanerFree(cleanerId, [date], time, duration, slotBookings, booking.id, realChosen);
  // Switching cleaner only offers real agents: the job is reassigned to them.
  const alternatives = cleaners.filter((c) => c.id !== booking.cleanerId
    && isCleanerFree(c.id, [date], time, duration, slotBookings, booking.id, c));
  // Unknown cleaner (left the marketplace): keep the booked rate.
  const rateFor = (d: string) => chosen ? (isWeekend(d) ? chosen.rateWeekend : chosen.rateWeekday) : booking.ratePerHour;

  function save() {
    const rate = rateFor(date);
    const { commission, cleanerPay, customerTotal } = priceJob(+(rate * duration).toFixed(2), undefined, monthHrs(date));
    onSave({
      date, time, durationHours: duration, cardId, cleanerId,
      cleanerName: chosen?.name ?? booking.cleanerName, cleanerPhoto: chosen?.photo ?? booking.cleanerPhoto,
      addressNickname: addr?.nickname ?? booking.addressNickname,
      address: addr?.address ?? booking.address,
      ratePerHour: rate,
      total: customerTotal, commission, cleanerPay,
    });
  }

  function doCancel() {
    cancelBooking(booking.id);
    onClose();
  }

  return (
    <Modal onClose={onClose} title={t("Modify booking")}>
      {tooLate ? (
        <div className="note amber">
          {isFuture
            ? t("The 3-hour window to change this booking has passed. You can still cancel it below.")
            : t("The 3-hour window to change this booking has passed (the cleaning date is in the past). You can still cancel it below.")}
        </div>
      ) : (
        <>
          <div className="note" style={{ marginBottom: 12 }}>
            {t("You can edit this booking for {left} more. After that it's cancel-only.", {
              left: graceMins >= 60
                ? t("{h}h {m}m", { h: Math.floor(graceMins / 60), m: graceMins % 60 })
                : t("{m}m", { m: graceMins }),
            })}
          </div>
          <div className="label">{t("Property")}</div>
          <PropertyPicker addresses={addresses} value={addrId} onChange={setAddrId} />

          <div className="label">{t("Date")}</div>
          <DatePicker value={date} onChange={setDate} />
          <div className="label">{t("Time")}</div>
          <TimeSelect value={time} onChange={setTime} min={minTime} />

          <div className="label">{t("Duration (hours)")}</div>
          <div className="between card" style={{ padding: 8 }}>
            <button className="iconbtn" onClick={() => setDuration((d) => Math.max(1, +(d - 0.5).toFixed(1)))}>−</button>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{duration}</div>
            <button className="iconbtn" onClick={() => setDuration((d) => Math.min(10, +(d + 0.5).toFixed(1)))}>+</button>
          </div>

          {!currentAvailable && (
            <div className="note amber" style={{ marginTop: 12 }}>
              {t("{name} isn't available on {date} at {time} for {duration}h (day off or already booked). Please choose another cleaner below.", { name: chosen?.name ?? "", date: fmtDate(date), time, duration })}
            </div>
          )}

          <div className="label" style={{ marginTop: 12 }}>{t("Cleaner")}</div>
          {currentAvailable ? (
            <div className="card row between" style={{ marginTop: 0 }}>
              <div className="row"><div className="avatar sm">{(chosen?.name || "C").trim().charAt(0).toUpperCase()}</div><b style={{ fontSize: 14 }}>{chosen?.name}</b></div>
              <span className="badge green">{t("Available")}</span>
            </div>
          ) : (
            <select className="input" value={alternatives.find((a) => a.id === cleanerId) ? cleanerId : ""} onChange={(e) => setCleanerId(e.target.value)}>
              <option value="" disabled>{t("Select an available cleaner…")}</option>
              {alternatives.map((c) => (
                <option key={c.id} value={c.id}>{c.name} · {t("€{rate}/hr", { rate: c.rateWeekday })} · {t("{rating} rating", { rating: c.rating.toFixed(1) })}</option>
              ))}
            </select>
          )}

          {monetisationEnabled() && (
            <>
              <div className="label" style={{ marginTop: 12 }}>{t("Pay with")}</div>
              <PaymentPicker cards={cards} value={cardId} onChange={setCardId} />
            </>
          )}

          <div style={{ height: 14 }} />
          {(() => {
            const rate = rateFor(date);
            const subtotal = +(rate * duration).toFixed(2);
            const priced = priceJob(subtotal, undefined, monthHrs(date));
            const newTotal = priced.customerTotal;
            const blocked = !currentAvailable && !alternatives.find((a) => a.id === cleanerId);
            return (
              <>
                <div className="card" style={{ marginBottom: 12 }}>
                  <div className="between"><span className="muted tiny">{t("Cleaning ({rate} × {hours}h)", { rate, hours: duration })}</span><b>€{subtotal.toFixed(2)}</b></div>
                  {monetisationEnabled() && (
                    <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Service fee")}</span><b>€{priced.commission.toFixed(2)}</b></div>
                  )}
                  <div className="divider" />
                  <div className="between"><b>{t("Total")}</b><span className="price">€{newTotal.toFixed(2)}</span></div>
                </div>
                <button className="btn" disabled={blocked} style={{ opacity: blocked ? 0.5 : 1 }} onClick={save}>
                  {t("Save changes · €{total}", { total: newTotal.toFixed(2) })}
                </button>
              </>
            );
          })()}
        </>
      )}

      <div style={{ height: 10 }} />
      {confirmCancel ? (
        <div className="cancelconfirm">
          <b style={{ fontSize: 14 }}>{t("Cancel this booking?")}</b>
          <div className="tiny muted" style={{ margin: "4px 0 12px" }}>
            {booking.cleanerName} · {fmtDate(booking.date)} · {booking.time}. {t("This can't be undone.")}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm secondary grow" onClick={() => setConfirmCancel(false)}>{t("Keep booking")}</button>
            <button className="btn sm danger grow" onClick={doCancel}>{t("Yes, cancel")}</button>
          </div>
        </div>
      ) : (
        <button className="btn danger" onClick={() => setConfirmCancel(true)}>{t("Cancel this booking")}</button>
      )}
    </Modal>
  );
}

/* ---------------- generic modal ---------------- */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: any }) {
  // Portal to body so the sheet escapes the swipe-tab transform + its
  // margin-bottom (which squeezed the sheet and, with the keyboard open, pushed
  // the submit button off-screen). Full-height bottom sheet, keyboard-safe.
  return createPortal(
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ---- Apple Calendar pill helpers ---- */
const DOT_COLOR: Record<string, string> = {
  up: "#0e7c7b",
  wait: "#d97706",
  done: "#16a34a",
  cancelled: "#dc2626",
};
function pillStyle(statuses: string[]): React.CSSProperties {
  const colors = statuses.map((s) => DOT_COLOR[s] ?? "#0e7c7b");
  if (colors.length === 1) return { background: colors[0] };
  const step = 100 / colors.length;
  const stops = colors.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`);
  return { background: `linear-gradient(to right, ${stops.join(", ")})` };
}

/* ---------------- calendar ---------------- */
// Monday-first single-letter weekday headers in the active locale
// (2024-01-01 was a Monday).
const DOW_INITIALS = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(LOCALE, { weekday: "narrow" }));

function CalendarView({
  bookings, cancelledBookings, onBook, onEdit, onMessage, onReview, onRebook, onRefund, onTip, onAddForDay,
}: {
  bookings: Booking[];
  cancelledBookings: Booking[];
  onBook: () => void;
  onEdit: (b: Booking) => void;
  onMessage: (b: Booking) => void;
  onReview: (b: Booking) => void;
  onRebook: (b: Booking) => void;
  onRefund: (b: Booking) => void;
  onTip: (b: Booking) => void;
  onAddForDay: (date: string) => void;
}) {
  const { guest } = useStore();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!selected) return;
    const id = requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    return () => cancelAnimationFrame(id);
  }, [selected]);

  // Deep-link from a notification: jump to the tapped booking's day + month.
  useEffect(() => {
    const focusId = sessionStorage.getItem("focus-booking");
    if (!focusId) return;
    sessionStorage.removeItem("focus-booking");
    const bk = bookings.find((b) => b.id === focusId);
    if (!bk?.date) return;
    const d = new Date(bk.date + "T00:00:00");
    if (isNaN(d.getTime())) return;
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelected(bk.date);
  }, [bookings]);

  const now = new Date();
  const y = month.getFullYear();
  const m = month.getMonth();
  const isCurrentMonth = y === now.getFullYear() && m === now.getMonth();
  const first = new Date(y, m, 1);
  const startDow = (first.getDay() + 6) % 7; // make Monday=0
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const byDate = useMemo(() => {
    const map: Record<string, Booking[]> = {};
    bookings.forEach((b) => { (map[b.date] ??= []).push(b); });
    return map;
  }, [bookings]);

  // cleaner-cancelled/declined bookings the customer hasn't cleared, keyed by
  // the booking's DATE — drives the red day dot + the selected-day cancelled card.
  const cancelledByDate = useMemo(() => {
    const map: Record<string, Booking[]> = {};
    cancelledBookings.forEach((b) => { (map[b.date] ??= []).push(b); });
    return map;
  }, [cancelledBookings]);

  const monthName = month.toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
  const cells: (number | null)[] = [...Array(startDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];

  function iso(day: number) {
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  const todayD = new Date();
  const today = `${todayD.getFullYear()}-${String(todayD.getMonth() + 1).padStart(2, "0")}-${String(todayD.getDate()).padStart(2, "0")}`;

  const selBookings = selected ? byDate[selected] ?? [] : [];

  const upcoming = useMemo(() => bookings
    .filter((b) => b.date >= today && (b.status === "upcoming" || b.status === "confirmed" || b.status === "awaiting"))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .slice(0, 3), [bookings, today]);

  function openDay(date: string) {
    const d = new Date(date + "T00:00:00");
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelected(date);
  }

  // Month swipe on the grid. The grid is data-noswipe so the tab pager leaves it
  // alone; we lock the axis ourselves and only act on clearly horizontal drags.
  const gridRef = useRef<HTMLDivElement | null>(null);
  const sw = useRef<{ x: number; y: number; axis: "h" | "v" | null } | null>(null);
  const slideDir = useRef(0);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => { if (sw.current?.axis === "h" && e.cancelable) e.preventDefault(); };
    el.addEventListener("touchmove", block, { passive: false });
    return () => el.removeEventListener("touchmove", block);
  }, []);

  // after a month change, slide the new grid in from the side it came from
  useLayoutEffect(() => {
    const el = gridRef.current;
    const dir = slideDir.current;
    slideDir.current = 0;
    if (!el || !dir) return;
    el.style.transition = "none";
    el.style.transform = `translateX(${dir * 40}px)`;
    el.style.opacity = "0";
    void el.offsetWidth;
    el.style.transition = "transform .22s cubic-bezier(.25,.46,.2,1), opacity .22s";
    el.style.transform = "translateX(0)";
    el.style.opacity = "1";
  }, [y, m]);

  function goMonth(dir: 1 | -1) {
    if (dir < 0 && isCurrentMonth) return;
    slideDir.current = dir;
    setMonth(new Date(y, m + dir, 1));
  }

  function gStart(e: React.TouchEvent) {
    sw.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, axis: null };
  }
  function gMove(e: React.TouchEvent) {
    const s = sw.current;
    if (!s) return;
    const dx = e.touches[0].clientX - s.x;
    const dy = e.touches[0].clientY - s.y;
    if (!s.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      s.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? "h" : "v";
    }
    if (s.axis !== "h" || !gridRef.current) return;
    const eff = dx > 0 && isCurrentMonth ? dx * 0.15 : dx; // no going before this month
    gridRef.current.style.transition = "none";
    gridRef.current.style.transform = `translateX(${eff}px)`;
    gridRef.current.style.opacity = String(1 - Math.min(Math.abs(eff) / 500, 0.4));
  }
  function gEnd(e: React.TouchEvent) {
    const s = sw.current;
    sw.current = null;
    if (!s || s.axis !== "h") return;
    const dx = e.changedTouches[0].clientX - s.x;
    if (dx <= -50) goMonth(1);
    else if (dx >= 50 && !isCurrentMonth) goMonth(-1);
    else if (gridRef.current) {
      gridRef.current.style.transition = "transform .2s ease-out, opacity .2s";
      gridRef.current.style.transform = "translateX(0)";
      gridRef.current.style.opacity = "1";
    }
  }

  return (
    <div style={{ marginTop: 4 }}>
     <div className="ccal">
      <div className="ccal__nav">
        <b className="ccal__month">{monthName}</b>
        {!isCurrentMonth && (
          <button className="ccal__today" onClick={() => { setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(today); }}>{t("Today")}</button>
        )}
        <button className="ccal__arrow" disabled={isCurrentMonth} onClick={() => goMonth(-1)} aria-label={t("Previous month")}><ChevronLeft size={18} /></button>
        <button className="ccal__arrow" onClick={() => goMonth(1)} aria-label={t("Next month")}><ChevronRight size={18} /></button>
      </div>
      <div className="ccal__swipe" ref={gridRef} data-noswipe
        onTouchStart={gStart} onTouchMove={gMove} onTouchEnd={gEnd} onTouchCancel={gEnd}>
      <div className="calgrid calhead dotcal">
        {DOW_INITIALS.map((d, i) => <div key={i} className="caldow">{d}</div>)}
      </div>
      <div className="calgrid dotcal">
        {cells.map((day, i) => {
          if (day === null) return <div key={i} />;
          const date = iso(day);
          const dayBookings = byDate[date] ?? [];
          const hasCancelled = (cancelledByDate[date] ?? []).length > 0;
          const isPast = date < today;
          // Apple Calendar pill: confirmed/upcoming → up (indigo),
          // awaiting → wait (amber), else done (green). Cancelled-only day → single red pill.
          const dotStatuses: string[] = dayBookings.slice(0, 3).map((b) =>
            b.status === "confirmed" || b.status === "upcoming" ? "up"
              : b.status === "awaiting" ? "wait" : "done");
          if (dotStatuses.length === 0 && hasCancelled) dotStatuses.push("cancelled");
          const cls =
            "calcell" +
            (dayBookings.length || hasCancelled ? " has" : "") +
            (date === today ? " today" : "") +
            (isPast ? " past" : "") +
            (selected === date ? " sel" : "");
          const clickable = !isPast || hasCancelled || dayBookings.length > 0;
          return (
            <button key={i} className={cls} disabled={!clickable} onClick={() => { if (clickable) setSelected((cur) => (cur === date ? null : date)); }}>
              <span className="calnum">{day}</span>
              <span className="caldots" aria-label={dotStatuses.length ? tn(dotStatuses.length, "{n} booking", "{n} bookings") : undefined}>
                {dotStatuses.length > 0 && (
                  <span
                    className="cdot-pill"
                    data-count={dotStatuses.length}
                    style={pillStyle(dotStatuses)}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
      </div>

      <div className="ccal__legend">
        <span><i style={{ background: DOT_COLOR.up }} />{t("Confirmed")}</span>
        <span><i style={{ background: DOT_COLOR.wait }} />{t("Awaiting")}</span>
        <span><i style={{ background: DOT_COLOR.done }} />{t("Completed")}</span>
        <span><i style={{ background: DOT_COLOR.cancelled }} />{t("Cancelled")}</span>
      </div>
     </div>

      {!selected && (
        <div className="dayp">
          <div className="dayp__head"><div className="dayp__date">{t("Upcoming")}</div></div>
          {upcoming.length === 0 ? (
            <div className="emptyday">
              <RiveMascot mood="Sleepy" size={48} fallback={<Mascot mood="sleepy" size={48} />} />
              <div className="emptyday__txt">
                <b style={{ fontSize: 14 }}>{guest ? t("No cleanings yet") : t("No upcoming cleanings")}</b>
                <button className="btn sm" onClick={onBook}>{t("Book a cleaner")}</button>
              </div>
            </div>
          ) : upcoming.map((b) => {
            const d = new Date(b.date + "T00:00:00");
            const tone = b.status === "awaiting" ? "wait" : "up";
            return (
              <button key={b.id} className={"upnext upnext--" + tone} onClick={() => openDay(b.date)}>
                <span className="upnext__date">
                  <span>{d.toLocaleDateString(LOCALE, { weekday: "short" })}</span>
                  <b>{d.getDate()}</b>
                  <span>{d.toLocaleDateString(LOCALE, { month: "short" })}</span>
                </span>
                <span className="upnext__body">
                  <span className="upnext__top">
                    <b className="daycard__name">{b.cleanerName}</b>
                    <span className={"badge " + statusBadge(b.status)}>{statusLabel(b.status)}</span>
                  </span>
                  <span className="daycard__meta"><Clock size={14} /><span>{b.time}–{endTime(b.time, b.durationHours)}</span></span>
                  <span className="daycard__meta"><MapPin size={14} /><span>{b.addressNickname}</span></span>
                </span>
                <ChevronRight size={16} className="upnext__chev" />
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <div ref={panelRef} className="dayp">
          <div className="dayp__head">
            <div>
              <div className="dayp__date">
                {new Date(selected + "T00:00:00").toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}
              </div>
              {selBookings.length > 0 && (
                <div className="dayp__count">{tn(selBookings.length, "{n} cleaning", "{n} cleanings")}</div>
              )}
            </div>
            {selected >= today && selBookings.length > 0 && (
              <button className="dayp__add" onClick={() => onAddForDay(selected)}><Plus size={15} />{t("Add")}</button>
            )}
          </div>

          {selBookings.length === 0 && (
            <div className="emptyday">
              <RiveMascot mood="Sleepy" size={48} fallback={<Mascot mood="sleepy" size={48} />} />
              <div className="emptyday__txt">
                <b style={{ fontSize: 14 }}>{t("Nothing booked")}</b>
                <p className="sub" style={{ margin: "3px 0 0", fontSize: 12 }}>{t("This day is free. Book a cleaner whenever you're ready.")}</p>
                {selected >= today && (
                  <button className="btn sm" onClick={() => onAddForDay(selected!)}>{t("Book a cleaner")}</button>
                )}
              </div>
            </div>
          )}

          {selBookings.map((b) => {
            // Always show the fee split. Older bookings/seed may lack the
            // commission field — derive it from cleaner pay (or rate×hours).
            const base = +(b.cleanerPay ?? b.ratePerHour * b.durationHours).toFixed(2) || 0;
            const fee = b.commission ?? priceJob(base).commission;
            const total = b.total ?? priceJob(base).customerTotal;
            const tone = b.status === "awaiting" ? "wait" : b.status === "completed" ? "done" : "up";
            return (
            <div key={b.id} className={"daycard daycard--" + tone}>
              <div className="daycard__main">
                <div className="daycard__time">
                  <b>{b.time}</b>
                  <span>{endTime(b.time, b.durationHours)}</span>
                </div>
                <div className="daycard__body">
                  <div className="daycard__top">
                    {b.cleanerPhoto
                      ? <img className="daycard__av" src={b.cleanerPhoto} alt="" />
                      : <span className="daycard__av">{(b.cleanerName || "C").trim().charAt(0).toUpperCase()}</span>}
                    <b className="daycard__name">{b.cleanerName}</b>
                    <span className={"badge " + statusBadge(b.status)}>{statusLabel(b.status)}</span>
                  </div>
                  <div className="daycard__meta"><MapPin size={14} /><span>{b.addressNickname}</span></div>
                  <div className="daycard__meta"><Clock size={14} /><span>{t("{n}h cleaning", { n: b.durationHours })}</span></div>
                  <div className="daycard__meta" style={{ fontSize: 11, fontFamily: "monospace" }}>{t("Order")} #{b.id.slice(0, 8).toUpperCase()}</div>
                </div>
              </div>
              <div className="daycard__price">
                <span>{monetisationEnabled()
                  ? t("Cleaning €{base} + service fee €{fee}", { base: base.toFixed(2), fee: fee.toFixed(2) })
                  : t("Cleaning")}</span>
                <b>€{(monetisationEnabled() ? total : base).toFixed(2)}</b>
              </div>
              {(() => {
                // A booking is "past" once its day has gone by. Modify + Message
                // are only for still-upcoming bookings; once the day has passed
                // (or the job is completed) the only action is to review.
                const isPast = b.date < today;
                const active = b.status === "upcoming" || b.status === "confirmed" || b.status === "awaiting";
                const reviewable = b.status === "completed" || (active && isPast);

                if (active && !isPast) {
                  return (
                    <div className="daycard__actions">
                      <button className="dcbtn" onClick={() => onEdit(b)}><Pencil size={15} />{t("Modify")}</button>
                      <button className="dcbtn dcbtn--msg" onClick={() => onMessage(b)}><MessageCircle size={15} />{t("Message")}</button>
                    </div>
                  );
                }

                if (reviewable) {
                  // Refund can be requested while inside the 24h window and none
                  // is open yet. Drives whether Review sits alone or paired.
                  const canRefund = !b.refund && refundOpen(b);
                  return (
                    <>
                      {b.refund && (
                        <div className={"refundtag " + b.refund.status}>
                          {b.refund.status === "pending" ? t("Refund under review")
                            : b.refund.status === "approved" ? t("Refund approved")
                            : t("Refund declined")}
                        </div>
                      )}
                      {b.rating ? (
                        // Already reviewed — ONE review per completed job. Show a
                        // static thank-you (no tap, no edit): what's typed is
                        // typed. Refund (if still open) goes full-width below.
                        <>
                          <div className="reviewthanks" style={{ marginTop: 10 }}>
                            <span className="reviewthanks__badge"><Check size={16} /></span>
                            <div className="reviewthanks__body">
                              <b className="reviewthanks__title">{t("Thanks for your review!")}</b>
                              <span className="reviewthanks__stars">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <Star key={n} size={14} fill={n <= (b.rating ?? 0) ? "currentColor" : "none"} />
                                ))}
                              </span>
                            </div>
                          </div>
                          {canRefund && (
                            <button className="btn sm danger grow" style={{ marginTop: 8 }} onClick={() => onRefund(b)}>{t("Request refund")}</button>
                          )}
                        </>
                      ) : (
                        // Not yet reviewed — Review is primary, Request refund
                        // sits beside it (equal width) so the two actions align.
                        <div className="row" style={{ gap: 8, marginTop: 10 }}>
                          <button className="btn sm grow" onClick={() => onReview(b)}>
                            {t("Review")}
                          </button>
                          {canRefund && (
                            <button className="btn sm danger grow" onClick={() => onRefund(b)}>{t("Request refund")}</button>
                          )}
                        </div>
                      )}
                      {b.status === "completed" && (
                        <button className="btn sm secondary" onClick={() => onRebook(b)}
                          style={{ width: "100%", marginTop: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                          <Repeat size={15} />{t("Book {name} again", { name: b.cleanerName })}
                        </button>
                      )}
                      {!b.refund && !refundOpen(b) && (
                        <div className="refundclosed" style={{ marginTop: 8 }}>
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                          <span>{t("Refund window closed · 24h after the cleaning")}</span>
                        </div>
                      )}
                    </>
                  );
                }
                return null;
              })()}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function endTime(time: string, hrs: number) {
  const [h, mm] = time.split(":").map(Number);
  if (isNaN(h)) return "";
  const total = h * 60 + (mm || 0) + Math.round(hrs * 60);
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// Add a booked stay by hand (e.g. a direct guest, not via Airbnb/Booking).
// Saves as an external booking with platform "other" so it shows on the calendar
// and blocks the other platforms via the combined export feed.
function ManualStayModal({
  addresses, initial, onClose, onSave,
}: {
  addresses: PropertyAddress[];
  initial?: ExternalBooking | null;
  onClose: () => void;
  onSave: (s: ExternalBooking) => void;
}) {
  const [addrId, setAddrId] = useState(initial?.addressId ?? addresses[0]?.id ?? "");
  const [checkIn, setCheckIn] = useState(initial?.checkIn ?? "");
  const [checkOut, setCheckOut] = useState(initial?.checkOut ?? "");
  const [guest, setGuest] = useState(initial && initial.guest !== "Direct booking" ? initial.guest : "");
  const valid = addrId && checkIn && checkOut && checkOut > checkIn;
  function save() {
    if (!valid) return;
    onSave({
      id: crypto.randomUUID(),
      listingId: "",
      platform: "other",
      guest: guest.trim() || "Direct booking",
      checkIn, checkOut,
      addressId: addrId,
    });
  }
  // Render into document.body via a portal so the modal escapes the swipe-pager's
  // transformed track. A position:fixed element inside a transformed ancestor is
  // positioned relative to that ancestor, not the viewport — that's why the popup
  // was landing on the wrong (Search) page slot. The portal fixes it.
  return createPortal(
    <div className="modal__backdrop" onClick={onClose}
      style={{ position: "fixed", alignItems: "flex-start", paddingTop: "calc(var(--safe-t) + 40px)", overflowY: "auto" }}>
      <div className="modal" onClick={(e) => e.stopPropagation()}
        style={{ borderRadius: 18, maxHeight: "none", width: "calc(100% - 32px)", maxWidth: 420 }}>
        <div className="between" style={{ marginBottom: 8 }}>
          <b style={{ fontSize: 18 }}>{initial ? t("Edit booking") : t("Add a booking")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>

        <div className="label">{t("Property")}</div>
        <PropertyPicker addresses={addresses} value={addrId} onChange={setAddrId} />

        <div className="label" style={{ marginTop: 12 }}>{t("Check-in")}</div>
        <DatePicker value={checkIn} onChange={setCheckIn} />

        <div className="label" style={{ marginTop: 12 }}>{t("Check-out")}</div>
        <DatePicker value={checkOut} onChange={setCheckOut} openUp />
        {checkIn && checkOut && checkOut <= checkIn && (
          <div className="loginerr" style={{ marginTop: 6 }}>{t("Check-out must be after check-in.")}</div>
        )}

        <div className="label" style={{ marginTop: 12 }}>{t("Guest name (optional)")}</div>
        <input className="input" value={guest} placeholder={t("e.g. John S.")} onChange={(e) => setGuest(e.target.value)} />

        <div style={{ height: 14 }} />
        <button className="btn" disabled={!valid} style={{ opacity: valid ? 1 : 0.5 }} onClick={save}>{initial ? t("Save changes") : t("Add booking")}</button>
      </div>
    </div>,
    document.body,
  );
}
