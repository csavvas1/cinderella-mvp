import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import { useStore } from "../../context/AppStore";
import BackButton from "../../components/BackButton";
import { ArrowRight, MapPin, MessageCircle, Phone, X } from "lucide-react";
import { t, tn, fmtDate, localized } from "../../lib/i18n";
import Mascot from "../../components/Mascot";
import RiveMascot from "../../components/RiveMascot";
import { AGENT_PUSH_GATE } from "../../lib/push";
import { usePushHealth } from "../../lib/usePushHealth";
import { PushHelp, PUSH_PAUSE_MSG, STAFF_PAUSE_MSG } from "../../components/PushGate";
import { useMyCompany } from "../business/shared";

const STATUS_LABEL: Record<string, string> = localized(() => ({
  pending: t("Pending"),
  approved: t("Accepted"),
  modified: t("Modified"),
  completed: t("Completed"),
  cancelled: t("Cancelled"),
  declined: t("Declined"),
}));

// Translate a sentence that wraps a bold value: {address} is left in place by
// t() (no var given) so it can be split around the <b>.
function splitAt(text: string, token: string): [string, string] {
  const i = text.indexOf(token);
  return i < 0 ? [text, ""] : [text.slice(0, i), text.slice(i + token.length)];
}

export default function JobDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { jobs, setJobStatus, acknowledgeJob, markJobSeen, myUid, createThread, isRealUser, requestPushPermission, accountKind } = useStore();
  // agent side: only surface a job assigned to THIS user as the cleaner. A
  // deep-link to a job the user merely booked as a customer must not open here.
  const j = jobs.find((x) => x.id === id && x.cleanerUid === myUid);
  const [confirm, setConfirm] = useState<"decline" | "cancel" | null>(null);
  const gateOn = AGENT_PUSH_GATE && isRealUser && j?.status === "pending";
  const pushHealth = usePushHealth(gateOn);
  const acceptBlocked = gateOn && pushHealth !== "ok";
  const companyName = useMyCompany(acceptBlocked && accountKind === "staff").data?.company?.name;
  // Opening ANY job clears its alert on the Jobs/agent tabs — once the agent has
  // seen the job, the "new" badge shouldn't linger regardless of what they tap
  // next (accepting/declining is still available, just no longer flagged as new).
  useEffect(() => {
    if (j && !j.seenByAgent) markJobSeen(j.id);
  }, [j?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!j) return (
    <div className="pad">
      <BackButton to="/agent/jobs" label={t("Back to jobs")} />
      <div className="emptyjobs">
        <RiveMascot mood="SadCry" size={88} style={{ marginBottom: 12 }} fallback={<Mascot mood="sad" size={88} />} />
        <b style={{ fontSize: 16 }}>{t("Job not available")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("It may have been cancelled or reassigned.")}</p>
        <button className="btn sm agent" style={{ marginTop: 14 }} onClick={() => nav("/agent/jobs")}>{t("See jobs")}</button>
      </div>
    </div>
  );

  // A "modified" job is an accepted job whose schedule the customer changed; it
  // behaves like an approved job here (proof photos, complete/cancel), plus an
  // acknowledge banner for the change.
  const isLive = j.status === "approved" || j.status === "modified";

  // cleaner keeps their full rate — the platform fee is paid by the customer on top
  const earn = (j.cleanerPay ?? j.ratePerHour * j.durationHours).toFixed(2);
  const endTime = (() => {
    const [hh, mm] = j.time.split(":").map(Number);
    const tot = hh * 60 + mm + Math.round(j.durationHours * 60);
    return `${String(Math.floor(tot / 60) % 24).padStart(2, "0")}:${String(tot % 60).padStart(2, "0")}`;
  })();
  const whenStr = `${fmtDate(j.date)} · ${j.time} - ${endTime} (${t("{n}h", { n: j.durationHours })})`;
  const todayISO = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const isJobDay = j.date === todayISO;
  // for now every home is a house or apartment; default apartment for old jobs
  const propType = j.propertyType ?? "apartment";
  const propLabel = propType === "house" ? t("House") : t("Apartment");
  const rooms = [
    j.bedrooms && t("{n} bed", { n: j.bedrooms }),
    j.bathrooms && t("{n} bath", { n: j.bathrooms }),
    j.kitchens && tn(j.kitchens, "{n} kitchen", "{n} kitchens"),
    j.commonRooms && tn(j.commonRooms, "{n} common room", "{n} common rooms"),
  ].filter(Boolean).join(" · ");
  // Prefer the exact customer-placed pin for directions; fall back to the address
  // text when no pin was set.
  const hasPin = j.lat != null && j.lng != null;
  const mapsUrl = hasPin
    ? `https://www.google.com/maps/search/?api=1&query=${j.lat},${j.lng}`
    : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(j.address);

  return (
    <div className="pad">
      <BackButton to="/agent/jobs" label={t("Back to jobs")} />

      <div className="between" style={{ alignItems: "center" }}>
        <h1 className="jd__name">{j.customerName}</h1>
        <span className={"badge " + (j.status === "approved" ? "green" : j.status === "pending" ? "amber" : j.status === "modified" ? "indigo" : "")}>
          {STATUS_LABEL[j.status] ?? j.status}
        </span>
      </div>
      <div className="muted" style={{ fontSize: 12, fontFamily: "monospace" }}>{t("Order")} #{(j.bookingId ?? j.id).slice(0, 8).toUpperCase()}</div>

      {j.status === "modified" && (
        <div className="card jd__card" style={{ borderLeft: "3px solid var(--indigo)" }}>
          <b style={{ fontSize: 14, color: "var(--indigo)" }}>{t("Customer changed this booking")}</b>
          <div style={{ height: 10 }} />
          {(() => {
            const rows: { label: string; from: string; to: string }[] = [];
            if (j.prevDate != null && j.prevDate !== j.date) rows.push({ label: t("Date"), from: fmtDate(j.prevDate), to: fmtDate(j.date) });
            if (j.prevTime != null && j.prevTime !== j.time) rows.push({ label: t("Time"), from: j.prevTime, to: j.time });
            if (j.prevDurationHours != null && j.prevDurationHours !== j.durationHours)
              rows.push({ label: t("Duration"), from: t("{n}h", { n: j.prevDurationHours }), to: t("{n}h", { n: j.durationHours }) });
            return rows.map((r) => (
              <div key={r.label} className="jd__diff">
                <span className="jd__diff-k">{r.label}</span>
                <span className="jd__diff-old">{r.from}</span>
                <span className="jd__diff-arrow"><ArrowRight size={14} /></span>
                <span className="jd__diff-new">{r.to}</span>
              </div>
            ));
          })()}
          <div style={{ height: 12 }} />
          <button className="btn agent" onClick={() => acknowledgeJob(j.id)}>{t("Acknowledge change")}</button>
        </div>
      )}

      {(() => {
        const lowRated = j.customerReviewsCount ? (j.customerRating ?? 0) < 3.5 : false;
        const label = !j.customerReviewsCount
          ? t("New customer · no ratings yet")
          : tn(j.customerReviewsCount, "{rating} rating · {n} review", "{rating} rating · {n} reviews", { rating: (j.customerRating ?? 0).toFixed(1) });
        const cancels = j.customerCancellations ?? 0;
        // flag a customer who cancels a lot so the cleaner knows before accepting
        const oftenCancels = cancels >= 3;
        const cancelLabel = tn(cancels, "{n} cancellation", "{n} cancellations");
        return (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }}>
            <span className={"badge " + (lowRated ? "amber" : "")}>
              {lowRated ? t("{label}, review before accepting", { label }) : label}
            </span>
            {cancels > 0 && (
              <span className={"badge " + (oftenCancels ? "red" : "")}>
                {oftenCancels ? t("{label}, cancels often", { label: cancelLabel }) : cancelLabel}
              </span>
            )}
          </div>
        );
      })()}

      <div className="card jd__card">
        <div className="jd__row"><span className="jd__k">{t("When")}</span><b className="jd__v">{whenStr}</b></div>
        <div className="divider" />
        <div className="jd__row"><span className="jd__k">{t("Property")}</span><b className="jd__v">{propLabel}</b></div>
        {rooms && (
          <div className="jd__row"><span className="jd__k">{t("Rooms")}</span><b className="jd__v">{rooms}</b></div>
        )}
        {propType === "apartment" && j.apartmentNumber && (
          <div className="jd__row"><span className="jd__k">{t("Unit")}</span><b className="jd__v">{j.floor ? t("{unit} · Floor {floor}", { unit: j.apartmentNumber, floor: j.floor }) : j.apartmentNumber}</b></div>
        )}
        <div className="jd__row"><span className="jd__k">{t("Address")}</span><b className="jd__v">{j.address}</b></div>
        <div className="divider" />
        <div className="jd__row"><span className="jd__k">{t("You earn")}</span><span className="price">€{earn}</span></div>
      </div>

      {j.status !== "completed" && (
        <a className="actionbtn" style={{ marginTop: 12 }} href={mapsUrl} target="_blank" rel="noreferrer">
          <span className="actionbtn__ic"><MapPin size={18} /></span>
          <span>{t("Open in Maps")}</span>
        </a>
      )}

      {/* Message the customer — mirrors the maps button, and (like maps) only
          while the job is still active. After completion, messaging closes. */}
      {j.status !== "completed" && j.customerUid && j.cleanerUid && j.customerUid !== j.cleanerUid && (
        <button className="actionbtn actionbtn--msg" style={{ marginTop: 10 }}
          onClick={async () => {
            const tid = await createThread(j.customerUid!, j.cleanerUid!, j.id, `Cleaning · ${fmtDate(j.date, true, "en-GB")}`);
            if (tid) nav("/messages?thread=" + tid);
          }}>
          <span className="actionbtn__ic"><MessageCircle size={18} /></span>
          <span>{t("Message customer")}</span>
        </button>
      )}

      <div style={{ height: 18 }} />
      {acceptBlocked && pushHealth !== "checking" && (
        <div className="pushhelp" style={{ marginBottom: 12 }} role="alert">
          <b>{t("You can't accept jobs right now")}</b>
          <p className="sub" style={{ margin: "4px 0 0" }}>{companyName ? t(STAFF_PAUSE_MSG, { company: companyName }) : t(PUSH_PAUSE_MSG)}</p>
          <PushHelp health={pushHealth} />
          {pushHealth === "off" && (
            <button className="btn sm agent" style={{ marginTop: 10 }} onClick={() => { void requestPushPermission(); }}>
              {t("Turn on notifications")}
            </button>
          )}
        </div>
      )}
      {j.status === "pending" ? (
        <div className="row" style={{ gap: 10 }}>
          <button className="btn danger grow" onClick={() => setConfirm("decline")}>
            {t("Decline")}
          </button>
          <button className="btn agent grow" disabled={acceptBlocked}
            onClick={() => { if (acceptBlocked) return; setJobStatus(j.id, "approved"); nav("/agent/jobs"); }}>
            {t("Accept job")}
          </button>
        </div>
      ) : isLive ? (
        <>
          {/* call only on the day of the job, and only if we have a number */}
          {isJobDay && j.customerPhone && (
            <a className="actionbtn actionbtn--call" style={{ marginBottom: 10 }} href={`tel:${j.customerPhone.replace(/[^\d+]/g, "")}`}>
              <span className="actionbtn__ic"><Phone size={17} /></span>
              <span>{t("Call customer")}</span>
            </a>
          )}
          <button className="actionbtn actionbtn--cancel" onClick={() => setConfirm("cancel")}>
            <span className="actionbtn__ic"><X size={18} /></span>
            <span>{t("Cancel job")}</span>
          </button>
        </>
      ) : null}

      {confirm && createPortal(
        <div className="modal__backdrop" onClick={() => setConfirm(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="jd-confirm-title" onClick={(e) => e.stopPropagation()}>
            <div style={{ textAlign: "center", marginBottom: 6 }}>
              <b id="jd-confirm-title" style={{ fontSize: 18 }}>{confirm === "cancel" ? t("Cancel this job?") : t("Decline this request?")}</b>
            </div>
            <p className="sub" style={{ textAlign: "center" }}>
              {(() => {
                const [pre, post] = splitAt(confirm === "cancel"
                  ? t("The customer will be notified that you can no longer clean {address} on {date} at {time}. Frequent cancellations can affect your standing.", { date: fmtDate(j.date), time: j.time })
                  : t("The customer will be told you can't take the cleaning at {address} on {date} at {time}.", { date: fmtDate(j.date), time: j.time }), "{address}");
                return <>{pre}<b>{j.address}</b>{post}</>;
              })()}
            </p>
            <div style={{ height: 8 }} />
            <button className="btn danger" onClick={() => { setJobStatus(j.id, "declined"); setConfirm(null); nav("/agent/jobs"); }}>
              {confirm === "cancel" ? t("Cancel the job") : t("Decline")}
            </button>
            <div style={{ height: 8 }} />
            <button className="btn secondary" onClick={() => setConfirm(null)}>{confirm === "cancel" ? t("Keep the job") : t("Go back")}</button>
          </div>
        </div>,
        document.querySelector(".phone") ?? document.body
      )}
    </div>
  );
}
