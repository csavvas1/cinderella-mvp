import { useState, type ReactNode } from "react";
import { Bell, ChevronRight, ClipboardList, CreditCard, Home, Mail, MessageCircle, Scale, Settings, ShieldCheck, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { t } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { monetisationEnabled } from "../../data/platform";
import Mascot from "../../components/Mascot";
import SettingsSheet from "../../components/SettingsSheet";
import LegalDocModal from "../../components/LegalDocModal";
import { LEGAL_DOCS } from "../../data/legal";

export default function GuestAccount() {
  const { requireAccount } = useStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");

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

  const row = (Icon: typeof Home, label: string, onClick: () => void) => (
    <div className="setrow setrow--tap" onClick={onClick}>
      <div className="setrow__main">
        <span className="setrow__ic"><Icon size={17} /></span>
        <span className="setrow__label">{label}</span>
      </div>
      <span className="dayrow__chev"><ChevronRight size={16} /></span>
    </div>
  );

  const sheet = (title: string, onClose: () => void, children: ReactNode) => (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );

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

      <div className="card setgroup acct-grp" data-tour="account-menu">
        {row(Home, t("My properties"), () => requireAccount("properties"))}
        {monetisationEnabled() && row(CreditCard, t("Cards"), () => requireAccount("cards"))}
        {row(ClipboardList, t("Booking history"), () => requireAccount("properties"))}
        {row(Bell, t("Notifications"), () => requireAccount("properties"))}
        {row(Settings, t("Settings"), () => setSettingsOpen(true))}
        {row(MessageCircle, t("Chat with support"), () => setSupportOpen(true))}
        {row(ShieldCheck, t("Privacy"), () => setPrivacyOpen(true))}
      </div>

      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}

      {supportOpen && sheet(t("Chat with support"), () => setSupportOpen(false), (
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
      ))}

      {privacyOpen && sheet(t("Privacy"), () => setPrivacyOpen(false), (
        <div className="card setgroup">
          {row(Scale, t("Legal & policies"), () => setLegalOpen(true))}
        </div>
      ))}

      {legalOpen && sheet(t("Legal & policies"), () => setLegalOpen(false), (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          {LEGAL_DOCS.map((d, i) => (
            <button key={d.id} className="legalrow" onClick={() => setDoc(d.id)}
              style={{ borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
              <span className="legalrow__txt"><b>{t(d.title)}</b></span>
              <span className="tiny muted">{t("View")} <ChevronRight size={12} style={{ verticalAlign: "-2px" }} /></span>
            </button>
          ))}
        </div>
      ))}

      {doc && <LegalDocModal docId={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}
