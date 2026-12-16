import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search, X } from "lucide-react";
import { callingCode, countriesIn, countryOf, regionName, validatePhone, type CountryCode } from "../lib/phone";
import { lang, t } from "../lib/i18n";

export function countryName(code: CountryCode): string {
  return regionName(code, lang);
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function phoneError(raw: string, country: CountryCode): string {
  const r = validatePhone(raw, country);
  if (r.ok) return "";
  return r.reason === "fake"
    ? t("This number doesn't look real. Enter your own mobile.")
    : t("Enter a valid mobile number for {country}.", { country: countryName(country) });
}

export function CountrySheet({ value, onPick, onClose }: { value: CountryCode; onPick: (c: CountryCode) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const all = useMemo(() => countriesIn(lang), []);
  const list = useMemo(() => {
    const s = fold(q.trim().replace(/^\+/, ""));
    if (!s) return all;
    return all.filter((c) =>
      fold(c.name).includes(s) || fold(regionName(c.code)).includes(s) || c.code.toLowerCase() === s || c.dial.startsWith(s));
  }, [q, all]);
  const ui = (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal ccsheet" role="dialog" aria-label={t("Country code")} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 10 }}>
          <b style={{ fontSize: 16 }}>{t("Country code")}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="phonefield">
          <Search size={16} className="phonefield__ic" />
          <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search country")} />
        </div>
        <div className="ccsheet__list">
          {list.map((c) => (
            <button key={c.code} type="button" className={"ccsheet__row" + (c.code === value ? " on" : "")}
              aria-current={c.code === value || undefined} onClick={() => { onPick(c.code); onClose(); }}>
              <span>{c.name}</span><b>+{c.dial}</b>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}

export default function PhoneInput({ id, value, onChange, country, onCountry, autoFocus, bad }: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  country: CountryCode;
  onCountry: (c: CountryCode) => void;
  autoFocus?: boolean;
  bad?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  // a number typed or prefilled with its own +code drives the country button
  useEffect(() => {
    const c = countryOf(value);
    if (c && c !== country) onCountry(c);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={"phonein" + (bad ? " bad" : "")}>
      <button type="button" className="phonein__cc" onClick={() => setPicking(true)} title={t("Country code")}>
        {country} +{callingCode(country)} <ChevronDown size={13} strokeWidth={2.4} />
      </button>
      <input id={id} className="input" type="tel" inputMode="tel" autoComplete="tel" autoFocus={autoFocus}
        value={value} onChange={(e) => onChange(e.target.value)} />
      {picking && <CountrySheet value={country} onPick={onCountry} onClose={() => setPicking(false)} />}
    </div>
  );
}
