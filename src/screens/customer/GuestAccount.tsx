import { useState } from "react";
import { ChevronRight, CreditCard, Globe, Heart, Home, Mail, MessageCircle, Palette, Scale, Vibrate, Volume2 } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { lang, t } from "../../lib/i18n";
import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../../lib/feel";
import { supabase } from "../../lib/supabase";
import { monetisationEnabled } from "../../data/platform";
import Mascot from "../../components/Mascot";
import LegalDocModal from "../../components/LegalDocModal";
import { LEGAL_DOCS } from "../../data/legal";
import { LANG_OPTS, THEME_OPTS } from "../../components/SettingsSheet";

export default function GuestAccount() {
  const { requireAccount, favourites, themePref, setThemePref, setLanguage } = useStore();
  const [feel, setFeel] = useState<FeelPrefs>(getFeelPrefs);
  const [supportOpen, setSupportOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");

  function toggleFeel(k: keyof FeelPrefs) {
    const next = { ...feel, [k]: !feel[k] };
    setFeelPrefs(next);
    setFeel(next);
  }

  async function send() {
    setErr("");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || !body.trim()) { setErr(t("Add your email and a message")); return; }
    setSending(true);
    const { error } = await supabase.from("guest_support").insert({ email: email.trim(), body: body.trim().slice(0, 2000) });
    setSending(false);
    if (error) { setErr(t("Couldn't send. Please try again.")); return; }
    setSent(true);
    setBody("");
  }

  const chev = <span className="dayrow__chev"><ChevronRight size={16} /></span>;

  return (
    <div className="pad gacc">
      <div className="acct-hero">
        <Mascot mood="wave" size={72} />
        <div className="acct-hero__name">{t("Hi there")}</div>
        <div className="acct-hero__email">{t("You're looking around as a guest")}</div>
        <div className="gacc__btns">
          <button className="btn" onClick={() => requireAccount("properties")}>{t("Create account")}</button>
          <button className="btn secondary" onClick={() => requireAccount("signin")}>{t("Sign in")}</button>
        </div>
      </div>

      <div className="label">{t("Your stuff")}</div>
      <div className="card setgroup" data-tour="account-menu">
        <div className="setrow setrow--tap" onClick={() => requireAccount("properties")}>
          <div className="setrow__main"><span className="setrow__ic"><Home size={17} /></span><span className="setrow__label">{t("My properties")}</span></div>
          {chev}
        </div>
        {monetisationEnabled() && (
          <div className="setrow setrow--tap" onClick={() => requireAccount("cards")}>
            <div className="setrow__main"><span className="setrow__ic"><CreditCard size={17} /></span><span className="setrow__label">{t("Cards")}</span></div>
            {chev}
          </div>
        )}
        <div className="setrow">
          <div className="setrow__main"><span className="setrow__ic"><Heart size={17} /></span><span className="setrow__label">{t("Saved cleaners")}</span></div>
          <span className="tiny muted">{favourites.length}</span>
        </div>
      </div>

      <div className="label">{t("Settings")}</div>
      <div className="card setgroup">
        <div className="setrow">
          <div className="setrow__main"><span className="setrow__ic"><Palette size={17} /></span><span className="setrow__label">{t("Appearance")}</span></div>
          <div className="segmini">
            {THEME_OPTS.map((o) => <button key={o.v} className={themePref === o.v ? "active" : ""} onClick={() => setThemePref(o.v)}>{o.t}</button>)}
          </div>
        </div>
        <div className="setrow">
          <div className="setrow__main"><span className="setrow__ic"><Globe size={17} /></span><span className="setrow__label">{t("Language")}</span></div>
          <div className="segmini">
            {LANG_OPTS.map((o) => <button key={o.v} className={lang === o.v ? "active" : ""} onClick={() => { if (o.v !== lang) setLanguage(o.v); }}>{o.t}</button>)}
          </div>
        </div>
      </div>

      <div className="label">{t("Feel")}</div>
      <div className="card setgroup">
        <div className="setrow setrow--tap" onClick={() => toggleFeel("sound")}>
          <div className="setrow__main"><span className="setrow__ic"><Volume2 size={17} /></span><span className="setrow__label">{t("Sounds")}</span></div>
          <div role="switch" aria-checked={feel.sound} aria-label={t("Sounds")} className={"switch" + (feel.sound ? " on" : "")}><div className="switch__dot" /></div>
        </div>
        {canVibrate && (
          <div className="setrow setrow--tap" onClick={() => toggleFeel("vibrate")}>
            <div className="setrow__main"><span className="setrow__ic"><Vibrate size={17} /></span><span className="setrow__label">{t("Vibration")}</span></div>
            <div role="switch" aria-checked={feel.vibrate} aria-label={t("Vibration")} className={"switch" + (feel.vibrate ? " on" : "")}><div className="switch__dot" /></div>
          </div>
        )}
      </div>

      <div className="label">{t("Help")}</div>
      <div className="card setgroup">
        <div className="setrow setrow--tap" onClick={() => setSupportOpen((v) => !v)}>
          <div className="setrow__main"><span className="setrow__ic"><MessageCircle size={17} /></span><span className="setrow__label">{t("Chat with support")}</span></div>
          {chev}
        </div>
        {supportOpen && (
          <div className="gacc__support">
            {sent ? (
              <div className="gacc__sent"><Mail size={16} />{t("We'll reply by email")}</div>
            ) : (
              <>
                <input className="input" type="email" inputMode="email" autoComplete="email" placeholder={t("Your email")} value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
                <textarea className="input" rows={3} maxLength={2000} placeholder={t("Message")} value={body} onChange={(e) => setBody(e.target.value)} />
                {err && <div className="loginerr">{err}</div>}
                <button className="btn" disabled={sending} onClick={send}>{t("Send")}</button>
              </>
            )}
          </div>
        )}
        <div className="setrow setrow--tap" onClick={() => setLegalOpen((v) => !v)}>
          <div className="setrow__main"><span className="setrow__ic"><Scale size={17} /></span><span className="setrow__label">{t("Legal & policies")}</span></div>
          {chev}
        </div>
        {legalOpen && LEGAL_DOCS.map((d) => (
          <div key={d.id} className="setrow setrow--tap setrow--sub" onClick={() => setDoc(d.id)}>
            <span className="setrow__label">{t(d.title)}</span>{chev}
          </div>
        ))}
      </div>
      {doc && <LegalDocModal docId={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}
