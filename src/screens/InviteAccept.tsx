import { useEffect, useState } from "react";
import { useStore } from "../context/AppStore";
import Mascot from "../components/Mascot";
import RiveMascot from "../components/RiveMascot";
import { lookupInvite, acceptInvite, DEMO_INVITE_TOKEN, type InvitePreview } from "../lib/team";
import { t } from "../lib/i18n";

// Staff land here from the invite email (?invite=TOKEN). Name and email are
// fixed by the company; the staff member only picks a secret to sign in with.
export default function InviteAccept({ token, onDone }: { token: string; onDone: () => void }) {
  const { loginDemo, login, beginAuthTransition, endAuthTransition } = useStore();
  const [info, setInfo] = useState<InvitePreview | null>(null);
  const [bad, setBad] = useState(false);
  const [secret, setSecret] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    lookupInvite(token).then(setInfo).catch(() => setBad(true));
  }, [token]);

  async function submit() {
    setErr("");
    if (secret.length < 8) { setErr(t("Use at least 8 characters.")); return; }
    if (secret !== confirm) { setErr(t("Passwords don't match.")); return; }
    setBusy(true);
    try {
      const { email } = await acceptInvite(token, secret);
      if (token === DEMO_INVITE_TOKEN) { sessionStorage.setItem("demo-staff-new", "1"); onDone(); loginDemo("staff"); return; }
      beginAuthTransition();
      const res = await login(email, secret);
      if (res.error) { endAuthTransition(); setErr(res.error); setBusy(false); return; }
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  const company = info?.company;
  return (
    <div className="screen login-hero" style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: "56px 26px 36px", background: "var(--splash-bg)" }}>
      {(bad || !info) && (
        <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: "18%", display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          {bad ? <RiveMascot mood="Sleepy" size={88} fallback={<Mascot mood="sleepy" size={88} />} /> : <Mascot mood="hello" size={88} />}
        </div>
      )}
      <div style={{ position: "relative", zIndex: 1 }}>
        {bad ? (
          <div className="card" style={{ textAlign: "center" }}>
            <b style={{ fontSize: 17 }}>{t("Invite not valid")}</b>
            <p className="sub" style={{ marginTop: 6 }}>{t("This invite is no longer valid. Ask your company to send a new one.")}</p>
            <div style={{ height: 12 }} />
            <button className="btn secondary" onClick={onDone}>{t("Go to sign in")}</button>
          </div>
        ) : !info ? (
          <div className="card" style={{ textAlign: "center" }}><span className="tiny muted">{t("Loading…")}</span></div>
        ) : (
          <form noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) submit(); }}>
            <div className="invitehead">
              <span className="invitehead__logo">
                {company?.logoUrl ? <img src={company.logoUrl} alt="" /> : (company?.name || "?").slice(0, 1).toUpperCase()}
              </span>
              <h1>{t("{company} invited you", { company: company?.name ?? "" })}</h1>
              <p>{info.invite.role === "admin"
                ? t("You're joining as an admin. Set a password to start managing the team on Cinderella.")
                : t("Set a password to start getting jobs on Cinderella.")}</p>
            </div>
            <div className="card" style={{ marginBottom: 16 }}>
              <label className="flabel" htmlFor="inv-name">{t("Name")}</label>
              <input id="inv-name" className="input" value={`${info.invite.firstName} ${info.invite.lastName}`} readOnly disabled />
              <div style={{ height: 10 }} />
              <label className="flabel" htmlFor="inv-email">{t("Email")}</label>
              <input id="inv-email" className="input" value={info.invite.email} readOnly disabled autoComplete="username" />
              <div style={{ height: 10 }} />
              <label className="flabel" htmlFor="inv-s1">{t("Password")}</label>
              <div className="pwfield">
                <input id="inv-s1" className="input" type={show ? "text" : "password"} autoComplete="new-password"
                  value={secret} onChange={(e) => setSecret(e.target.value)} autoFocus />
                <button type="button" className="pwfield__eye" onClick={() => setShow((s) => !s)}>{show ? t("Hide") : t("Show")}</button>
              </div>
              <div style={{ height: 10 }} />
              <label className="flabel" htmlFor="inv-s2">{t("Confirm password")}</label>
              <input id="inv-s2" className="input" type={show ? "text" : "password"} autoComplete="new-password"
                value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              {err && <div className="loginerr" role="alert">{err}</div>}
            </div>
            <button className="btn" type="submit" disabled={busy}>{busy ? t("Joining…") : t("Join {company}", { company: company?.name ?? "" })}</button>
          </form>
        )}
      </div>
    </div>
  );
}
