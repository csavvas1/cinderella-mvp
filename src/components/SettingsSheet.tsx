import { useState, type ReactNode } from "react";
import { Globe, Palette, Vibrate, Volume2, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import { lang, localized, t, type Lang } from "../lib/i18n";
import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../lib/feel";

// Each option names itself in its own language so it is findable from either side.
export const LANG_OPTS: { v: Lang; t: string }[] = [
  { v: "el", t: "Ελληνικά" },
  { v: "en", t: "English" },
];

export const THEME_OPTS = localized(() => [
  { v: "system", t: t("System") },
  { v: "light", t: t("Light") },
  { v: "dark", t: t("Dark") },
] as const);

export default function SettingsSheet({ onClose, extraRows, footer }: { onClose: () => void; extraRows?: ReactNode; footer?: ReactNode }) {
  const { themePref, setThemePref, setLanguage } = useStore();
  const [feel, setFeel] = useState<FeelPrefs>(getFeelPrefs);

  function toggleFeel(k: keyof FeelPrefs) {
    const next = { ...feel, [k]: !feel[k] };
    setFeelPrefs(next);
    setFeel(next);
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{t("Settings")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="card setgroup">
          {extraRows}
          <div className="setrow setrow--seg">
            <div className="setrow__main">
              <span className="setrow__ic"><Palette size={17} /></span>
              <span className="setrow__label">{t("Appearance")}</span>
            </div>
            <div className="segmini">
              {THEME_OPTS.map((o) => (
                <button key={o.v} className={themePref === o.v ? "active" : ""} onClick={() => setThemePref(o.v)}>{o.t}</button>
              ))}
            </div>
          </div>
          <div className="setrow setrow--seg">
            <div className="setrow__main">
              <span className="setrow__ic"><Globe size={17} /></span>
              <span className="setrow__label">{t("Language")}</span>
            </div>
            <div className="segmini">
              {LANG_OPTS.map((o) => (
                <button key={o.v} className={lang === o.v ? "active" : ""} onClick={() => { if (o.v !== lang) setLanguage(o.v); }}>{o.t}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="label">{t("Feel")}</div>
        <div className="card setgroup">
          <div className="setrow setrow--tap" onClick={() => toggleFeel("sound")}>
            <div className="setrow__main">
              <span className="setrow__ic"><Volume2 size={17} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="setrow__label">{t("Sounds")}</div>
                <div className="setrow__sub">{t("Soft chime when a booking is confirmed or a cleaning is done")}</div>
              </div>
            </div>
            <div role="switch" aria-checked={feel.sound} aria-label={t("Sounds")} className={"switch" + (feel.sound ? " on" : "")}><div className="switch__dot" /></div>
          </div>
          {canVibrate && (
            <div className="setrow setrow--tap" onClick={() => toggleFeel("vibrate")}>
              <div className="setrow__main">
                <span className="setrow__ic"><Vibrate size={17} /></span>
                <div style={{ minWidth: 0 }}>
                  <div className="setrow__label">{t("Vibration")}</div>
                  <div className="setrow__sub">{t("Short buzz on important moments")}</div>
                </div>
              </div>
              <div role="switch" aria-checked={feel.vibrate} aria-label={t("Vibration")} className={"switch" + (feel.vibrate ? " on" : "")}><div className="switch__dot" /></div>
            </div>
          )}
        </div>
        {footer}
      </div>
    </div>
  );
}
