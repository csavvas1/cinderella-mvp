import { useState } from "react";
import { createPortal } from "react-dom";
import { BadgePercent, CalendarDays, ChevronRight, HandCoins, Sparkles, X } from "lucide-react";
import { activeFeePromo, getConfig, monetisationEnabled } from "../data/platform";
import { t, LOCALE } from "../lib/i18n";

const nicosiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia" }).format(new Date());
const dayMs = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fmt = (iso: string) =>
  new Date(dayMs(iso)).toLocaleDateString(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (r: number) => `${+(r * 100).toFixed(1)}%`;

export default function PromoBanner({ onBook }: { onBook?: () => void }) {
  const [open, setOpen] = useState(false);
  const promo = activeFeePromo("customers");
  if (!promo) return null;

  const daysLeft = Math.round((dayMs(promo.endsOn) - dayMs(nicosiaToday())) / 86_400_000);
  const ends = daysLeft <= 0 ? t("Ends today") : daysLeft === 1 ? t("Ends tomorrow") : t("{n} days left", { n: daysLeft });
  const headline = promo.rate <= 0 ? t("No service fee") : t("{pct} service fee", { pct: pct(promo.rate) });
  const base = getConfig().commissionTiers.residential.find((x) => x.minMonthlyHours === 0)?.rate ?? 0;
  const usual = monetisationEnabled() && base > promo.rate ? t("Usually {pct}", { pct: pct(base) }) : "";
  const title = promo.label?.trim() || t("Limited-time offer");
  const alertTitle = promo.alertTitle?.trim() || headline;
  const host = document.querySelector(".phone") ?? document.body;

  return (
    <>
      <button type="button" className="promob" onClick={() => setOpen(true)} aria-label={t("See offer details")}>
        <span className="promob__ic"><BadgePercent size={17} strokeWidth={2.4} /></span>
        <span className="promob__txt">
          <b>{alertTitle}</b>
          <small>{promo.alertBody?.trim() || title}</small>
        </span>
        <span className="promob__chip">{ends}</span>
        <ChevronRight size={16} strokeWidth={2.6} className="promob__go" />
      </button>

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
              <p>{alertTitle !== headline && <>{headline} · </>}{title}{usual && <> · <s>{usual}</s></>}</p>
            </div>
            <ul className="promom__list">
              <li>
                <span><CalendarDays size={18} strokeWidth={2} /></span>
                <div>
                  <b>{fmt(promo.startsOn)} – {fmt(promo.endsOn)}</b>
                  <small>{t("Book any time in this window. The cleaning itself can be on a later date.")}</small>
                </div>
              </li>
              <li>
                <span><Sparkles size={18} strokeWidth={2} /></span>
                <div>
                  <b>{t("Applied automatically")}</b>
                  <small>{t("No code needed. The reduced fee is already in the prices you see.")}</small>
                </div>
              </li>
              <li>
                <span><HandCoins size={18} strokeWidth={2} /></span>
                <div>
                  <b>{t("Cleaner rates stay the same")}</b>
                  <small>{t("Only the platform service fee is reduced. Your cleaner is paid in full.")}</small>
                </div>
              </li>
            </ul>
            <button type="button" className="btn" onClick={() => { setOpen(false); onBook?.(); }}>{t("Book now")}</button>
          </div>
        </div>,
        host,
      )}
    </>
  );
}
