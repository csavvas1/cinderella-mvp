import { useNavigate, useParams } from "react-router-dom";
import { useStore } from "../../context/AppStore";
import { priceJob, monetisationEnabled } from "../../data/platform";
import type { CSSProperties } from "react";
import Mascot from "../../components/Mascot";
import { t, fmtDate } from "../../lib/i18n";

const CONFETTI_COLORS = ["#0e7c7b", "#f5b638", "#e8603c", "#2bb3a8", "#16a34a"];
const CONFETTI = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2 + (i % 2 ? 0.2 : -0.1);
  const dist = 78 + (i % 3) * 18;
  return {
    "--dx": `${Math.round(Math.cos(a) * dist)}px`,
    "--dy": `${Math.round(Math.sin(a) * dist * 0.8 + 18)}px`,
    "--r": `${(i % 2 ? 1 : -1) * (160 + i * 23)}deg`,
    background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    animationDelay: `${(i % 4) * 40}ms`,
  } as CSSProperties;
});

export default function Confirmed() {
  const { id } = useParams();
  const nav = useNavigate();
  const { bookings } = useStore();
  const b = bookings.find((x) => x.id === id);

  const awaiting = b?.status === "awaiting";

  if (!b) {
    return (
      <div className="pad fadein">
        <div className="emptyjobs" style={{ paddingTop: 48 }}>
          <Mascot mood="worried" size={88} style={{ marginBottom: 12 }} />
          <b style={{ fontSize: 16 }}>{t("Booking not found")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("It may have been cancelled or removed.")}</p>
        </div>
        <button className="btn" style={{ marginTop: 18 }} onClick={() => nav("/bookings")}>{t("View my bookings")}</button>
      </div>
    );
  }

  return (
    <div className="pad fadein" style={{ textAlign: "center", paddingTop: 28 }}>
      <div className="celebrate">
        {!awaiting && CONFETTI.map((s, i) => <span key={i} className={"celebrate__bit" + (i % 3 === 0 ? " celebrate__bit--dot" : "")} style={s} />)}
        <Mascot mood={awaiting ? "wave" : "happy"} size={110} />
      </div>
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
