import { useNavigate, useParams } from "react-router-dom";
import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../context/AppStore";
import { priceJob, monetisationEnabled } from "../../data/platform";
import Mascot from "../../components/Mascot";
import RiveMascot, { preloadRive } from "../../components/RiveMascot";
import { t, fmtDate } from "../../lib/i18n";
import { feel, reducedMotion } from "../../lib/feel";

// Brand teal, sun, coral. Positions are fixed per index so re-renders don't reshuffle.
const BRAND = ["#0e7c7b", "#ffc94d", "#e8603c"];
const FALL = Array.from({ length: 42 }, (_, i) => {
  const r = (n: number) => (((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1) + 1) % 1;
  return {
    left: `${(r(1) * 100).toFixed(1)}%`,
    background: BRAND[i % 3],
    "--drift": `${Math.round((r(2) - 0.5) * 120)}px`,
    "--spin": `${Math.round(360 + r(3) * 540) * (i % 2 ? 1 : -1)}deg`,
    animationDuration: `${(1.5 + r(4) * 0.7).toFixed(2)}s`,
    animationDelay: `${Math.round(r(5) * 350)}ms`,
  } as CSSProperties;
});

export default function Confirmed() {
  const { id } = useParams();
  const nav = useNavigate();
  const { bookings } = useStore();
  const b = bookings.find((x) => x.id === id);

  const awaiting = b?.status === "awaiting";
  const booked = b?.status === "confirmed" || b?.status === "upcoming";
  const [still] = useState(reducedMotion);
  // Celebrate once per booking: back-navigation or reload shows the calm end state.
  const [seen] = useState(() => !!id && sessionStorage.getItem(`cel:${id}`) === "1");
  const [party, setParty] = useState(false);
  useEffect(() => {
    if (!booked || seen || !id) return;
    sessionStorage.setItem(`cel:${id}`, "1");
    feel("booked");
    setParty(true);
    const tm = setTimeout(() => setParty(false), 2600);
    return () => clearTimeout(tm);
  }, [booked, seen, id]);
  useEffect(() => { if (awaiting && !still) preloadRive().catch(() => {}); }, [awaiting, still]);
  const calm = still || seen || !booked;
  const host = document.querySelector(".phone") ?? document.body;
  const jump = (
    <>
      <span className="celebrate__shadow" />
      <span className="celebrate__fly">
        <Mascot mood="jump" size={110} shadow={false} className="celebrate__msc" />
      </span>
    </>
  );

  if (!b) {
    return (
      <div className="pad fadein">
        <div className="emptyjobs" style={{ paddingTop: 48 }}>
          <RiveMascot mood="SadCry" size={88} style={{ marginBottom: 12 }} fallback={<Mascot mood="sad" size={88} />} />
          <b style={{ fontSize: 16 }}>{t("Booking not found")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("It may have been cancelled or removed.")}</p>
        </div>
        <button className="btn" style={{ marginTop: 18 }} onClick={() => nav("/bookings")}>{t("View my bookings")}</button>
      </div>
    );
  }

  return (
    <div className="pad fadein" style={{ textAlign: "center", paddingTop: 28 }}>
      {awaiting ? (
        <div className="celebrate celebrate--wait">
          <Mascot mood="wave" size={110} />
        </div>
      ) : (
        <div className={"celebrate" + (calm ? " celebrate--still" : "")}>
          {!calm && <><span className="celebrate__ring" /><span className="celebrate__ring celebrate__ring--2" /></>}
          {calm ? jump : <RiveMascot act="celebrate" size={110} fallback={jump} />}
        </div>
      )}
      {party && !still && createPortal(
        <div className="confetti" aria-hidden="true">
          {FALL.map((s, i) => <span key={i} className={"confetti__bit" + (i % 4 === 0 ? " confetti__bit--dot" : "")} style={s} />)}
        </div>,
        host,
      )}
      <h1 className="h1" style={{ marginTop: 10 }}>{awaiting ? t("Request sent") : t("You're booked")}</h1>
      {awaiting && (
        <p className="sub">{t("Waiting for {name} to accept. You'll be notified once confirmed.", { name: b?.cleanerName ?? "" })}</p>
      )}

      {b && (
        <div className="card" style={{ textAlign: "left", marginTop: 14 }}>
          <div className="row">
            {b.cleanerPhoto
              ? <img src={b.cleanerPhoto} alt="" className="avatar" style={{ objectFit: "cover" }} />
              : <div className="avatar">{(b.cleanerName || "C").trim().charAt(0).toUpperCase()}</div>}
            <div className="grow">
              <b>{b.cleanerName}</b>
              <div className="tiny muted">{fmtDate(b.date)} · {b.time} · {t("{n}h", { n: b.durationHours })}</div>
              <div className="tiny muted" style={{ fontFamily: "monospace" }}>{t("Order")} #{b.id.slice(0, 8).toUpperCase()}</div>
            </div>
            <div className="price">€{(b.total ?? 0).toFixed(2)}</div>
          </div>
          {(() => {
            const base = +(b.cleanerPay ?? b.ratePerHour * b.durationHours).toFixed(2) || 0;
            const fee = b.commission ?? priceJob(base).commission;
            const total = b.total ?? priceJob(base).customerTotal;
            return (
              <div style={{ marginTop: 12 }}>
                <div className="between"><span className="muted tiny">{t("Cleaning ({rate} × {hours}h)", { rate: b.ratePerHour, hours: b.durationHours })}</span><b>€{base.toFixed(2)}</b></div>
                {monetisationEnabled() && (
                  <>
                    <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Service fee")}</span><b>€{fee.toFixed(2)}</b></div>
                    <div className="divider" />
                    <div className="between"><b>{t("Total")}</b><span className="price">€{total.toFixed(2)}</span></div>
                  </>
                )}
              </div>
            );
          })()}
          {(awaiting || b.recurring) && (
            <div style={{ marginTop: 10 }}>
              {awaiting && <span className="badge amber">{t("Awaiting confirmation")}</span>}
              {b.recurring && <span className="badge" style={{ marginLeft: awaiting ? 8 : 0 }}>{t("Repeats")}</span>}
            </div>
          )}
        </div>
      )}

      {b && !b.recurring && (
        <div className="card" style={{ marginTop: 16, textAlign: "left" }}>
          <div className="row between">
            <div>
              <b style={{ fontSize: 14 }}>{t("Make it a routine?")}</b>
              <div className="tiny muted">{t("Book {name} every week automatically.", { name: b.cleanerName.split(" ")[0] })}</div>
            </div>
            <button className="btn sm" onClick={() => {
              sessionStorage.setItem("book-preset", JSON.stringify({ date: b.date }));
              nav("/book");
            }}>{t("Set up")}</button>
          </div>
        </div>
      )}

      <div style={{ height: 18 }} />
      <button className="btn" onClick={() => nav("/bookings")}>{t("View my bookings")}</button>
      <div style={{ height: 10 }} />
      <button className="btn secondary" onClick={() => nav("/book")}>{t("Book another")}</button>
    </div>
  );
}
