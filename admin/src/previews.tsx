import { useEffect, useState, type CSSProperties } from "react";
import { BadgePercent, CalendarDays, ChevronRight, HandCoins, Sparkles, Tag, X } from "lucide-react";
import { Row, call } from "./api";

// Look-alikes of what users see in the app (PromoBanner, NotificationBell, OS push) — keep in sync with src/theme.css.
const APP_NAME = "Σιντερέλλα";
const APP_ICON = "https://cinderella-mvp.vercel.app/pwa-192.png";

const dayMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fmt = (iso: string) => new Date(dayMs(iso)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (p: number) => `${+p.toFixed(1)}%`;

const feeWord = (cleaners: boolean) => (cleaners ? "commission" : "service fee");
export const promoHeadline = (p: number, cleaners = false) => (p <= 0 ? `No ${feeWord(cleaners)}` : `${pct(p)} ${feeWord(cleaners)}`);

const COPY = {
  customers: {
    screen: "Book screen", sheet: "Book a cleaner", cta: "Book now", who: "Customers",
    items: [
      "Book any time in this window. The cleaning itself can be on a later date.",
      "No code needed. The reduced fee is already in the prices you see.",
      "Cleaner rates stay the same",
      "Only the platform service fee is reduced. Your cleaner is paid in full.",
    ],
  },
  cleaners: {
    screen: "Jobs screen", sheet: "Jobs", cta: "See jobs", who: "Cleaners",
    items: [
      "Applies to jobs booked in this window. The cleaning itself can be on a later date.",
      "Nothing to do. The lower commission is already in the payouts you see.",
      "You keep more of every job",
      "Only the platform commission is reduced. Your rates stay the same.",
    ],
  },
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const WALL = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Nicosia", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
function nicosiaWallMs() {
  const p: Record<string, string> = {};
  for (const x of WALL.formatToParts(new Date())) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
function countdown(ms: number) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const d = Math.floor(s / 86400);
  const hms = `${pad2(Math.floor((s % 86400) / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
  return d > 0 ? `${d}d ${hms}` : hms;
}
const BUBBLES = [
  [12, 6, 4.6, -1.2], [18, 22, 5.8, -3.9], [9, 38, 4.2, -2.5], [22, 55, 6.4, -0.6],
  [14, 71, 5.1, -4.4], [10, 84, 4.8, -2.1], [16, 93, 6.1, -5.3],
].map(([s, x, d, delay], i) => ({
  "--s": `${s}px`, "--x": `${x}%`, "--dx": `${i % 2 ? -8 : 10}px`, "--d": `${d}s`, "--delay": `${delay}s`,
}) as CSSProperties);

export function PromoPreview({ audience = "customers", label, pctValue, alertTitle, startsOn, endsOn, today }: {
  audience?: "customers" | "cleaners"; label: string; pctValue: number; alertTitle: string;
  startsOn: string; endsOn: string; today: string;
}) {
  const cleaners = audience === "cleaners";
  const c = COPY[audience];
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(startsOn) && /^\d{4}-\d{2}-\d{2}$/.test(endsOn);
  const asOf = valid && startsOn > today ? startsOn : today;
  const upcoming = asOf !== today;
  const [now, setNow] = useState(nicosiaWallMs);
  useEffect(() => {
    if (upcoming) return;
    const id = setInterval(() => setNow(nicosiaWallMs()), 1000);
    return () => clearInterval(id);
  }, [upcoming]);
  const left = valid ? dayMs(endsOn) + 86_400_000 - (upcoming ? dayMs(asOf) : now) : 0;
  const daysLeft = valid ? Math.round((dayMs(endsOn) - dayMs(asOf)) / 86_400_000) : 0;
  const ends = daysLeft <= 0 ? "Ends today" : daysLeft === 1 ? "Ends tomorrow" : `${daysLeft} days left`;
  const headline = promoHeadline(pctValue, cleaners);
  const fee = `${pct(Math.max(0, pctValue))} ${feeWord(cleaners)}`;
  const title = label.trim() || "Limited-time offer";
  const shownTitle = alertTitle.trim() || headline;

  return (
    <div className="pv">
      <div className="pv-col">
        <div className="pv-cap">{c.screen}{upcoming && ` · as on ${fmt(asOf)}`}</div>
        <div className="pv-phone">
          <div className="pv-strip">
            <div className="pv-strip__bubbles" aria-hidden="true">
              {BUBBLES.map((style, i) => <span key={i} className="pv-strip__bub" style={style} />)}
            </div>
            <div className="pv-strip__row">
              <span className="pv-strip__x"><X size={15} strokeWidth={3} /></span>
              <span className="pv-strip__ttl">{shownTitle}</span>
              <span className="pv-strip__cd">{countdown(left)}<ChevronRight size={13} strokeWidth={3} /></span>
            </div>
          </div>
          <div className="pv-sheet">
            <div className="pv-h">{c.sheet}</div>
            <div className="pv-skel" /><div className="pv-skel short" /><div className="pv-skel tall" />
          </div>
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>Countdown ends at midnight Cyprus time on the last day. {c.who} can close the strip for the session.</div>
      </div>
      <div className="pv-col">
        <div className="pv-cap">After tapping the banner</div>
        <div className="promom">
          <div className="promom__hero">
            <span className="promom__x"><X size={18} strokeWidth={2.4} /></span>
            <span className="promom__badge"><Sparkles size={14} strokeWidth={2.4} /> {ends}</span>
            <span className="promom__ic"><BadgePercent size={34} strokeWidth={1.8} /></span>
            <h2>{shownTitle}</h2>
            <p className="promom__sub">
              <span>{title}</span>·
              <span className="promom__fee"><Tag size={13} strokeWidth={2.6} />{shownTitle !== fee ? fee : "Discount"}</span>
            </p>
          </div>
          <ul className="promom__list">
            <li>
              <span><CalendarDays size={18} strokeWidth={2} /></span>
              <div><b>{valid ? `${fmt(startsOn)} – ${fmt(endsOn)}` : "…"}</b><small>{c.items[0]}</small></div>
            </li>
            <li>
              <span><Sparkles size={18} strokeWidth={2} /></span>
              <div><b>Applied automatically</b><small>{c.items[1]}</small></div>
            </li>
            <li>
              <span><HandCoins size={18} strokeWidth={2} /></span>
              <div><b>{c.items[2]}</b><small>{c.items[3]}</small></div>
            </li>
          </ul>
          <div className="pv-appbtn">{c.cta}</div>
        </div>
      </div>
    </div>
  );
}

export const EXAMPLE_JOB = { rate: 15, hours: 3 };
const r2 = (n: number) => Math.round(n * 100) / 100;
const eur = (n: number) => `€${n.toFixed(2)}`;

function PriceBox({ fee, paid, label = "Service fee" }: { fee: number; paid: boolean; label?: string }) {
  const base = EXAMPLE_JOB.rate * EXAMPLE_JOB.hours;
  return (
    <div className="fpv-price">
      <div className="fpv-line"><span>Cleaning (€{EXAMPLE_JOB.rate}/h × {EXAMPLE_JOB.hours}h)</span><b>{eur(base)}</b></div>
      {paid && <div className="fpv-line"><span>{label}</span><b>{eur(fee)}</b></div>}
      <div className="fpv-div" />
      <div className="fpv-line"><b>Total</b><span className="fpv-total">{eur(base + (paid ? fee : 0))}</span></div>
    </div>
  );
}

export function FeesPreview({ view, paid, std, vol, pro, biz, cleaner }: {
  view: "customers" | "cleaners" | "business"; paid: boolean;
  std: number; vol?: { pct: number; hours: number }; pro: number; biz: number; cleaner: number;
}) {
  const base = EXAMPLE_JOB.rate * EXAMPLE_JOB.hours;
  const fee = (p: number) => (paid ? r2((base * p) / 100) : 0);
  const sub = `${EXAMPLE_JOB.hours}h at €${EXAMPLE_JOB.rate}/h`;

  if (view === "cleaners") {
    const cut = fee(cleaner);
    const net = r2(base - cut);
    return (
      <div className="pv fpv">
        <div className="pv-col">
          <div className="pv-cap">Jobs screen</div>
          <div className="pv-phone">
            <div className="pv-h">Jobs</div>
            <div className="fpv-job">
              <div className="fpv-job__time"><b>10:00</b><span>13:00</span></div>
              <div><b>Anna P.</b><small>Regular · {EXAMPLE_JOB.hours}h · {eur(net)}</small></div>
            </div>
            <div className="pv-skel" /><div className="pv-skel" />
          </div>
        </div>
        <div className="fpv-side">
          <div className="pv-cap">How it's worked out</div>
          <div className="fpv-price">
            <div className="fpv-line"><span>Job price</span><b>{eur(base)}</b></div>
            {paid && <div className="fpv-line"><span>Commission ({pct(cleaner)})</span><b className="fpv-neg">−{eur(cut)}</b></div>}
            <div className="fpv-div" />
            <div className="fpv-line"><b>Cleaner gets</b><span className="fpv-total">{eur(net)}</span></div>
          </div>
          <p className="fpv-note">Cleaners only see the amount they get. The customer's service fee doesn't change it.</p>
        </div>
      </div>
    );
  }

  const isBiz = view === "business";
  const mainPct = isBiz ? biz : std;
  const alts = isBiz ? [] : [
    ...(vol ? [{ who: `Books ${vol.hours}h+ a month`, p: vol.pct }] : []),
    { who: "Pro customer", p: Math.min(pro, std), note: pro >= std ? "Same as standard" : undefined },
  ];
  return (
    <div className="pv fpv">
      <div className="pv-col">
        <div className="pv-cap">{isBiz ? "Business account · booking" : "Booking screen"}</div>
        <div className="pv-phone">
          <div className="fpv-who">
            <span className="fpv-av">M</span>
            <div><b>Maria K.</b><small>{sub}{isBiz && " · Business"}</small></div>
          </div>
          <PriceBox fee={fee(mainPct)} paid={paid} />
          <div className="pv-appbtn">Book now</div>
        </div>
      </div>
      {alts.length > 0 && (
        <div className="fpv-side">
          <div className="pv-cap">Other customers</div>
          <div className="fpv-alts">
            {alts.map((a) => (
              <div key={a.who} className="fpv-alt">
                <b>{a.who}</b>
                <span>{paid ? <>Fee {eur(fee(a.p))} · Total <b>{eur(base + fee(a.p))}</b></> : "No fee"}</span>
                {a.note && <small>{a.note}</small>}
              </div>
            ))}
          </div>
          <p className="fpv-note">Pro customers pay the lower of their Pro rate and their usual rate. A live promo can lower it further.</p>
        </div>
      )}
      {isBiz && (
        <div className="fpv-side">
          <div className="pv-cap">Compared with</div>
          <div className="fpv-alts">
            <div className="fpv-alt">
              <b>Standard customer</b>
              <span>{paid ? <>Fee {eur(fee(std))} · Total <b>{eur(base + fee(std))}</b></> : "No fee"}</span>
            </div>
          </div>
          <p className="fpv-note">Applies to every booking made from a business account instead of the customer rates.</p>
        </div>
      )}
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
