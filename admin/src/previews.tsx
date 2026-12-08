import { useEffect, useState } from "react";
import { BadgePercent, CalendarDays, ChevronRight, HandCoins, Sparkles, X } from "lucide-react";
import { Row, call } from "./api";

// Look-alikes of what users see in the app (PromoBanner, NotificationBell, OS push) — keep in sync with src/theme.css.
const APP_NAME = "Σιντερέλλα";
const APP_ICON = "https://cinderella-mvp.vercel.app/pwa-192.png";

const dayMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fmt = (iso: string) => new Date(dayMs(iso)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (p: number) => `${+p.toFixed(1)}%`;

export const promoHeadline = (p: number) => (p <= 0 ? "No service fee" : `${pct(p)} service fee`);

export function PromoPreview({ label, pctValue, alertTitle, alertBody, startsOn, endsOn, today, usualPct }: {
  label: string; pctValue: number; alertTitle: string; alertBody: string;
  startsOn: string; endsOn: string; today: string; usualPct: number;
}) {
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(startsOn) && /^\d{4}-\d{2}-\d{2}$/.test(endsOn);
  const asOf = valid && startsOn > today ? startsOn : today;
  const daysLeft = valid ? Math.round((dayMs(endsOn) - dayMs(asOf)) / 86_400_000) : 0;
  const ends = daysLeft <= 0 ? "Ends today" : daysLeft === 1 ? "Ends tomorrow" : `${daysLeft} days left`;
  const headline = promoHeadline(pctValue);
  const usual = usualPct > pctValue ? `Usually ${pct(usualPct)}` : "";
  const title = label.trim() || "Limited-time offer";
  const shownTitle = alertTitle.trim() || headline;
  const shownText = alertBody.trim() || title;

  return (
    <div className="pv">
      <div className="pv-col">
        <div className="pv-cap">Book screen{asOf !== today && ` · as on ${fmt(asOf)}`}</div>
        <div className="pv-phone">
          <div className="promob">
            <span className="promob__ic"><BadgePercent size={17} strokeWidth={2.4} /></span>
            <span className="promob__txt"><b>{shownTitle}</b><small>{shownText}</small></span>
            <span className="promob__chip">{ends}</span>
            <ChevronRight size={16} strokeWidth={2.6} className="promob__go" />
          </div>
          <div className="pv-h">Book a cleaner</div>
          <div className="pv-skel" /><div className="pv-skel short" /><div className="pv-skel tall" />
        </div>
      </div>
      <div className="pv-col">
        <div className="pv-cap">After tapping the banner</div>
        <div className="promom">
          <div className="promom__hero">
            <span className="promom__x"><X size={18} strokeWidth={2.4} /></span>
            <span className="promom__badge"><Sparkles size={14} strokeWidth={2.4} /> {ends}</span>
            <span className="promom__ic"><BadgePercent size={34} strokeWidth={1.8} /></span>
            <h2>{shownTitle}</h2>
            <p>{shownTitle !== headline && <>{headline} · </>}{title}{usual && <> · <s>{usual}</s></>}</p>
          </div>
          <ul className="promom__list">
            <li>
              <span><CalendarDays size={18} strokeWidth={2} /></span>
              <div><b>{valid ? `${fmt(startsOn)} – ${fmt(endsOn)}` : "…"}</b><small>Book any time in this window. The cleaning itself can be on a later date.</small></div>
            </li>
            <li>
              <span><Sparkles size={18} strokeWidth={2} /></span>
              <div><b>Applied automatically</b><small>No code needed. The reduced fee is already in the prices you see.</small></div>
            </li>
            <li>
              <span><HandCoins size={18} strokeWidth={2} /></span>
              <div><b>Cleaner rates stay the same</b><small>Only the platform service fee is reduced. Your cleaner is paid in full.</small></div>
            </li>
          </ul>
          <div className="pv-appbtn">Book now</div>
        </div>
      </div>
    </div>
  );
}

const MegaphoneIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
  </svg>
);

export function AnnouncementPreview({ type, audience, inapp, push, email, title, body, emailSubject, emailBody }: {
  type: string; audience: string; inapp: boolean; push: boolean; email: boolean;
  title: string; body: string; emailSubject: string; emailBody: string;
}) {
  const [mail, setMail] = useState<Row | null>(null);
  const [mailErr, setMailErr] = useState<string | null>(null);
  const t = title.trim() || "Title";
  const b = body.trim() || "Message";

  useEffect(() => {
    if (!email) return;
    let live = true;
    const id = setTimeout(() => {
      call<Row>("emailPreview", { type, audience, title, body, emailSubject, emailBody })
        .then((r) => { if (live) { setMail(r); setMailErr(null); } })
        .catch((e) => { if (live) setMailErr((e as Error).message); });
    }, 400);
    return () => { live = false; clearTimeout(id); };
  }, [email, type, audience, title, body, emailSubject, emailBody]);

  if (!inapp && !push && !email) return null;
  return (
    <div className="pv pv-ann">
      {(inapp || push) && (
        <div className="pv-col">
          {inapp && <>
            <div className="pv-cap">In-app · bell</div>
            <div className="pv-notif">
              <div className="pv-notif__head"><b>Notifications</b><span>Clear all</span></div>
              <div className="notifitem unread">
                <span className="notifitem__ic"><MegaphoneIcon /></span>
                <span className="notifitem__body">
                  <span className="notifitem__title">{t}</span>
                  <span className="notifitem__text">{b}</span>
                  <span className="notifitem__time">just now</span>
                </span>
                <span className="notifitem__dot" />
              </div>
            </div>
          </>}
          {push && <>
            <div className="pv-cap" style={{ marginTop: inapp ? 14 : 0 }}>Push · lock screen</div>
            <div className="pv-lock">
              <div className="pv-push">
                <img src={APP_ICON} alt="" />
                <div className="pv-push__body">
                  <div className="pv-push__top"><b>{APP_NAME}</b><span>now</span></div>
                  <div className="pv-push__title">{t}</div>
                  <div className="pv-push__text">{b}</div>
                </div>
              </div>
            </div>
            <div className="small muted" style={{ marginTop: 6 }}>Phones cut long text after a few lines.</div>
          </>}
        </div>
      )}
      {email && (
        <div className="pv-col pv-grow">
          <div className="pv-cap">Email</div>
          <div className="pv-mail">
            <div className="pv-mail__head">
              <div><span className="muted">From</span> {APP_NAME}</div>
              <div><span className="muted">Subject</span> <b>{mail?.subject ?? (emailSubject.trim() || t)}</b></div>
            </div>
            {mailErr ? <div className="err small" style={{ padding: 12 }}>{mailErr}</div>
              : mail ? <iframe title="Email preview" sandbox="" srcDoc={mail.html} />
              : <div className="muted small" style={{ padding: 12 }}>Loading…</div>}
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Each person sees their own first name. {type === "promo" && "Unsubscribe link is added for offers."}</div>
        </div>
      )}
    </div>
  );
}
