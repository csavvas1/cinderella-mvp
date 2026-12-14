import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { BadgePercent, CalendarDays, ChevronRight, HandCoins, Sparkles, Tag, X } from "lucide-react";
import { activeFeePromo } from "../data/platform";
import { useStore } from "../context/AppStore";
import { PropertySheet } from "../screens/customer/Account";
import { t, LOCALE } from "../lib/i18n";

const TZ = "Europe/Nicosia";
const nicosiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const dayMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fmt = (iso: string) =>
  new Date(dayMs(iso)).toLocaleDateString(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (r: number) => `${+(r * 100).toFixed(1)}%`;
const pad2 = (n: number) => String(n).padStart(2, "0");

// Cyprus wall-clock "now" as a UTC timestamp, so it can be compared with dayMs().
const WALL = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
function nicosiaWallMs() {
  const p: Record<string, string> = {};
  for (const x of WALL.formatToParts(new Date())) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
function countdown(ms: number) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hms = `${pad2(Math.floor((s % 86400) / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
  return d > 0 ? `${t("{n}d", { n: d })} ${hms}` : hms;
}

const BUBBLES = 11;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

type Audience = "customers" | "cleaners";

// Session-only dismiss per audience: shared by every tab and role switch, resets on reload.
const dismissedThisSession = new Set<Audience>();

export default function PromoBanner({ audience = "customers" }: { audience?: Audience }) {
  const { addresses } = useStore();
  const nav = useNavigate();
  const cleaner = audience === "cleaners";
  const [open, setOpen] = useState(false);
  const [propOpen, setPropOpen] = useState(false);
  const [closed, setClosed] = useState(() => dismissedThisSession.has(audience));
  const [now, setNow] = useState(nicosiaWallMs);
  const promo = activeFeePromo(audience);
  const left = promo ? dayMs(promo.endsOn) + 86_400_000 - now : 0;
  const live = !!promo && !closed && left > 0;
  const [gone, setGone] = useState(!live);

  // Unmount once collapsed: iOS only re-reads the status-bar colour when a sticky element is added or removed.
  useEffect(() => {
    if (live) { setGone(false); return; }
    const id = window.setTimeout(() => setGone(true), 300);
    return () => window.clearTimeout(id);
  }, [live]);

  useEffect(() => {
    if (!live) return;
    setNow(nicosiaWallMs());
    const id = window.setInterval(() => setNow(nicosiaWallMs()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  const bubbles = useMemo(() => Array.from({ length: BUBBLES }, () => ({
    "--s": `${rnd(8, 24).toFixed(1)}px`,
    "--x": `${rnd(0, 96).toFixed(1)}%`,
    "--dx": `${rnd(-14, 14).toFixed(1)}px`,
    "--ry": `${rnd(-90, -20).toFixed(0)}px`,
    "--d": `${rnd(4, 7).toFixed(2)}s`,
    "--delay": `-${rnd(0, 7).toFixed(2)}s`,
  }) as CSSProperties), []);

  if (!promo) return null;

  const daysLeft = Math.round((dayMs(promo.endsOn) - dayMs(nicosiaToday())) / 86_400_000);
  const ends = daysLeft <= 0 ? t("Ends today") : daysLeft === 1 ? t("Ends tomorrow") : t("{n} days left", { n: daysLeft });
  const headline = cleaner
    ? (promo.rate <= 0 ? t("No commission") : t("{pct} commission", { pct: pct(promo.rate) }))
    : (promo.rate <= 0 ? t("No service fee") : t("{pct} service fee", { pct: pct(promo.rate) }));
  const fee = cleaner
    ? t("{pct} commission", { pct: pct(Math.max(0, promo.rate)) })
    : t("{pct} service fee", { pct: pct(Math.max(0, promo.rate)) });
  const items = cleaner
    ? [
        t("Applies to jobs booked in this window. The cleaning itself can be on a later date."),
        t("Nothing to do. The lower commission is already in the payouts you see."),
        t("You keep more of every job"),
        t("Only the platform commission is reduced. Your rates stay the same."),
      ]
    : [
        t("Book any time in this window. The cleaning itself can be on a later date."),
        t("No code needed. The reduced fee is already in the prices you see."),
        t("Cleaner rates stay the same"),
        t("Only the platform service fee is reduced. Your cleaner is paid in full."),
      ];
  const title = promo.label?.trim() || t("Limited-time offer");
  const alertTitle = promo.alertTitle?.trim() || headline;
  const host = document.querySelector(".phone") ?? document.body;

  function dismiss() {
    dismissedThisSession.add(audience);
    setClosed(true);
  }

  return (
    <>
      {!gone && (
        <div className={"promostrip" + (!live ? " is-hidden" : "")}>
          <div className="promostrip__bubbles" aria-hidden="true">
            {bubbles.map((style, i) => <span key={i} className="promostrip__bub" style={style} />)}
          </div>
          <div className="promostrip__row">
            <button type="button" className="promostrip__x" onClick={dismiss} aria-label={t("Close")}>
              <X size={15} strokeWidth={3} />
            </button>
            <button type="button" className="promostrip__main" onClick={() => setOpen(true)}>
              <span className="promostrip__ttl">{alertTitle}</span>
              <span className="promostrip__cd">{countdown(Math.max(0, left))}<ChevronRight size={13} strokeWidth={3} /></span>
            </button>
          </div>
        </div>
      )}

      {open && createPortal(
        <div className="modal__backdrop center" onClick={() => setOpen(false)}>
          <div className="modal promom" onClick={(e) => e.stopPropagation()} aria-labelledby="promo-title">
            <div className="promom__hero">
              <button type="button" className="promom__x" onClick={() => setOpen(false)} aria-label={t("Close")}>
                <X size={18} strokeWidth={2.4} />
              </button>
              <span className="promom__badge"><Sparkles size={14} strokeWidth={2.4} /> {ends}</span>
              <span className="promom__ic"><BadgePercent size={34} strokeWidth={1.8} /></span>
              <h2 id="promo-title">{alertTitle}</h2>
              <p className="promom__sub">
                <span>{title}</span>·
                <span className="promom__fee"><Tag size={13} strokeWidth={2.6} />{alertTitle !== fee ? fee : t("Discount")}</span>
              </p>
            </div>
            <ul className="promom__list">
              <li>
                <span><CalendarDays size={18} strokeWidth={2} /></span>
                <div>
                  <b>{fmt(promo.startsOn)} – {fmt(promo.endsOn)}</b>
                  <small>{items[0]}</small>
                </div>
              </li>
              <li>
                <span><Sparkles size={18} strokeWidth={2} /></span>
                <div>
                  <b>{t("Applied automatically")}</b>
                  <small>{items[1]}</small>
                </div>
              </li>
              <li>
                <span><HandCoins size={18} strokeWidth={2} /></span>
                <div>
                  <b>{items[2]}</b>
                  <small>{items[3]}</small>
                </div>
              </li>
            </ul>
            {cleaner
              ? <button type="button" className="btn" onClick={() => { setOpen(false); nav("/agent/jobs"); }}>{t("See jobs")}</button>
              : <button type="button" className="btn" onClick={() => { setOpen(false); if (addresses.length === 0) setPropOpen(true); }}>{t("Book now")}</button>}
          </div>
        </div>,
        host,
      )}
      {propOpen && <PropertySheet portal editing={null} onClose={() => setPropOpen(false)} />}
    </>
  );
}
