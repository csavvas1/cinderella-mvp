import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, ArrowRight, BadgePercent, Check, ChevronRight, Clock, Euro, Heart, Languages, MapPin, Package, Pencil, Repeat, Star, Undo2, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { CLEANERS, autoAcceptDecision, isWeekend, occurrenceDates, cleanerBadges, estimateCleaningHours, isCleanerFree } from "../../data/cleaners";
import { priceJob, cleanerCancelRate, monetisationEnabled, customerMonthHours, activeFeePromo, getConfig } from "../../data/platform";
import { useStore } from "../../context/AppStore";
import { notifyUser, sendEmailToUser } from "../../lib/notify";
import BackButton from "../../components/BackButton";
import PaymentPicker, { BrandIcon, WALLET_LABEL, normalizePayId, walletId } from "../../components/PaymentPicker";
import Avatar from "../../components/Avatar";
import Mascot from "../../components/Mascot";
import { PropertySheet } from "./Account";
import { cityFromAddress } from "../../data/addressPresets";
import type { Booking, Job, Recurrence } from "../../types";
import { t, tn, LOCALE, fmtDate } from "../../lib/i18n";
import { LevelExplainer } from "../../components/LevelsSheet";
import { usePushHealth } from "../../lib/usePushHealth";
import { PushSoftPrompt } from "../../components/PushGate";
import PhoneInput, { phoneError } from "../../components/PhoneInput";
import { validatePhone, type CountryCode } from "../../lib/phone";

