import { useMemo, useState } from "react";
import { X, Star, Check, Plus, Heart } from "lucide-react";
import { useStore } from "../context/AppStore";
import { cleanerBadges, marketStats } from "../data/cleaners";
import Avatar from "./Avatar";
import Mascot from "./Mascot";
import RiveMascot from "./RiveMascot";
import type { Cleaner } from "../types";
import { t, tn, localized } from "../lib/i18n";

// Cleaner picker for auto-dispatch. Mirrors the manual-booking cleaner browser
// (CleanerList): avatars, rating, badges, price, favourites + sort — but tapping
// a card SELECTS a cleaner instead of navigating.
//   mode="priority": multi-select, tap toggles membership in `selected`.
//   mode="single":   tap picks exactly one (onPick), used for the owner fallback.
// Pool = real agents + mock directory (deduped), optionally city-filtered.

type Sort = "rating" | "price" | "reviews" | "favourites";
const SORTS: { key: Sort; label: string }[] = localized(() => [
  { key: "rating", label: t("Top rated") },
  { key: "price", label: t("Cheapest") },
  { key: "reviews", label: t("Most reviewed") },
  { key: "favourites", label: t("Favourites") },
]);

export default function DispatchCleanerPicker({
  city, mode, selected = [], onToggle, onPick, onClose,
}: {
  city?: string;
  mode: "priority" | "single";
  selected?: string[];
  onToggle?: (id: string) => void;
  onPick?: (id: string) => void;
  onClose: () => void;
}) {
  const { cleaners, favourites, toggleFavourite } = useStore();
  const [sort, setSort] = useState<Sort>("rating");

  const pool = useMemo(() => {
    // real signed-up agents only (no mock directory) — the pilot never lists or
    // assigns a fake cleaner.
    let list = [...cleaners];
    if (city) list = list.filter((c) => c.serviceCities?.includes(city) || c.city === city);
    return list;
  }, [cleaners, city]);

  const stats = useMemo(() => marketStats("weekday", pool), [pool]);

  const ranked = useMemo(() => {
    let list = [...pool];
    if (sort === "favourites") list = list.filter((c) => favourites.includes(c.id));
    list.sort((a, b) => {
      if (sort === "price") return a.rateWeekday - b.rateWeekday;
      if (sort === "reviews") return b.reviewsCount - a.reviewsCount;
      return b.rating - a.rating; // rating (and favourites) default
    });
    return list;
  }, [pool, sort, favourites]);

  function choose(id: string) {
    if (mode === "single") onPick?.(id);
    else onToggle?.(id);
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 10 }}>
          <b style={{ fontSize: 16 }}>{mode === "single" ? t("Pick a cleaner") : t("Add priority cleaners")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>

        {/* market snapshot */}
        <div className="mkt">
          <div className="mkt__item"><div className="mkt__val">€{stats.avg}</div><div className="mkt__lbl">{t("Avg / hr")}</div></div>
          <div className="mkt__sep" />
          <div className="mkt__item"><div className="mkt__val">€{stats.typical}</div><div className="mkt__lbl">{t(stats.typicalLabel.replace(" (median)", ""))}</div></div>
          <div className="mkt__sep" />
          <div className="mkt__item"><div className="mkt__val"><Star size={14} fill="currentColor" strokeWidth={0} style={{ verticalAlign: "-2px" }} /> {stats.avgRating}</div><div className="mkt__lbl">{t("Avg rating")}</div></div>
        </div>

        {/* sort */}
        <div className="label" style={{ marginTop: 14 }}>{t("Sort by")}</div>
        <div className="sortgrid">
          {SORTS.map((s) => (
            <button key={s.key} className={"sortbtn" + (sort === s.key ? " active" : "")} onClick={() => setSort(s.key)}>
              {s.label}
            </button>
          ))}
        </div>

        <p className="tiny muted" style={{ margin: "12px 2px 8px" }}>
          {tn(ranked.length, "{n} cleaner", "{n} cleaners")}
          {mode === "priority" && selected.length > 0 && ` · ${t("{n} selected", { n: selected.length })}`}
        </p>

        {ranked.length === 0 ? (
          <div className="emptyjobs" style={{ padding: "28px 16px" }}>
            {sort === "favourites" ? <Mascot mood="wave" size={72} style={{ marginBottom: 10 }} /> : <RiveMascot mood="Sleepy" size={72} style={{ marginBottom: 10 }} fallback={<Mascot mood="sleepy" size={72} />} />}
            <b style={{ fontSize: 15 }}>{sort === "favourites" ? t("No favourites yet") : t("No cleaners here yet")}</b>
            <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>
              {sort === "favourites" ? t("Tap the heart on any cleaner to save them here.") : t("We're onboarding more cleaners in your area.")}
            </p>
          </div>
        ) : (
          ranked.map((c) => {
            const on = selected.includes(c.id);
            return (
              <div key={c.id} className={"clcard" + (on ? " clcard--sel" : "")} onClick={() => choose(c.id)}>
                <Avatar photoUrl={c.photoUrl} emoji={c.photo} name={c.name} className="avatar lg" />
                <div className="clcard__mid">
                  <div className="clcard__name">
                    {c.name}
                    <button className={"heart" + (favourites.includes(c.id) ? " on" : "")}
                      onClick={(e) => { e.stopPropagation(); toggleFavourite(c.id); }}
                      title={t("Favourite")}>{favourites.includes(c.id) ? <Heart size={18} fill="currentColor" /> : <Heart size={18} />}</button>
                  </div>
                  <div className="clcard__meta">
                    <span className="stars"><Star size={14} fill="currentColor" strokeWidth={0} style={{ verticalAlign: "-2px" }} /> {c.rating.toFixed(1)}</span>
                    <span className="muted tiny">· {c.reviewsCount}</span>
                  </div>
                  <div className="badgerow">
                    {cleanerBadges(c).map((b) => <span key={b.label} className={"minibadge " + b.cls}>{t(b.label)}</span>)}
                  </div>
                </div>
                <div className="clcard__price">
                  <div className="clcard__rate">€{c.rateWeekday}</div>
                  <div className="muted tiny">{t("/ hour")}</div>
                  {mode === "priority" && (
                    <span className={"dpick__check" + (on ? " on" : "")} style={{ marginTop: 6 }}>{on ? <Check size={16} /> : <Plus size={16} />}</span>
                  )}
                </div>
              </div>
            );
          })
        )}

        {mode === "priority" && <button className="btn" style={{ marginTop: 12 }} onClick={onClose}>{t("Done")}</button>}
      </div>
    </div>
  );
}
