import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Star, Heart, ArrowUpDown, SlidersHorizontal, ChevronDown, Check, Pencil, Repeat } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { marketStats, isCleanerFree, availabilityStatus, occurrenceDates, isWeekend, cleanerBadges } from "../../data/cleaners";
import type { Cleaner } from "../../types";
import { useStore } from "../../context/AppStore";
import BackButton from "../../components/BackButton";
import Avatar from "../../components/Avatar";
import Mascot from "../../components/Mascot";
import { APP_NAME } from "../../data/brand";
import { t, tn, LOCALE, localized } from "../../lib/i18n";

type Sort = "recommended" | "rating" | "price" | "reviews";

const SORTS: { key: Sort; label: string; hint?: string }[] = localized(() => [
  { key: "recommended", label: t("Recommended"), hint: t("Rating, reviews & price") },
  { key: "rating", label: t("Top rated") },
  { key: "price", label: t("Cheapest") },
  { key: "reviews", label: t("Most reviewed") },
]);

const WD_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const PAGE = 15;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(n < 10 ? 2 : 1).replace(/0$/, ""));

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="clsum__stat">
      <span className="clsum__val">{value}</span>
      <span className="clsum__lbl">{label}</span>
    </div>
  );
}

export default function CleanerList() {
  const nav = useNavigate();
  const { slotBookings: bookings, favourites, toggleFavourite, cleaners, guest } = useStore();
  const [savedMsg, setSavedMsg] = useState("");
  useEffect(() => { if (!savedMsg) return; const id = setTimeout(() => setSavedMsg(""), 1800); return () => clearTimeout(id); }, [savedMsg]);
  const draft = JSON.parse(sessionStorage.getItem("booking-draft") || "{}");

  // for availability + pricing, sample the first occurrences (perf)
  const dates = occurrenceDates(draft.date || "", draft.recurrence || "none", draft.recurDays || [], draft.endDate || undefined).slice(0, 8);
  const time = draft.time || "11:00";
  const duration = draft.duration || 2;

  // a recurring booking may span both weekday + weekend occurrences
  const hasWeekend = dates.some((d) => isWeekend(d));
  const hasWeekday = dates.some((d) => !isWeekend(d));
  const mixed = hasWeekend && hasWeekday;
  const weekend = hasWeekend && !hasWeekday; // pure weekend
  // sort/filter use weekday rate as the base when mixed (consistent reference)
  const rateOf = (c: Cleaner) => (weekend ? c.rateWeekend : c.rateWeekday);

  const [sort, setSort] = useState<Sort>("recommended");
  const [favMode, setFavMode] = useState(false);
  const [sheet, setSheet] = useState<"sort" | "filter" | null>(null);
  const [minRating, setMinRating] = useState(0);
  const [maxWkday, setMaxWkday] = useState(20);
  const [maxWkend, setMaxWkend] = useState(20);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [shown, setShown] = useState(PAGE);

  // which price caps are in play depends on the booking's day mix
  const useWkday = mixed || !weekend;   // weekday rate relevant
  const useWkend = mixed || weekend;    // weekend rate relevant
  const activeFilters =
    (minRating > 0 ? 1 : 0) +
    (useWkday && maxWkday < 20 ? 1 : 0) +
    (useWkend && maxWkend < 20 ? 1 : 0) +
    (verifiedOnly ? 1 : 0);
  const [invited, setInvited] = useState(false);
  const inviteCleaner = async () => {
    const url = window.location.origin;
    const text = t("Join {app} as a cleaner and get bookings near you.", { app: APP_NAME });
    try {
      if (navigator.share) { await navigator.share({ title: APP_NAME, text, url }); return; }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setInvited(true); setTimeout(() => setInvited(false), 2000);
    } catch { /* share sheet dismissed */ }
  };
  const clearFilters = () => { setMinRating(0); setMaxWkday(20); setMaxWkend(20); setVerifiedOnly(false); setShown(PAGE); };

  // When no date/time is chosen yet (browse-only), show ALL cleaners so the user
  // can explore profiles + rates. Availability filtering only applies once they
  // actually pick a slot.
  const hasSlot = !!draft.date || (draft.recurrence && draft.recurrence !== "none" && (draft.recurDays?.length ?? 0) > 0);
  const recurring = draft.recurrence && draft.recurrence !== "none";

  const slot = useMemo(() => {
    if (!hasSlot) return null;
    const [h, m] = time.split(":").map(Number);
    const endMin = h * 60 + (m || 0) + Math.round(duration * 60);
    const end = `${String(Math.floor(endMin / 60) % 24).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
    const hours = tn(duration, "{n} hour", "{n} hours");
    const start = draft.date ? new Date(draft.date + "T00:00:00") : null;
    if (recurring) {
      const keys = WD_ORDER.filter((d) => (draft.recurDays || []).includes(d));
      const names = keys.map((d) => new Date(2024, 0, 1 + WD_ORDER.indexOf(d)).toLocaleDateString(LOCALE, { weekday: "short" }));
      const days = names.length > 1 ? t("{a} & {b}", { a: names.slice(0, -1).join(", "), b: names[names.length - 1] }) : names[0] || "";
      const from = start ? t("from {date}", { date: start.toLocaleDateString(LOCALE, { day: "numeric", month: "short" }) }) : "";
      return {
        recurring: true as const,
        title: draft.recurrence === "weekly" ? t("Every {days}", { days }) : t("Every 2 weeks · {days}", { days }),
        sub: [`${time} – ${end}`, hours, from].filter(Boolean).map((s) => s.replace(/ /g, " ")).join(" · "),
      };
    }
    return {
      recurring: false as const,
      month: start ? start.toLocaleDateString(LOCALE, { month: "short" }).replace(".", "") : "",
      day: start ? start.getDate() : "",
      title: start ? start.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" }) : "",
      sub: `${time} – ${end} · ${hours}`,
    };
  }, [hasSlot, recurring, draft.date, draft.recurrence, (draft.recurDays || []).join(), time, duration]);

  // available + filtered
  const filtered = useMemo(() => {
    return cleaners.filter((c) => {
      // service-area gate: only show cleaners who cover the property's city.
      // Skip when the draft has no city (browse-only) or the cleaner hasn't set
      // a service area yet, so neither case silently hides everyone.
      if (draft.city && c.serviceCities?.length && !c.serviceCities.includes(draft.city)) return false;
      if (hasSlot && !isCleanerFree(c.id, dates, time, duration, bookings, undefined, c)) return false;
      if (c.rating < minRating) return false;
      // 20 = slider max = "Any" (no cap). Only exclude by price when the user
      // actually dragged the cap below 20, otherwise a >€20/hr agent would be
      // silently hidden even though no filter is shown as active.
      if (useWkday && maxWkday < 20 && c.rateWeekday > maxWkday) return false;
      if (useWkend && maxWkend < 20 && c.rateWeekend > maxWkend) return false;
      if (verifiedOnly && !c.verified) return false;
      return true;
    });
  }, [cleaners, dates.join(), time, duration, bookings, minRating, maxWkday, maxWkend, verifiedOnly, weekend, mixed, draft.city, hasSlot]);

  // Cleaners actually bookable for this slot: city + availability only.
  // Deliberately ignores the price/rating/verified UI filters so the market
  // snapshot stays stable while the user tweaks them.
  const availablePool = useMemo(() => {
    if (!hasSlot) return cleaners; // browse-only: whole pool, as before
    return cleaners.filter((c) => {
      if (draft.city && c.serviceCities?.length && !c.serviceCities.includes(draft.city)) return false;
      return isCleanerFree(c.id, dates, time, duration, bookings, undefined, c);
    });
  }, [cleaners, hasSlot, draft.city, dates.join(), time, duration, bookings]);

  const stats = marketStats(weekend ? "weekend" : "weekday", availablePool);
  const wkendStats = marketStats("weekend", availablePool);
  const noneAvail = availablePool.length === 0;

  // Recommended = Bayesian-smoothed rating (few reviews pull towards the market
  // average) blended with how the price compares to the market average.
  const score = useMemo(() => {
    const C = stats.avgRating || 4.5;
    const M = 10;
    const avg = stats.avg || 1;
    return (c: Cleaner) => {
      const n = c.reviewsCount || 0;
      const bayes = (n * c.rating + M * C) / (n + M);
      const r = clamp01((bayes - 3) / 2);
      const p = clamp01(0.5 + (avg - rateOf(c)) / avg);
      return 0.7 * r + 0.3 * p;
    };
  }, [stats.avgRating, stats.avg, weekend]);

  const ranked = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      if (sort === "price") return rateOf(a) - rateOf(b);
      if (sort === "reviews") return b.reviewsCount - a.reviewsCount;
      if (sort === "rating") return b.rating - a.rating;
      return score(b) - score(a);
    });
    return arr;
  }, [filtered, sort, weekend, score]);

  const page = ranked.slice(0, shown);
  const showPicks = sort === "recommended" && ranked.length > 3;

  // In favourites mode we show ALL favourites (ignoring the availability +
  // price/rating filters), each tagged with whether they're free for THIS slot.
  const favGroups = useMemo(() => {
    if (!favMode) return { available: [], busy: [] };
    const favs = cleaners.filter((c) => favourites.includes(c.id));
    const withStatus = favs.map((c) => ({ c, status: availabilityStatus(c.id, dates, time, duration, bookings, c) }));
    const available = withStatus.filter((x) => x.status.free).sort((a, b) => b.c.rating - a.c.rating);
    const busy = withStatus.filter((x) => !x.status.free).sort((a, b) => b.c.rating - a.c.rating);
    return { available, busy };
  }, [cleaners, favMode, favourites, dates.join(), time, duration, bookings]);

  const sortLabel = SORTS.find((s) => s.key === sort)!.label;
  const sheetHost = document.querySelector(".phone") ?? document.body;
  const star = <Star size={12} fill="currentColor" strokeWidth={0} style={{ verticalAlign: "-1px" }} />;

  return (
    <div className="pad">
      <div className="clhead">
        <BackButton to="/book" iconOnly />
        <h1 className="clhead__title">{t("Available cleaners")}</h1>
      </div>

      {(slot || !noneAvail) && (
        <div className="clsum">
          {slot && (
            <button className="clsum__slot" onClick={() => nav("/book")} aria-label={t("Edit")}>
              <span className="clsum__tile">
                {slot.recurring ? <Repeat size={20} strokeWidth={2.4} /> : <><span className="clsum__mon">{slot.month}</span><span className="clsum__day">{slot.day}</span></>}
              </span>
              <span className="clsum__txt">
                <span className="clsum__title">{slot.title}</span>
                <span className="clsum__sub">{slot.sub}</span>
              </span>
              <span className="clsum__edit"><Pencil size={14} /></span>
            </button>
          )}
          {!noneAvail && (
            <div className="clsum__stats">
              {mixed ? (
                <>
                  <Stat label={t("Weekday avg")} value={<>€{fmt(stats.avg)}<small>{t("/hr")}</small></>} />
                  <Stat label={t("Weekend avg")} value={<>€{fmt(wkendStats.avg)}<small>{t("/hr")}</small></>} />
                </>
              ) : (
                <>
                  <Stat label={t("Avg rate")} value={<>€{fmt(stats.avg)}<small>{t("/hr")}</small></>} />
                  {slot && <Stat label={tn(duration, "Avg for {n} hour", "Avg for {n} hours")} value={<>€{fmt(stats.avg * duration)}</>} />}
                </>
              )}
              <Stat label={t("Avg rating")} value={<><span className="clsum__star">{star}</span>{stats.avgRating.toFixed(1)}</>} />
            </div>
          )}
        </div>
      )}

      <div className="clctl">
        <button className="clctl__btn" disabled={favMode} onClick={() => setSheet("sort")}>
          <ArrowUpDown size={15} /><span className="clctl__lbl">{sortLabel}</span><ChevronDown size={14} className="clctl__chev" />
        </button>
        <button className="clctl__btn clctl__btn--filter" disabled={favMode} onClick={() => setSheet("filter")}>
          <SlidersHorizontal size={15} /><span>{t("Filters")}</span>
          {activeFilters > 0 && <span className="filterbtn__n">{activeFilters}</span>}
        </button>
        <button className={"clctl__fav" + (favMode ? " on" : "")} onClick={() => setFavMode((v) => !v)}
          aria-pressed={favMode} aria-label={t("Favourites")} title={t("Favourites")}>
          <Heart size={17} fill={favMode ? "currentColor" : "none"} />
        </button>
      </div>

      {favMode ? (
        <FavouritesView
          available={favGroups.available}
          busy={favGroups.busy}
          favourites={favourites}
          toggleFavourite={toggleFavourite}
          rateOf={rateOf}
          mixed={mixed}
          nav={nav}
        />
      ) : (
      <>
      {activeFilters > 0 && ranked.length > 0 && (
        <p className="tiny muted" style={{ margin: "0 2px 8px" }}>
          {tn(ranked.length, "{n} cleaner matches", "{n} cleaners match")}
          {" · "}<button className="linkbtn" onClick={clearFilters}>{t("Clear filters")}</button>
        </p>
      )}

      {ranked.length === 0 ? (
        <div className="emptyjobs" style={{ padding: "32px 16px 40px" }}>
          <Mascot mood={activeFilters > 0 ? "peekLedge" : "worried"} size={88} style={{ marginBottom: 12 }} />
          {activeFilters > 0 ? (
            <>
              <b style={{ fontSize: 16 }}>{t("No matches")}</b>
              <p className="sub" style={{ marginTop: 4, maxWidth: 280 }}>{t("No cleaners match your filters. Try widening them or picking another time.")}</p>
              <button className="btn sm secondary" style={{ marginTop: 14 }} onClick={clearFilters}>{t("Clear filters")}</button>
            </>
          ) : hasSlot ? (
            <>
              <b style={{ fontSize: 16 }}>{t("No one is free then")}</b>
              <p className="sub" style={{ marginTop: 4, maxWidth: 280 }}>{t("No cleaners available for this city, day and time yet. Availability changes often, so try another day or time.")}</p>
              <button className="btn" style={{ marginTop: 16, maxWidth: 260 }} onClick={() => nav("/book")}>{t("Change day or time")}</button>
              <button className="linkbtn" style={{ marginTop: 14, fontWeight: 800 }} onClick={inviteCleaner}>{invited ? t("Link copied") : t("Invite a cleaner you know")}</button>
            </>
          ) : (
            <>
              <b style={{ fontSize: 16 }}>{t("No cleaners here yet")}</b>
              <p className="sub" style={{ marginTop: 4, maxWidth: 280 }}>{t("We're still onboarding cleaners in your area. Know a good one? Invite them to join.")}</p>
              <button className="btn" style={{ marginTop: 16, maxWidth: 260 }} onClick={inviteCleaner}>{invited ? t("Link copied") : t("Invite a cleaner you know")}</button>
            </>
          )}
        </div>
      ) : (
        <>
          {page.map((c, i) => (
            <CleanerCard key={c.id} c={c} fav={favourites.includes(c.id)} onFav={() => { if (guest && !favourites.includes(c.id)) setSavedMsg(t("Saved {name}", { name: c.name })); toggleFavourite(c.id); }}
              onOpen={() => nav("/cleaner/" + c.id)} rate={rateOf(c)} mixed={mixed} pick={showPicks && i < 3} />
          ))}

          {shown < ranked.length && (
            <button className="btn secondary" style={{ marginTop: 6 }} onClick={() => setShown((s) => s + PAGE)}>
              {t("Show more ({n} left)", { n: ranked.length - shown })}
            </button>
          )}
        </>
      )}
      </>
      )}

      {sheet === "sort" && createPortal(
        <div className="modal__backdrop" onClick={() => setSheet(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="sheet__grab" />
            <b className="clsheet__title">{t("Sort by")}</b>
            <div className="sheetlist">
              {SORTS.map((s) => (
                <button key={s.key} className="sheetlist__item" onClick={() => { setSort(s.key); setShown(PAGE); setSheet(null); }}>
                  <span style={{ flex: 1 }}>
                    {s.label}
                    {s.hint && <span className="clsheet__hint">{s.hint}</span>}
                  </span>
                  {sort === s.key && <Check size={18} className="clsheet__check" />}
                </button>
              ))}
            </div>
          </div>
        </div>,
        sheetHost,
      )}

      {sheet === "filter" && createPortal(
        <div className="modal__backdrop" onClick={() => setSheet(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="sheet__grab" />
            <div className="between" style={{ marginBottom: 6 }}>
              <b className="clsheet__title" style={{ margin: 0 }}>{t("Filters")}</b>
              {activeFilters > 0 && <button className="linkbtn" onClick={clearFilters}>{t("Clear filters")}</button>}
            </div>

            <div className="between" style={{ marginTop: 10 }}>
              <span className="label" style={{ margin: 0 }}>{t("Min rating")}</span>
              <b className="tiny">{minRating > 0 ? <>{star} {minRating}+</> : t("Any")}</b>
            </div>
            <input type="range" min={0} max={5} step={0.5} value={minRating}
              onChange={(e) => { setMinRating(+e.target.value); setShown(PAGE); }} style={{ width: "100%" }} />

            {useWkday && (
              <>
                <div className="between" style={{ marginTop: 14 }}>
                  <span className="label" style={{ margin: 0 }}>{useWkend ? t("Max weekday price") : t("Max price")}</span>
                  <b className="tiny">{maxWkday < 20 ? t("€{n}/hr", { n: maxWkday }) : t("Any")}</b>
                </div>
                <input type="range" min={6} max={20} step={1} value={maxWkday}
                  onChange={(e) => { setMaxWkday(+e.target.value); setShown(PAGE); }} style={{ width: "100%" }} />
              </>
            )}

            {useWkend && (
              <>
                <div className="between" style={{ marginTop: 14 }}>
                  <span className="label" style={{ margin: 0 }}>{useWkday ? t("Max weekend price") : t("Max price")}</span>
                  <b className="tiny">{maxWkend < 20 ? t("€{n}/hr", { n: maxWkend }) : t("Any")}</b>
                </div>
                <input type="range" min={6} max={20} step={1} value={maxWkend}
                  onChange={(e) => { setMaxWkend(+e.target.value); setShown(PAGE); }} style={{ width: "100%" }} />
              </>
            )}

            <div className="row between" style={{ marginTop: 18, cursor: "pointer" }} onClick={() => { setVerifiedOnly((v) => !v); setShown(PAGE); }}>
              <span className="label" style={{ margin: 0 }}>{t("Verified only")}</span>
              <div className={"switch" + (verifiedOnly ? " on" : "")}><div className="switch__dot" /></div>
            </div>

            <button className="btn" style={{ marginTop: 20 }} onClick={() => setSheet(null)}>
              {tn(ranked.length, "Show {n} cleaner", "Show {n} cleaners")}
            </button>
          </div>
        </div>,
        sheetHost,
      )}
      {savedMsg && <div className="savedtoast" role="status"><Heart size={13} fill="currentColor" />{savedMsg}</div>}
    </div>
  );
}

function CleanerCard({
  c, fav, onFav, onOpen, rate, mixed, pick, busyReason,
}: {
  c: Cleaner;
  fav: boolean;
  onFav: () => void;
  onOpen?: () => void;
  rate: number;
  mixed: boolean;
  pick?: boolean;
  busyReason?: string;
}) {
  const busy = busyReason !== undefined;
  const badge = pick ? { label: "Top pick", cls: "pick" } : busy ? null : cleanerBadges(c)[0];
  return (
    <div className={"clcard" + (busy ? " clcard--busy" : "")} onClick={busy ? undefined : onOpen}
      role="button" tabIndex={busy ? -1 : 0} aria-disabled={busy || undefined}
      onKeyDown={(e) => {
        if (busy || e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault(); onOpen?.();
      }}>
      <Avatar photoUrl={c.photoUrl} emoji={c.photo} name={c.name} className="avatar lg" grayscale={busy} />
      <div className="clcard__mid">
        <div className="clcard__name"><span className="clcard__nm">{c.name}</span></div>
        {c.companyName && <span className="cobadge">{c.companyLogo && <img src={c.companyLogo} alt="" />}{c.companyName}</span>}
        <div className="clcard__meta">
          <span className="stars"><Star size={13} fill="currentColor" strokeWidth={0} style={{ verticalAlign: "-2px" }} /> {c.rating.toFixed(1)}</span>
          <span className="muted tiny">({c.reviewsCount})</span>
          {badge && <span className={"minibadge " + badge.cls}>{t(badge.label)}</span>}
          {busy && <span className="busytag">{busyReason}</span>}
        </div>
      </div>
      <div className="clcard__price" style={busy ? { opacity: .5 } : undefined}>
        {mixed && !busy ? (
          <div className="ratemix">
            <div><span className="ratemix__lbl">{t("Wkday")}</span> <b>€{c.rateWeekday}</b></div>
            <div><span className="ratemix__lbl">{t("Wknd")}</span> <b>€{c.rateWeekend}</b></div>
          </div>
        ) : (
          <div className="clcard__rate">€{rate}<span className="clcard__per">{t("/hr")}</span></div>
        )}
      </div>
      <button
        className={"heart clcard__heart" + (fav ? " on" : "")}
        onClick={(e) => { e.stopPropagation(); onFav(); }}
        aria-label={t("Favourite")}
      ><Heart size={18} fill={fav ? "currentColor" : "none"} /></button>
    </div>
  );
}

type FavRow = { c: Cleaner; status: { free: boolean; reason: string } };

function FavouritesView({
  available, busy, favourites, toggleFavourite, rateOf, mixed, nav,
}: {
  available: FavRow[];
  busy: FavRow[];
  favourites: string[];
  toggleFavourite: (id: string) => void;
  rateOf: (c: Cleaner) => number;
  mixed: boolean;
  nav: ReturnType<typeof useNavigate>;
}) {
  const total = available.length + busy.length;

  if (total === 0) {
    return (
      <div className="emptyjobs">
        <Mascot mood="love" size={88} style={{ marginBottom: 12 }} />
        <b style={{ fontSize: 16 }}>{t("No favourites yet")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("Tap the heart on any cleaner to save them here.")}</p>
      </div>
    );
  }

  return (
    <div>
      <p className="tiny muted" style={{ margin: "0 2px 10px" }}>
        {tn(total, "{free} of your {n} favourite free for this slot", "{free} of your {n} favourites free for this slot", { free: available.length })}
      </p>

      {available.length > 0 && (
        <>
          <div className="favhdr"><span className="favdot favdot--free" /> {t("Available for this slot")}</div>
          {available.map(({ c }) => (
            <CleanerCard key={c.id} c={c} fav={favourites.includes(c.id)} onFav={() => toggleFavourite(c.id)}
              onOpen={() => nav("/cleaner/" + c.id)} rate={rateOf(c)} mixed={mixed} />
          ))}
        </>
      )}

      {busy.length > 0 && (
        <>
          <div className="favhdr" style={{ marginTop: available.length > 0 ? 18 : 4 }}>
            <span className="favdot favdot--busy" /> {t("Not available for this slot")}
          </div>
          {busy.map(({ c, status }) => (
            <CleanerCard key={c.id} c={c} fav={favourites.includes(c.id)} onFav={() => toggleFavourite(c.id)}
              rate={rateOf(c)} mixed={mixed} busyReason={status.reason} />
          ))}
          <p className="tiny muted" style={{ margin: "10px 2px 0", textAlign: "center" }}>
            {t("Change the date or time to free these up.")}
          </p>
        </>
      )}
    </div>
  );
}