// "HH:MM" + minutes -> "HH:MM" (24h, clamped to same day). Used to show a job's
// end time in the agent email.
function addMinutesToTime(hhmm: string, addMins: number): string {
  const [h, m] = (hhmm || "0:0").split(":").map((x) => parseInt(x, 10) || 0);
  const total = Math.min(24 * 60 - 1, h * 60 + m + addMins);
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

const WD_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const EX_HOUR_OPTIONS = [2, 3, 4, 6];

const starRow = (rating: number, size: number) =>
  [1, 2, 3, 4, 5].map((n) => (
    <Star key={n} size={size} fill={n <= Math.round(rating || 0) ? "currentColor" : "none"} strokeWidth={1.8} />
  ));

export default function CleanerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { addBookings, addJobs, slotBookings: bookings, bookings: myBookings, cards, addresses, reviewsFor, favourites, toggleFavourite, customerRep, userName, userPhone, setUserPhone, notify, sendEmail, dismissBooking, cleaners, guest, requireAccount } = useStore();
  const cleaner = cleaners.find((c) => c.id === id);
  // a real agent's id is a uuid (present in the fetched real list); mocks are c1/c5
  const isRealAgent = !CLEANERS.some((c) => c.id === id);
  const draft = JSON.parse(sessionStorage.getItem("booking-draft") || "{}");

  const linkedCardId = addresses.find((a) => a.id === draft.addrId)?.linkedCardId;
  const [cardId, setCardId] = useState<string>(normalizePayId(linkedCardId) ?? cards[0]?.id ?? walletId());
  const [showReviews, setShowReviews] = useState(false);
  const [showLevels, setShowLevels] = useState(false);
  const [openReview, setOpenReview] = useState<ReturnType<typeof reviewsFor>[number] | null>(null);
  const [propOpen, setPropOpen] = useState(() => {
    if (sessionStorage.getItem("pick-addhome") !== "1") return false;
    sessionStorage.removeItem("pick-addhome");
    return true;
  });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [exHours, setExHours] = useState(4);
  const submitting = useRef(false);
  const pushHealth = usePushHealth(isRealAgent);
  const [pushPromptOff, setPushPromptOff] = useState(() => localStorage.getItem("push-prompt-checkout") === "email");
  if (!cleaner) return (
    <div className="pad">
      <BackButton />
      <div className="emptyjobs">
        <Mascot mood="oh" size={88} style={{ marginBottom: 12 }} />
        <b style={{ fontSize: 16 }}>{t("Cleaner not available")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("This profile may have been removed or is no longer taking bookings.")}</p>
        <button className="btn sm" style={{ marginTop: 14 }} onClick={() => nav("/cleaners")}>{t("See cleaners")}</button>
      </div>
    </div>
  );

  const recurrence: Recurrence = draft.recurrence ?? "none";
  const hours = draft.duration ?? 2;
  const occDates: string[] = occurrenceDates(draft.date || "", recurrence, draft.recurDays || [], draft.endDate || undefined);
  const recurring = recurrence !== "none" && occDates.length > 1;
  const urgent = !!draft.urgent;
  // same per-occurrence pricing as placeBooking, so the shown total is what gets booked
  const extraHrs: Record<string, number> = {};
  const occPrices = occDates.map((d) => {
    const wk = isWeekend(d);
    const base = wk ? cleaner.rateWeekend : cleaner.rateWeekday;
    const r = urgent ? +(base * 1.2).toFixed(2) : base;
    const pay = +(r * hours).toFixed(2);
    const mKey = d.slice(0, 7);
    const mHrs = customerMonthHours(myBookings, d) + (extraHrs[mKey] ?? 0);
    extraHrs[mKey] = (extraHrs[mKey] ?? 0) + hours;
    return { wk, r, pay, ...priceJob(pay, undefined, mHrs) };
  });
  // open-ended series: price one cycle (week / 2 weeks), not the 26-week generation horizon
  const openEnded = recurring && !draft.endDate;
  const cycleEnd = (() => { const d = new Date((draft.date || "1970-01-01") + "T00:00:00"); d.setDate(d.getDate() + (recurrence === "biweekly" ? 14 : 7)); return d; })();
  const shownPrices = openEnded ? occPrices.filter((_, i) => new Date(occDates[i] + "T00:00:00") < cycleEnd) : occPrices;
  const total = +shownPrices.reduce((s, p) => s + p.customerTotal, 0).toFixed(2);
  const feeTotal = +shownPrices.reduce((s, p) => s + p.commission, 0).toFixed(2);
  const regularFeeTotal = +shownPrices.reduce((s, p) => s + p.regularCommission, 0).toFixed(2);
  const feeSaving = +(regularFeeTotal - feeTotal).toFixed(2);
  const promo = feeSaving > 0 ? activeFeePromo("customers") : null;
  const groups = [false, true].map((wk) => {
    const ps = shownPrices.filter((p) => p.wk === wk);
    return { wk, count: ps.length, r: ps[0]?.r ?? 0, pay: ps[0]?.pay ?? 0 };
  }).filter((g) => g.count > 0);
  const fmtD = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso + "T00:00:00").toLocaleDateString(LOCALE, o);
  const slot = (() => {
    const time = draft.time || "11:00";
    const [h, m] = time.split(":").map(Number);
    const endMin = h * 60 + (m || 0) + Math.round(hours * 60);
    const end = `${String(Math.floor(endMin / 60) % 24).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
    const range = `${time} – ${end}`.replace(/ /g, " ");
    const hrs = tn(hours, "{n} hour", "{n} hours").replace(/ /g, " ");
    if (!draft.date) return null;
    if (recurring) {
      const keys = WD_ORDER.filter((d) => (draft.recurDays || []).includes(d));
      const names = keys.map((d) => new Date(2024, 0, 1 + WD_ORDER.indexOf(d)).toLocaleDateString(LOCALE, { weekday: "short" }));
      const days = names.length > 1 ? t("{a} & {b}", { a: names.slice(0, -1).join(", "), b: names[names.length - 1] }) : names[0] || "";
      const from = t("from {date}", { date: fmtD(draft.date, { day: "numeric", month: "short" }) }).replace(/ /g, " ");
      return {
        recurring: true as const, month: "", day: "",
        title: recurrence === "weekly" ? t("Every {days}", { days }) : t("Every 2 weeks · {days}", { days }),
        sub: [range, hrs, from].join(" · "),
      };
    }
    return {
      recurring: false as const,
      month: fmtD(draft.date, { month: "short" }).replace(".", ""),
      day: String(new Date(draft.date + "T00:00:00").getDate()),
      title: fmtD(draft.date, { weekday: "long", day: "numeric", month: "long" }),
      sub: `${range} · ${hrs}`,
    };
  })();
  const allReviews = reviewsFor(cleaner.id);
  // users.customer_reviews_count is trigger-maintained from the reviews table, but
  // the rows need an auth session to load (RLS) — take the larger so both agree.
  const reviewCount = Math.max(allReviews.length, cleaner.reviewsCount);
  const languages = cleaner.languages ?? [];

  const decision = autoAcceptDecision(
    cleaner.id, draft.date || "", draft.time || "11:00", hours, bookings,
    Date.now(), cleaner
  );

  async function confirm() {
    // a ref, not state: two taps in the same frame both see busy=false
    if (submitting.current) return;
    // safety: never book without a real saved property
    if (!addresses.length || !addresses.some((a) => a.id === draft.addrId)) { setPropOpen(true); return; }
    if (!validatePhone(userPhone).ok) { setReviewOpen(false); setPhoneDraft(userPhone); setPhoneErr(""); setPhoneOpen(true); return; }
    submitting.current = true;
    setReviewOpen(false);
    setBusy(true);
    try { await placeBooking(); } finally { submitting.current = false; setBusy(false); }
  }

  async function placeBooking() {
    const time = draft.time || "11:00";
    const seriesId = recurrence !== "none" ? crypto.randomUUID() : undefined;
    const prop = addresses.find((a) => a.id === draft.addrId);
    const newBookings: Booking[] = [];
    const newJobs: Job[] = [];

    const extraHrs: Record<string, number> = {}; // earlier occurrences of this series count toward the tier
    occDates.forEach((d, i) => {
      const bid = crypto.randomUUID();
      const jid = crypto.randomUUID();
      const wknd = isWeekend(d);
      const r = urgent ? +((wknd ? cleaner!.rateWeekend : cleaner!.rateWeekday) * 1.2).toFixed(2) : (wknd ? cleaner!.rateWeekend : cleaner!.rateWeekday);
      const dec = autoAcceptDecision(cleaner!.id, d, time, hours, bookings, Date.now(), cleaner!);
      const auto = dec.decision === "auto";
      const basePay = +(r * hours).toFixed(2);
      const mHrs = customerMonthHours(myBookings, d) + (extraHrs[d.slice(0, 7)] ?? 0);
      extraHrs[d.slice(0, 7)] = (extraHrs[d.slice(0, 7)] ?? 0) + hours;
      const { commission, cleanerPay, customerTotal } = priceJob(basePay, undefined, mHrs);

      newBookings.push({
        id: bid,
        cleanerId: cleaner!.id,
        cleanerName: cleaner!.name,
        cleanerPhoto: cleaner!.photo,
        addressNickname: draft.addressNickname || "My place",
        address: draft.address || "",
        addressId: prop?.id,
        date: d,
        time,
        durationHours: hours,
        ratePerHour: r,
        total: customerTotal,
        commission,
        cleanerPay,
        scope: draft.scope || "whole",
        status: auto ? "confirmed" : "awaiting",
        jobId: jid,
        // Link to the guest stay only for a single-date turnaround (i === 0);
        // a recurring series isn't tied to one checkout.
        externalBookingId: i === 0 ? draft.externalBookingId : undefined,
        createdAt: Date.now(),
        ...(auto ? { confirmedAt: Date.now() } : {}),
        recurring: recurrence !== "none",
        recurrence,
        recurDays: draft.recurDays || [],
        seriesId,
        cardId,
        urgent,
      });

      newJobs.push({
        id: jid,
        customerName: userName || "You (customer)",
        customerPhone: userPhone || undefined,
        customerRating: customerRep.reviewsCount > 0 ? customerRep.rating : undefined,
        customerReviewsCount: customerRep.reviewsCount,
        customerCancellations: customerRep.cancellations ?? 0,
        type: "Residential",
        propertyType: prop?.propertyType ?? "apartment",
        apartmentNumber: prop?.apartmentNumber,
        floor: prop?.floor,
        address: draft.address || "",
        date: d,
        time,
        durationHours: hours,
        ratePerHour: r,
        cleanerPay,
        bedrooms: prop?.bedrooms ?? 0, bathrooms: prop?.bathrooms ?? 0,
        kitchens: prop?.kitchens ?? 0, commonRooms: prop?.commonRooms ?? 0,
        distanceFromHomeKm: 0, distanceFromPrevKm: null,
        lat: prop?.lat, lng: prop?.lng,
        status: auto ? "approved" : "pending",
        cleanerId: cleaner!.id,
        // route the job to the real agent account when booking one (mock -> null)
        cleanerUid: isRealAgent ? cleaner!.id : undefined,
        bookingId: bid,
        autoAccepted: auto,
        // timeline: alert raised now; auto-accepted jobs are resolved immediately
        alertedAt: Date.now(),
        ...(auto ? { respondedAt: Date.now(), response: "accepted" as const } : {}),
      });
    });

    addBookings(newBookings);
    // Await the job INSERT before notifying the agent. notify-user verifies the
    // job row server-side (customer_uid = caller, cleaner_uid = target); firing
    // the alert before the row commits 403s → the agent never gets the push.
    await addJobs(newJobs);
    // Alert the agent side: auto-accepted = a confirmed job, otherwise a request
    // awaiting their approval.
    const first = newJobs[0];
    const anyAuto = newJobs.some((j) => j.autoAccepted);
    const n = newBookings.length;
    // Alert the agent. For a REAL agent, deliver the notification into THEIR row
    // via the notify-user Edge Function (RLS blocks the customer from writing it
    // directly). For a mock cleaner there's no real account, so keep the local
    // notify (harmless, lands in this session only).
    const agentNotif = {
      id: crypto.randomUUID(),
      audience: "agent" as const, kind: "booking_new" as const, jobId: first.id,
      title: anyAuto ? "New booking" : "New booking request",
      body: `${userName || "A customer"} booked ${n > 1 ? `${n} cleanings` : `a cleaning`} · ${draft.addressNickname || draft.address || "their place"} · ${fmtDate(occDates[0], false, "en-GB")} ${first.time}.`,
      read: false, createdAt: Date.now(),
    };
    if (isRealAgent && cleaner!.id) {
      void notifyUser(cleaner!.id, agentNotif);
    } else {
      notify({ audience: agentNotif.audience, kind: agentNotif.kind, jobId: agentNotif.jobId, title: agentNotif.title, body: agentNotif.body });
    }

    // customer-facing confirmation (in-app + push) so they know it's placed
    const where = draft.addressNickname || draft.address || "your place";
    const whenTxt = `${fmtDate(occDates[0], true, "en-GB")} at ${first.time}`;
    notify({
      audience: "customer", kind: anyAuto ? "booking_accepted" : "booking_new",
      bookingId: newBookings[0].id,
      title: anyAuto ? "Booking confirmed" : "Booking requested",
      body: anyAuto
        ? `Your cleaning with ${cleaner!.name} · ${where} · ${whenTxt} is confirmed.`
        : `Request sent to ${cleaner!.name} for ${where} · ${whenTxt}. You'll be notified when they respond.`,
    });
    // branded email confirmation to the customer
    const total = newBookings.reduce((s, b) => s + b.total, 0);
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const custRows = [
      { label: "Cleaner", value: cleaner!.name },
      { label: n > 1 ? "Cleanings" : "Service", value: n > 1 ? `${n} cleanings` : "Cleaning" },
      { label: "Where", value: where },
      { label: "When", value: whenTxt },
      { label: "Total", value: `€${total.toFixed(2)}` },
    ];
    sendEmail({
      subject: anyAuto ? "Your booking is confirmed" : "We received your booking request",
      heading: anyAuto ? "Your cleaning is confirmed" : "Booking request received",
      greeting: `Hi ${userName || "there"},`,
      intro: anyAuto
        ? `Great news: ${cleaner!.name} is booked to clean ${where}. Here are the details:`
        : `Thanks for your request. We've sent it to ${cleaner!.name} and you'll be notified as soon as they respond. Here are the details:`,
      rows: custRows,
      cta: { label: "View booking", url: `${origin}/bookings` },
      note: anyAuto ? undefined : "You're only charged after the cleaning is done. If the cleaner declines, any hold on your card is released.",
    });
    // branded email to the AGENT that a new job landed (real send, guarded server-side)
    if (isRealAgent && cleaner!.id) {
      // start + end datetime for the FIRST occurrence
      const endTime = addMinutesToTime(first.time, Math.round(hours * 60));
      const whenRange = `${fmtDate(occDates[0], true, "en-GB")} · ${first.time}–${endTime} (${hours}h)`;
      const fullAddr = draft.address || prop?.address || where;
      const propBits = prop
        ? [prop.bedrooms ? `${prop.bedrooms} bed` : null, prop.bathrooms ? `${prop.bathrooms} bath` : null,
           prop.kitchens ? `${prop.kitchens} kitchen` : null].filter(Boolean).join(" · ")
        : "";
      const agentPay = newJobs.reduce((s, j) => s + (j.cleanerPay ?? 0), 0);
      const agentRows = [
        { label: "Customer", value: userName || "A customer" },
        ...(userPhone ? [{ label: "Phone", value: userPhone }] : []),
        { label: "Address", value: fullAddr },
        ...(propBits ? [{ label: "Property", value: `${draft.scope === "partial" ? "Partial · " : ""}${propBits}` }] : []),
        { label: "When", value: whenRange },
        ...(n > 1 ? [{ label: "Occurrences", value: `${n} cleanings (${recurrence})` }] : []),
        { label: "You'll earn", value: `€${agentPay.toFixed(2)}${n > 1 ? " total" : ""}` },
        { label: "Status", value: anyAuto ? "Confirmed, on your schedule" : "Awaiting your response" },
      ];
      void sendEmailToUser(cleaner!.id, first.id, {
        subject: anyAuto ? "New cleaning job added" : "New booking request",
        heading: anyAuto ? "You have a new cleaning job" : "New booking request",
        greeting: `Hi ${cleaner!.name},`,
        intro: `${userName || "A customer"} ${anyAuto ? "booked you" : "requested you"} for ${n > 1 ? `${n} cleanings` : "a cleaning"}.${anyAuto ? " It's on your schedule, see the details below." : " Please review and accept or decline in the app."}`,
        rows: agentRows,
        cta: { label: anyAuto ? "View job" : "Review request", url: `${origin}/jobs` },
        note: anyAuto ? "Please arrive on time. You can view directions and contact details in the app." : "Respond promptly, requests expire if not accepted in time.",
      });
    }
    // booking placed — drop the in-progress form so a later Book starts fresh
    sessionStorage.removeItem("book-form");
    // if this was a rebook of a cancelled booking, dismiss that cancelled one so
    // it drops off the cancelled view (a new booking replaced it).
    const replaces = sessionStorage.getItem("replaces-booking");
    if (replaces) {
      sessionStorage.removeItem("replaces-booking");
      dismissBooking(replaces);
      notify({
        audience: "customer", kind: "booking_accepted", bookingId: newBookings[0].id,
        title: "Rebooked",
        body: `Your cancelled cleaning at ${where} was replaced with a new booking · ${whenTxt}.`,
      });
    }
    nav("/confirmed/" + newBookings[0].id);
  }

  // must own a property AND have a valid draft address (not a stale one) to book
  const hasProperty = addresses.length > 0;
  const draftAddrValid = !!draft.address && addresses.some((a) => a.id === draft.addrId);
  const hasAddr = hasProperty && draftAddrValid;
  const needsSlot = !draft.date || hours <= 0;
  const canBook = hasAddr && !needsSlot;
  const ctaLabel = decision.decision === "auto" ? t("Confirm booking") : t("Request booking");
  // Card holds expire after ~7 days, so a clean further out is reserved
  // HOLD_DAYS before instead of at booking (card is verified now).
  const HOLD_DAYS = 6;
  const daysUntilFirst = occDates[0] ? Math.ceil((new Date(occDates[0] + "T00:00:00").getTime() - Date.now()) / 86400000) : 0;
  const holdCopy = recurring
    ? t("Each clean is reserved on your card {n} days before and charged only after it's done", { n: HOLD_DAYS })
    : daysUntilFirst <= HOLD_DAYS
      ? t("€{amt} reserved on your card now, charged only after the clean", { amt: total.toFixed(2) })
      : t("Card verified now · €{amt} reserved {n} days before, charged only after the clean", { amt: total.toFixed(2), n: HOLD_DAYS });
  const ctaSub = openEnded ? (recurrence === "biweekly" ? t("per 2 weeks") : t("per week")) : recurring ? tn(occDates.length, "{n} cleaning", "{n} cleanings") : tn(hours, "{n} hour", "{n} hours");

  return (
    <div className="pad pad--cta">
      <div className="clhead clhead--sticky"><BackButton iconOnly /></div>

      <div className="row" style={{ alignItems: "flex-start" }}>
        <Avatar photoUrl={cleaner.photoUrl} emoji={cleaner.photo} name={cleaner.name} className="avatar lg cdhead__av" />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="between" style={{ gap: 8 }}>
            <div className="cdhead__name">{cleaner.name}</div>
            <button className={"heart" + (favourites.includes(cleaner.id) ? " on" : "")} style={{ fontSize: 22 }}
              onClick={() => toggleFavourite(cleaner.id)}>{favourites.includes(cleaner.id) ? <Heart size={18} fill="currentColor" /> : <Heart size={18} />}</button>
          </div>
          {cleaner.companyName && (
            <div className="cobadge cobadge--row">{cleaner.companyLogo && <img src={cleaner.companyLogo} alt="" />}{t("Works for {company}", { company: cleaner.companyName })}</div>
          )}
          {languages.length > 0 && (
            <div className="cdlangs">
              <Languages size={13} aria-hidden="true" />
              <span>{t("Speaks {langs}", { langs: languages.map((l) => t(l)).join(", ") })}</span>
            </div>
          )}
          <div className="row" style={{ gap: 8, marginTop: 4, flexWrap: "wrap" }}>
            {reviewCount > 0 ? (
              <button className="cdrating" onClick={() => setShowReviews(true)}>
                <span className="stars"><Star size={14} fill="currentColor" strokeWidth={0} style={{ verticalAlign: "-2px" }} /> {cleaner.rating.toFixed(1)}</span>
                <span className="cdrating__n">{tn(reviewCount, "{n} review", "{n} reviews")}</span>
                <ChevronRight size={13} aria-hidden="true" />
              </button>
            ) : (
              <span className="tiny muted">{t("No reviews yet")}</span>
            )}
            {cleaner.jobsDone > 0 && (
              <span className="tiny muted">· {tn(cleaner.jobsDone, "{n} cleaning", "{n} cleanings", { n: cleaner.jobsDone.toLocaleString(LOCALE) })}</span>
            )}
            {cleanerBadges(cleaner).slice(0, 1).map((b) => (
              <button key={b.label} type="button" className={"minibadge lvtag " + b.cls} onClick={() => setShowLevels(true)}>{t(b.label)}</button>
            ))}
          </div>
          {(() => {
            const cr = cleanerCancelRate(cleaner.jobsDone, cleaner.cancellations ?? 0);
            if (!cr) return null;
            const pct = Math.round(cr.rate * 100);
            return (
              <div className="reliability" style={{ marginTop: 5 }}>{t("{pct}% cancellation rate", { pct })}</div>
            );
          })()}
        </div>
      </div>

      {(slot || draft.addressNickname || hours > 0) && <>
      <div className="h2" style={{ marginTop: 18 }}>{t("Your booking")}</div>
      <div className="clsum">
        {slot && (
          <button className="clsum__slot" onClick={() => nav("/book")} aria-label={t("Edit")}>
            <span className="clsum__tile">{slot.recurring ? <Repeat size={20} strokeWidth={2.4} /> : <><span className="clsum__mon">{slot.month}</span><span className="clsum__day">{slot.day}</span></>}</span>
            <span className="clsum__txt"><span className="clsum__title">{slot.title}</span><span className="clsum__sub">{slot.sub}</span></span>
            <span className="clsum__edit"><Pencil size={14} /></span>
          </button>
        )}
        {draft.addressNickname && (
          <div className="cdprop">
            <MapPin size={16} aria-hidden="true" />
            <span className="cdprop__txt"><b>{draft.addressNickname}</b>{draft.address && <span>{draft.address}</span>}</span>
          </div>
        )}
        {hours > 0 && <div className="cdprice">
          {groups.map((g) => (
            <div key={String(g.wk)} className="between">
              <span className="muted tiny">{t(recurring ? (g.wk ? "Weekend clean ({rate} × {h}h)" : "Weekday clean ({rate} × {h}h)") : "Cleaning ({rate} × {h}h)", { rate: g.r, h: hours })}</span>
              <b>€{g.pay.toFixed(2)}{recurring && g.count > 1 && <span className="muted"> × {g.count}</span>}</b>
            </div>
          ))}
          {monetisationEnabled() && (
            <div className="between">
              <span className="muted tiny">{t("Service fee")}</span>
              {feeSaving > 0 ? (
                <span className="feewas">
                  <s>€{regularFeeTotal.toFixed(2)}</s>
                  <b>{feeTotal > 0 ? `€${feeTotal.toFixed(2)}` : t("Free")}</b>
                </span>
              ) : <b>€{feeTotal.toFixed(2)}</b>}
            </div>
          )}
          {monetisationEnabled() && feeSaving > 0 && (
            <div className="feesave">
              <BadgePercent size={12} strokeWidth={2.4} />
              {promo?.label && <span className="feesave__lbl">{promo.label} ·</span>}
              <b>{t("You save €{amt}", { amt: feeSaving.toFixed(2) })}</b>
            </div>
          )}
          <div className="divider" />
          <div className="between">
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <b>{openEnded ? (recurrence === "biweekly" ? t("Per 2 weeks") : t("Per week")) : t("Total")}</b>
              {(decision.decision === "auto"
                ? <span className="confbadge ok"><Check size={12} aria-hidden="true" />{t("Instant confirmation")}</span>
                : <span className="confbadge wait"><Clock size={12} aria-hidden="true" />{t("Needs approval")}</span>)}
            </div>
            <span className="price">€{total.toFixed(2)}</span>
          </div>
          {recurring && (
            <div className="tiny muted cdprice__series">
              {openEnded
                ? t("Ongoing, no end date · cancel anytime")
                : <>{tn(occDates.length, "{n} cleaning", "{n} cleanings")} · {t("until {date}", { date: fmtD(occDates[occDates.length - 1], { day: "numeric", month: "short", year: "numeric" }) })}</>}
            </div>
          )}
        </div>}
      </div>
      </>}

      {hours <= 0 && <>
      <div className="h2" style={{ marginTop: 18 }}>{t("Rates")}</div>
      <div className="clsum">
        <div className="cdprice">
          <div className="between">
            <span className="muted tiny">{t("Weekday rate")}</span>
            <b>{t("{rate} / hour", { rate: `€${cleaner.rateWeekday.toFixed(2)}` })}</b>
          </div>
          <div className="between">
            <span className="muted tiny">{t("Weekend rate")}</span>
            <b>{t("{rate} / hour", { rate: `€${cleaner.rateWeekend.toFixed(2)}` })}</b>
          </div>
          {(() => {
            const now = new Date();
            const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            const todayISO = iso(now);
            const tomorrowISO = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
            const exDate = draft.date || todayISO;
            const wk = isWeekend(exDate);
            const ex = priceJob(+((wk ? cleaner.rateWeekend : cleaner.rateWeekday) * exHours).toFixed(2), undefined, customerMonthHours(myBookings, exDate));
            const rateNote = wk ? t("weekend rate") : t("weekday rate");
            const num = (h: number) => h.toLocaleString(LOCALE);
            const sizes = [
              { label: t("1-bed apartment"), bedrooms: 1, bathrooms: 1 },
              { label: t("2-bed apartment"), bedrooms: 2, bathrooms: 1 },
              { label: t("3-bed apartment"), bedrooms: 3, bathrooms: 2 },
            ].map((s) => ({ ...s, est: estimateCleaningHours({ propertyType: "apartment", bedrooms: s.bedrooms, bathrooms: s.bathrooms, kitchens: 1, commonRooms: 1 }) }));
            const next = (() => {
              const earliest = now.getTime() + getConfig().booking.noticeHours * 3600_000;
              for (let i = 0; i < 14; i++) {
                const date = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
                for (let m = 6 * 60; m + exHours * 60 <= 22 * 60; m += 30) {
                  const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
                  if (new Date(`${date}T${time}:00`).getTime() < earliest) continue;
                  if (isCleanerFree(cleaner.id, [date], time, exHours, bookings, undefined, cleaner)) return { date, time };
                }
              }
              return null;
            })();
            const nextDay = next && (next.date === todayISO ? t("Today") : next.date === tomorrowISO ? t("Tomorrow") : fmtD(next.date, { weekday: "short", day: "numeric", month: "short" }));
            return <>
              <div className="divider" />
              <div className="chips" style={{ marginBottom: 8 }}>
                {EX_HOUR_OPTIONS.map((h) => (
                  <button key={h} type="button" className={`chip${h === exHours ? " active" : ""}`} onClick={() => setExHours(h)}>{t("{n}h", { n: h })}</button>
                ))}
              </div>
              <div className="between">
                <span className="muted tiny">{exDate === todayISO
                  ? t("Example: {h}-hour clean today ({rate})", { h: exHours, rate: rateNote })
                  : t("Example: {h}-hour clean on {day} ({rate})", { h: exHours, day: fmtD(exDate, { weekday: "long" }), rate: rateNote })}</span>
                <span className="price">€{ex.customerTotal.toFixed(2)}</span>
              </div>
              {monetisationEnabled() && <div className="tiny muted cdprice__series">{t("Includes service fee · final price shown before you book")}</div>}
              <div className="divider" />
              <div className="tiny" style={{ fontWeight: 700, marginBottom: 4 }}>{t("How many hours do I need?")}</div>
              {sizes.map((s) => (
                <div key={s.label} className="between">
                  <span className="muted tiny">{s.label}</span>
                  <span className="tiny">{t("≈ {min}–{max} h", { min: num(s.est.min), max: num(s.est.max) })}</span>
                </div>
              ))}
              <div className="divider" />
              <div className="between">
                <span className="muted tiny" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Clock size={13} />{t("Next free for {h}h", { h: exHours })}</span>
                <b className="tiny">{next ? `${nextDay}, ${next.time}` : t("Nothing in the next 2 weeks")}</b>
              </div>
            </>;
          })()}
        </div>
      </div>
      </>}

      {!guest && canBook && isRealAgent && !pushPromptOff && (pushHealth === "denied" || pushHealth === "needs_install"
        || (pushHealth === "off" && !(typeof Notification !== "undefined" && Notification.permission === "granted"))) && (
        <div style={{ marginTop: 12 }}>
          <PushSoftPrompt
            health={pushHealth}
            text="Turn on notifications so you don't miss your cleaner's reply"
            dismissLabel="Use email only"
            onDismiss={() => { localStorage.setItem("push-prompt-checkout", "email"); setPushPromptOff(true); }}
          />
        </div>
      )}

      {!guest && hasProperty && monetisationEnabled() ? (
        <>
          <div className="label">{t("Pay with")}</div>
          <PaymentPicker cards={cards} value={cardId} onChange={setCardId} allowAdd />
        </>
      ) : null}

      <div className={"cdcta" + (guest ? " cdcta--guest" : "")}>
        {guest ? (
          <>
            <div className="cdcta__hint"><Check size={13} strokeWidth={2.6} />{t("Your pick is saved while you sign up")}</div>
            <button className="btn" onClick={() => requireAccount("book", {
              cleanerId: cleaner.id,
              date: draft.date ?? "",
              time: draft.time ?? "",
              duration: Number(draft.duration) || 0,
            })}>{t("Create account to book")}</button>
          </>
        ) : canBook ? (
          <>
            <div className="cdcta__sum">
              <span className="cdcta__total">€{total.toFixed(2)}</span>
              <span className="cdcta__sub">{ctaSub}</span>
            </div>
            <button className="cdcta__btn" disabled={busy} onClick={() => setReviewOpen(true)}>
              <span>{busy ? t("Booking…") : ctaLabel}</span>
              <span className="cdcta__arrow"><ArrowRight size={17} strokeWidth={2.6} /></span>
            </button>
          </>
        ) : hasAddr ? (
          <button className="btn" onClick={() => nav("/book")}>{t("Pick a date")}</button>
        ) : (
          <button className="btn" onClick={() => setPropOpen(true)}>{t("Add a property")}</button>
        )}
      </div>

      {propOpen && (
        <PropertySheet portal editing={null} onClose={() => setPropOpen(false)} onSaved={(a) => {
          sessionStorage.setItem("booking-draft", JSON.stringify({ ...draft, addrId: a.id, addressNickname: a.nickname, address: a.address, city: cityFromAddress(a.address) }));
        }} />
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
                setUserPhone(v.e164); setPhoneOpen(false); setReviewOpen(true);
              }}>{t("Save")}</button>
          </div>
        </div>,
        document.querySelector(".phone") ?? document.body,
      )}

      {reviewOpen && createPortal(
        <div className="modal__backdrop" onClick={() => setReviewOpen(false)}>
          <div className="modal cdconfirm" onClick={(e) => e.stopPropagation()}>
            <div className="cdconfirm__head">
              <div className="between" style={{ marginBottom: 2 }}>
                <b style={{ fontSize: 18 }}>{t("Before you book")}</b>
                <button className="iconbtn" onClick={() => setReviewOpen(false)} aria-label={t("Close")}><X size={16} /></button>
              </div>
              <div className="tiny muted">
                {t("Cleaner")}: {cleaner.name}{cleaner.companyName ? ` · ${cleaner.companyName}` : ""}{slot ? ` · ${slot.title}` : ""}
              </div>
            </div>

            <div className="cdconfirm__body">
            <div className="cdconfirm__key">
              <span className="cdconfirm__keyic"><Package size={20} /></span>
              <span className="cdconfirm__keytxt">
                <b>{t("Have your cleaning products ready")}</b>
                <span>{t("Cleaners don't bring supplies. Please provide products, tools and equipment (mop, vacuum, cloths).")}</span>
              </span>
            </div>

            <div className="cdconfirm__list">
              {decision.decision !== "auto" && (
                <div className="cdconfirm__row">
                  <span className="cdconfirm__ic wait"><Clock size={15} /></span>
                  <span>{monetisationEnabled()
                    ? t("Needs {name}'s approval · if they decline, the hold is released", { name: cleaner.name.split(" ")[0] })
                    : t("Needs {name}'s approval, you'll be notified", { name: cleaner.name.split(" ")[0] })}</span>
                </div>
              )}
              {monetisationEnabled() && (
                <div className="cdconfirm__row">
                  <span className="cdconfirm__ic"><Euro size={15} /></span>
                  <span>{holdCopy}</span>
                </div>
              )}
              {urgent && (
                <div className="cdconfirm__row">
                  <span className="cdconfirm__ic wait"><AlertCircle size={15} /></span>
                  <span>{t("Urgent booking · +20% applied")}</span>
                </div>
              )}
              <div className="cdconfirm__row">
                <span className="cdconfirm__ic"><Undo2 size={15} /></span>
                <span>{t("Free cancellation up to 24h before · later cancels may incur a fee")}</span>
              </div>
            </div>
            </div>

            <div className="cdconfirm__foot">
            <div className="cdconfirm__total">
              <span className="cdconfirm__amt">
                <span className="muted tiny">{openEnded ? (recurrence === "biweekly" ? t("Per 2 weeks") : t("Per week")) : t("Total")}</span>
                <b>€{total.toFixed(2)}</b>
                {monetisationEnabled() && feeSaving > 0 && (
                  <span className="feesave__mini"><BadgePercent size={12} strokeWidth={2.6} />{t("You save €{amt}", { amt: feeSaving.toFixed(2) })}</span>
                )}
              </span>
              {monetisationEnabled() && (() => {
                const card = cards.find((c) => c.id === cardId);
                const w = walletId();
                return (
                  <span className="cdconfirm__pay">
                    <BrandIcon brand={card ? card.brand : w} />
                    <span className="tiny muted">{card ? `•••• ${card.last4}` : WALLET_LABEL[w]}</span>
                  </span>
                );
              })()}
            </div>

            <button className="cdcta__btn cdcta__btn--full" disabled={busy} onClick={() => void confirm()}>
              <span>{busy ? t("Booking…") : ctaLabel}</span>
              <span className="cdcta__arrow"><Check size={17} strokeWidth={2.8} /></span>
            </button>
            </div>
          </div>
        </div>,
        document.querySelector(".phone") ?? document.body
      )}

      {showReviews && createPortal(
        <div className="modal__backdrop" onClick={() => setShowReviews(false)}>
          <div className="modal revsheet" onClick={(e) => e.stopPropagation()}>
            <div className="revsheet__head">
              <b className="revsheet__title">{t("Reviews")}</b>
              <button className="iconbtn" onClick={() => setShowReviews(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="revsheet__sum">
              <span className="revsheet__num">{cleaner.rating.toFixed(1)}</span>
              <span className="rvstars">{starRow(cleaner.rating, 13)}</span>
              <span className="tiny muted">· {tn(reviewCount, "{n} review", "{n} reviews")}</span>
            </div>
            <div className="revsheet__list">
              {allReviews.map((r) => (
                <div key={r.id} className="revcard" onClick={() => setOpenReview(r)}>
                  <div className="revcard__top">
                    <span className="revcard__init">{(r.author.trim()[0] || "?").toUpperCase()}</span>
                    <span className="revcard__who">
                      <b>{r.author}</b>
                      <span>{fmtDate(r.date, true)}</span>
                    </span>
                    <span className="rvstars">{starRow(r.rating, 13)}</span>
                  </div>
                  <div className="revcard__text clamp">{r.text}</div>
                </div>
              ))}
              {allReviews.length === 0 && (
                <div className="emptyjobs">
                  <Mascot mood="hehe" size={72} style={{ marginBottom: 10 }} />
                  <b style={{ fontSize: 15 }}>{t("No reviews yet.")}</b>
                  <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("Reviews appear here after completed cleanings.")}</p>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.querySelector(".phone") ?? document.body
      )}

      {showLevels && createPortal(
        <LevelExplainer level={(cleaner as { level?: number }).level ?? 1} name={cleaner.name.split(" ")[0]} onClose={() => setShowLevels(false)} />,
        document.querySelector(".phone") ?? document.body,
      )}

      {openReview && createPortal(
        <div className="modal__backdrop center revpop" onClick={() => setOpenReview(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="revpop__head">
              <span className="revpop__init">{(openReview.author.trim()[0] || "?").toUpperCase()}</span>
              <span className="revpop__who">
                <b>{openReview.author}</b>
                <span className="revpop__meta">
                  <span className="rvstars">{starRow(openReview.rating, 13)}</span>
                  <span>{fmtDate(openReview.date, true)}</span>
                </span>
              </span>
              <button className="revpop__close" onClick={() => setOpenReview(null)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="revpop__text">{openReview.text}</div>
          </div>
        </div>,
        document.querySelector(".phone") ?? document.body
      )}
    </div>
  );
}
