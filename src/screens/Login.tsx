import { useEffect, useState, type ReactNode } from "react";
import { useStore } from "../context/AppStore";
import WordmarkGreek from "../components/WordmarkGreek";
import Mascot from "../components/Mascot";
import { prefetchBiometricOptions } from "../lib/webauthn";
import { Briefcase, Check, Eye, EyeOff, Home } from "lucide-react";
import { lang, setLang, t, type Lang } from "../lib/i18n";

const DEMO_BIO_EMAIL = "savvas@cinderella.cy";

// Detect mobile platform to pick the matching biometric icon.
function detectPlatform(): "ios" | "android" | "other" {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

// Apple Face ID logo — official corner-bracket frame with eyes, nose, smile.
function FaceIDIcon({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 56 56" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-label={t("Face ID")}>
      {/* corner brackets */}
      <path d="M4 18V10a6 6 0 0 1 6-6h8" />
      <path d="M38 4h8a6 6 0 0 1 6 6v8" />
      <path d="M52 38v8a6 6 0 0 1-6 6h-8" />
      <path d="M18 52h-8a6 6 0 0 1-6-6v-8" />
      {/* eyes */}
      <path d="M19 21v6" />
      <path d="M37 21v6" />
      {/* nose */}
      <path d="M28 20v9a3 3 0 0 1-3 3h-1.5" />
      {/* smile */}
      <path d="M20 38a12 12 0 0 0 16 0" />
    </svg>
  );
}

// Material Design "fingerprint" icon, the glyph Android itself uses.
function FingerprintIcon({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-label={t("Fingerprint")}>
      <path d="M17.81 4.47c-.08 0-.16-.02-.23-.06C15.66 3.42 14 3 12.01 3c-1.98 0-3.86.47-5.57 1.41-.24.13-.54.04-.68-.2-.13-.24-.04-.55.2-.68C7.82 2.52 9.86 2 12.01 2c2.13 0 3.99.47 6.03 1.52.25.13.34.43.21.67-.09.18-.26.28-.44.28zM3.5 9.72c-.1 0-.2-.03-.29-.09-.23-.16-.28-.47-.12-.7.99-1.4 2.25-2.5 3.75-3.27C9.98 4.04 14 4.03 17.15 5.65c1.5.77 2.76 1.86 3.75 3.25.16.22.11.54-.12.7-.23.16-.54.11-.7-.12-.9-1.26-2.04-2.25-3.39-2.94-2.87-1.47-6.54-1.47-9.4.01-1.36.7-2.5 1.7-3.4 2.96-.08.14-.23.21-.39.21zm6.25 12.07c-.13 0-.26-.05-.35-.15-.87-.87-1.34-1.43-2.01-2.64-.69-1.23-1.05-2.73-1.05-4.34 0-2.97 2.54-5.39 5.66-5.39s5.66 2.42 5.66 5.39c0 .28-.22.5-.5.5s-.5-.22-.5-.5c0-2.42-2.09-4.39-4.66-4.39-2.57 0-4.66 1.97-4.66 4.39 0 1.44.32 2.77.93 3.85.64 1.15 1.08 1.64 1.85 2.42.19.2.19.51 0 .71-.11.1-.24.15-.37.15zm7.17-1.85c-1.19 0-2.24-.3-3.1-.89-1.49-1.01-2.38-2.65-2.38-4.39 0-.28.22-.5.5-.5s.5.22.5.5c0 1.41.72 2.74 1.94 3.56.71.48 1.54.71 2.54.71.24 0 .64-.03 1.04-.1.27-.05.53.13.58.41.05.27-.13.53-.41.58-.57.11-1.07.12-1.21.12zM14.91 22c-.04 0-.09-.01-.13-.02-1.59-.44-2.63-1.03-3.72-2.1-1.4-1.39-2.17-3.24-2.17-5.22 0-1.62 1.38-2.94 3.08-2.94 1.7 0 3.08 1.32 3.08 2.94 0 1.07.93 1.94 2.08 1.94s2.08-.87 2.08-1.94c0-3.77-3.25-6.83-7.25-6.83-2.84 0-5.44 1.58-6.61 4.03-.39.81-.59 1.76-.59 2.8 0 .78.07 2.01.67 3.61.1.26-.03.55-.29.64-.26.1-.55-.04-.64-.29-.49-1.31-.73-2.61-.73-3.96 0-1.2.23-2.29.68-3.24 1.33-2.79 4.28-4.6 7.51-4.6 4.55 0 8.25 3.51 8.25 7.83 0 1.62-1.38 2.94-3.08 2.94s-3.08-1.32-3.08-2.94c0-1.07-.93-1.94-2.08-1.94s-2.08.87-2.08 1.94c0 1.71.66 3.31 1.87 4.51.95.94 1.86 1.46 3.27 1.85.27.07.42.35.35.61-.05.23-.26.38-.47.38z" />
    </svg>
  );
}

function BiometricIcon({ size = 28 }: { size?: number }) {
  const plat = detectPlatform();
  if (plat === "android") return <FingerprintIcon size={size} />;
  return <FaceIDIcon size={size} />; // iOS + desktop default
}

const bioLabel = detectPlatform() === "android" ? t("Log in with fingerprint") : t("Log in with Face ID");

/* Official brand marks (accurate paths) */
function GoogleIcon() {
  return (
    <svg className="socbtn__ic" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}
function AppleIcon() {
  return (
    <svg className="socbtn__ic" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path fill="currentColor" d="M17.05 12.54c-.02-2.07 1.69-3.06 1.77-3.11-.96-1.41-2.46-1.6-3-1.62-1.27-.13-2.49.75-3.14.75-.65 0-1.65-.73-2.71-.71-1.39.02-2.68.81-3.4 2.06-1.45 2.51-.37 6.23 1.04 8.27.69 1 1.51 2.12 2.58 2.08 1.04-.04 1.43-.67 2.69-.67 1.25 0 1.61.67 2.71.65 1.12-.02 1.83-1.02 2.51-2.02.79-1.16 1.12-2.28 1.14-2.34-.03-.01-2.18-.84-2.2-3.32zM15.01 5.79c.57-.69.96-1.65.85-2.61-.83.03-1.83.55-2.42 1.24-.53.61-.99 1.59-.87 2.53.92.07 1.87-.47 2.44-1.16z"/>
    </svg>
  );
}
function FacebookIcon() {
  return (
    <svg className="socbtn__ic" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path fill="#1877F2" d="M24 12c0-6.63-5.37-12-12-12S0 5.37 0 12c0 5.99 4.39 10.95 10.13 11.85v-8.38H7.08V12h3.05V9.36c0-3.01 1.79-4.67 4.53-4.67 1.31 0 2.69.23 2.69.23v2.95h-1.51c-1.49 0-1.96.93-1.96 1.87V12h3.33l-.53 3.47h-2.8v8.38C19.61 22.95 24 17.99 24 12z"/>
    </svg>
  );
}

// Boxed field with a floating label (input must come before its label).
function Fl({ id, label, bad, msg, className = "", children }: { id: string; label: string; bad?: boolean; msg?: string; className?: string; children: ReactNode }) {
  return (
    <div className={"sx__f" + (bad ? " bad" : "") + (className ? " " + className : "")}>
      <div className="sx__box">{children}<label htmlFor={id}>{label}</label></div>
      {bad && msg && <small>{msg}</small>}
    </div>
  );
}

// Pull a referral code out of the invite link. Supports ?ref=CODE on either the
// normal query string or inside the hash route (e.g. #/login?ref=CODE). Persisted
// to sessionStorage so it survives the redirect into the app.
function captureReferral(): string {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get("ref");
    const hash = window.location.hash;
    const qIdx = hash.indexOf("?");
    const fromHash = qIdx >= 0 ? new URLSearchParams(hash.slice(qIdx + 1)).get("ref") : null;
    const code = (fromSearch || fromHash || "").trim().toUpperCase();
    if (code) sessionStorage.setItem("pendingRef", code);
  } catch { /* ignore */ }
  return sessionStorage.getItem("pendingRef") || "";
}

export default function Login({ demoSignup = false }: { demoSignup?: boolean } = {}) {
  const { loginDemo, login, signup, resetPassword, biometricEnabled, biometricEmail, loginWithBiometric, disableBiometric, lastAccount, beginAuthTransition, endAuthTransition } = useStore();
  const [mode, setMode] = useState<"in" | "up">(() => {
    const keep = sessionStorage.getItem("login-mode"); sessionStorage.removeItem("login-mode");
    return keep === "up" || demoSignup || captureReferral() ? "up" : "in";
  });
  const [name, setName] = useState("");
  const [surname, setSurname] = useState("");
  const [isBiz, setIsBiz] = useState(demoSignup);
  const [bizName, setBizName] = useState("");
  const [phone, setPhone] = useState("");
  const [tried, setTried] = useState(false);
  const fullName = `${name.trim()} ${surname.trim()}`.trim();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false); // show/hide password toggle
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetMode, setResetMode] = useState(false);   // "Forgot password?" panel
  const [resetSent, setResetSent] = useState(false);

  // ---- client-side attempt throttle ----
  // After MAX_ATTEMPTS failed sign-in/up attempts, lock the button for a cooldown.
  // This is a UX guardrail only — the REAL rate limiting is server-side (Supabase
  // Auth rate limits + CAPTCHA). Attackers hitting the API directly bypass this.
  // State persists in localStorage so a page refresh can't reset the counter.
  const MAX_ATTEMPTS = 5;
  const COOLDOWN_MS = 60_000; // 1 minute lockout
  const THROTTLE_KEY = "login-throttle";
  const [lockUntil, setLockUntil] = useState<number>(() => {
    try { return JSON.parse(localStorage.getItem(THROTTLE_KEY) || "{}").lockUntil ?? 0; } catch { return 0; }
  });
  const [cooldown, setCooldown] = useState(0); // seconds remaining, for the label

  useEffect(() => {
    if (lockUntil <= Date.now()) { setCooldown(0); return; }
    const tick = () => setCooldown(Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000)));
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [lockUntil]);
  const locked = cooldown > 0;

  function readAttempts(): number {
    try { return JSON.parse(localStorage.getItem(THROTTLE_KEY) || "{}").attempts ?? 0; } catch { return 0; }
  }
  function recordFailure() {
    const attempts = readAttempts() + 1;
    if (attempts >= MAX_ATTEMPTS) {
      const until = Date.now() + COOLDOWN_MS;
      localStorage.setItem(THROTTLE_KEY, JSON.stringify({ attempts: 0, lockUntil: until }));
      setLockUntil(until);
    } else {
      localStorage.setItem(THROTTLE_KEY, JSON.stringify({ attempts, lockUntil: 0 }));
    }
  }
  function clearThrottle() {
    localStorage.removeItem(THROTTLE_KEY);
    setLockUntil(0);
  }

  async function sendReset() {
    setErr("");
    if (!email.trim()) { setErr(t("Enter your email first.")); return; }
    setBusy(true);
    const res = await resetPassword(email);
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    setResetSent(true);
  }
  // referral code auto-captured from the invite link (never typed manually)
  const refCode = captureReferral();
  const [scanning, setScanning] = useState(false);
  // returning-account quick screen vs the full sign-in/up form
  const [useDifferent, setUseDifferent] = useState(false);
  const bioForLast = biometricEnabled && biometricEmail === lastAccount?.email;
  // quick screen only makes sense when Face ID / biometric is set for the last
  // account; otherwise show the normal sign-in form (no lone arrow button).
  const showQuick = bioForLast && !useDifferent && !refCode && !demoSignup;
  useEffect(() => {
    if (showQuick && biometricEmail && biometricEmail !== DEMO_BIO_EMAIL) prefetchBiometricOptions(biometricEmail);
  }, [showQuick, biometricEmail]);

  const pwLong = password.length >= 6;
  const pwMatch = !!confirm && password === confirm;
  const fieldErr: Record<string, string> = {};
  if (mode === "up") {
    if (!name.trim()) fieldErr.name = t("Required");
    if (!surname.trim()) fieldErr.surname = t("Required");
    if (isBiz && !bizName.trim()) fieldErr.biz = t("Enter your company name.");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fieldErr.email = t("Enter a valid email.");
    if (phone.replace(/\D/g, "").length < 8) fieldErr.phone = t("Enter a valid mobile number.");
    if (!pwLong) fieldErr.pw = t("Password must be at least 6 characters.");
    if (!pwMatch) fieldErr.confirm = t("Passwords don't match.");
  }
  const bad = (k: string) => tried && !!fieldErr[k];

  async function submit() {
    setErr("");
    if (locked) { setErr(t("Too many attempts. Try again in {n}s.", { n: cooldown })); return; }
    if (mode === "in" && (!email.trim() || !password)) { setErr(t("Enter your email and password.")); return; }
    if (mode === "up") {
      setTried(true);
      if (Object.keys(fieldErr).length) { setErr(t("Fill in the highlighted fields.")); return; }
    }
    if (demoSignup && mode === "up") { loginDemo("signup", fullName, isBiz ? { companyName: bizName.trim() } : null, phone.trim()); return; }
    setBusy(true);
    beginAuthTransition(); // curtain covers instantly — no dead wait on the form
    const res = mode === "up"
      ? await signup(email, password, fullName, phone.trim(), refCode || undefined, isBiz ? { companyName: bizName } : null)
      : await login(email, password);
    setBusy(false);
    if (res.error) {
      endAuthTransition();  // failed — drop the curtain back to the form
      recordFailure();  // count the failed attempt toward the lockout
      setErr(res.error);
    } else {
      clearThrottle();  // success resets the counter — curtain stays up, app mounts under it
    }
    // on success App.tsx swaps to the app (consent screen first if needed)
  }

  // real Face ID / Touch ID → verify + unlock the saved account
  async function bioLogin() {
    if (scanning) return;
    setErr("");
    setScanning(true);
    // curtain only after the fingerprint/Face ID check passes, so a failure
    // stays on this screen with its message instead of flashing the splash
    let curtain = false;
    const res = await loginWithBiometric(() => { curtain = true; beginAuthTransition(); });
    setScanning(false);
    if (res.error) {
      if (curtain) endAuthTransition();
      if (res.noPasskey) {
        // stale flag: drop it and go straight to the password form for the same account
        disableBiometric();
        setUseDifferent(true); setMode("in"); setEmail(lastAccount?.email ?? "");
      }
      setErr(res.error);
    }
    // on success App.tsx swaps to the app
  }


  // On a sign-in / sign-up / Face ID check, just fade the form out. The wordmark
  // already sits at the vertical centre (matching the splash curtain exactly), so
  // no glide is needed — it stays put and the curtain hands off seamlessly.
  const authing = busy;

  const langPill = !authing && (
    <div className="loginlang" role="group" aria-label={t("Language")}>
      {(["en", "el"] as Lang[]).map((l) => (
        <button key={l} type="button" className={lang === l ? "active" : ""}
          onClick={() => {
            if (l === lang) return;
            // language switch reloads the app; keep the user on the form they were on
            try { sessionStorage.setItem("login-mode", mode); if (demoSignup) sessionStorage.setItem("demo-variant", "signup"); } catch { /* private mode */ }
            setLang(l);
          }}>{l === "en" ? "EN" : "ΕΛ"}</button>
      ))}
    </div>
  );

  if (mode === "up" && !resetMode && !showQuick) {
    return (
      <div className={"screen sx" + (authing ? " sx--out" : "")}>
        {langPill}
        <div className="sx__hero">
          <WordmarkGreek height={56} />
          <p>{t("Spotless homes, booked in a tap.")}</p>
        </div>
        <div className="sx__wrap">
          <span className="sx__buddy" aria-hidden="true"><Mascot mood="wave" size={78} shadow={false} /></span>
          <form className="sx__sheet" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !locked) submit(); }}>
            <h2>{t("Create your account")}</h2>

            <div className={"sx__seg" + (isBiz ? " biz" : "")} role="radiogroup" aria-label={t("Account type")}>
              <i className="sx__thumb" aria-hidden="true" />
              {([[false, Home, t("Personal")], [true, Briefcase, t("Business")]] as const).map(([biz, Ic, label]) => (
                <button key={label} type="button" role="radio" aria-checked={isBiz === biz} data-testid={biz ? "su-kind-biz" : "su-kind-personal"}
                  className={isBiz === biz ? "on" : ""} onClick={() => setIsBiz(biz)}>
                  <Ic size={15} strokeWidth={2.4} />{label}
                </button>
              ))}
            </div>

            <div className="sx__row">
              <Fl id="su-name" label={t("Name")} bad={bad("name")}>
                <input id="su-name" placeholder=" " autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
              </Fl>
              <Fl id="su-surname" label={t("Surname")} bad={bad("surname")}>
                <input id="su-surname" placeholder=" " autoComplete="family-name" value={surname} onChange={(e) => setSurname(e.target.value)} />
              </Fl>
            </div>

            {isBiz && (
              <Fl id="su-biz-name" label={t("Company name")} bad={bad("biz")} msg={fieldErr.biz} className="sx__reveal">
                <input id="su-biz-name" placeholder=" " autoComplete="organization" value={bizName} onChange={(e) => setBizName(e.target.value)} />
              </Fl>
            )}

            <Fl id="li-email" label={t("Email")} bad={bad("email")} msg={fieldErr.email}>
              <input id="li-email" type="email" placeholder=" " autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Fl>

            <Fl id="su-phone" label={t("Mobile number")} bad={bad("phone")} msg={fieldErr.phone}>
              <input id="su-phone" type="tel" inputMode="tel" placeholder=" " autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Fl>

            <div className="sx__row">
              <Fl id="li-pw" label={t("Password")} bad={bad("pw")} className="sx__pw">
                <input id="li-pw" type={showPw ? "text" : "password"} placeholder=" " autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Fl>
              <Fl id="su-pw2" label={t("Confirm")} bad={bad("confirm")} className="sx__pw">
                <input id="su-pw2" type={showPw ? "text" : "password"} placeholder=" " autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </Fl>
            </div>

            <div className="sx__checks">
              <span className={pwLong ? "ok" : ""}><i><Check size={10} strokeWidth={4} /></i>{t("At least 6 characters")}</span>
              <span className={pwMatch ? "ok" : ""}><i><Check size={10} strokeWidth={4} /></i>{t("Passwords match")}</span>
              <button type="button" className="sx__eye" aria-label={showPw ? t("Hide") : t("Show")} onClick={() => setShowPw((v) => !v)}>
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}{showPw ? t("Hide") : t("Show")}
              </button>
            </div>

            {refCode && (
              <div className="refapplied">
                {t("Referral applied. You and your inviter both earn a bonus once you're active.")}
              </div>
            )}
            {err && <div className="loginerr">{err}</div>}

            <button type="submit" className="btn sx__go" disabled={busy || locked}>
              {locked ? t("Locked · {n}s", { n: cooldown }) : busy ? t("Please wait…") : t("Create account")}
            </button>
            <p className="sx__alt">
              {t("Already have an account?")}{" "}
              <button type="button" disabled={busy} onClick={() => { setErr(""); setPassword(""); setConfirm(""); setMode("in"); setEmail(""); }}>{t("Log in")}</button>
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div
      className="screen login-hero"
      style={{
        position: "relative",
        display: "flex", flexDirection: "column",
        padding: "56px 26px 36px",
        // near-black + subtle indigo glow. Kept identical to the boot + launch
        // splash so the wordmark position is continuous across the handoff.
        background: "var(--splash-bg)",
      }}
    >
      <div aria-hidden="true" style={{
        position: "absolute", left: 0, right: 0, top: "42%",
        transform: "translateY(calc(-50% - 118px))",
        display: "flex", justifyContent: "center", pointerEvents: "none",
      }}>
        <Mascot mood="wave" size={96} />
      </div>
      {langPill}
      {/* wordmark pinned to the vertical centre — same spot the splash curtain
          uses, so login -> curtain has zero jump */}
      <div
        style={{
          position: "absolute", left: 0, right: 0, top: "42%",
          transform: "translateY(-50%)",
          textAlign: "center", display: "flex", justifyContent: "center",
          opacity: (mode === "up" || resetMode) && !showQuick && !authing ? 0 : 1,
          transition: "opacity .35s ease",
        }}
      >
        <WordmarkGreek height={84} />
      </div>

      <div style={{
        position: "relative", zIndex: 1, marginTop: "auto",
        opacity: authing ? 0 : 1,
        transition: "opacity .35s ease",
        pointerEvents: authing ? "none" : "auto",
      }}>
      {showQuick ? (
        /* ---- returning account: one tap to unlock ---- */
        <div style={{ margin: "auto 0", display: "flex", flexDirection: "column", alignItems: "center" }}>
          <button className={"biotap" + (scanning ? " biotap--busy" : "")} onClick={bioLogin} aria-label={bioLabel} aria-busy={scanning}>
            <BiometricIcon size={52} />
          </button>
          <div className="biotap__lbl">{scanning ? t("Checking…") : bioLabel}</div>
          {err && <div className="loginerr" role="alert" style={{ marginTop: 12, textAlign: "center" }}>{err}</div>}
          <button className="acctile__other" onClick={() => { setErr(""); setUseDifferent(true); setMode("in"); setEmail(lastAccount?.email ?? ""); }}>
            {t("Sign in with password")}
          </button>
        </div>
      ) : resetMode ? (
        /* ---- forgot password: email a reset link ---- */
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !resetSent) sendReset(); }}>
          <div className="card" style={{ marginBottom: 16 }}>
            <b style={{ fontSize: 16 }}>{t("Reset your password")}</b>
            <p className="sub" style={{ marginTop: 4 }}>{t("Enter your account email and we'll send you a reset link.")}</p>
            <div style={{ height: 8 }} />
            <label className="flabel" htmlFor="reset-email">{t("Email")}</label>
            <input id="reset-email" className="input" placeholder="you@example.com" type="email" autoComplete="email"
              value={email} onChange={(e) => setEmail(e.target.value)} />
            {err && <div className="loginerr">{err}</div>}
            {resetSent && <div className="refapplied" style={{ marginTop: 10 }}>{t("If that email has an account, a reset link is on its way. Check your inbox.")}</div>}
          </div>
          <button type="submit" className="btn" disabled={busy || resetSent}>
            {busy ? t("Sending…") : resetSent ? t("Link sent") : t("Send reset link")}
          </button>
          <button type="button" className="btn secondary" style={{ marginTop: 10 }}
            onClick={() => { setResetMode(false); setResetSent(false); setErr(""); }}>
            {t("Back to sign in")}
          </button>
        </form>
      ) : (
        /* ---- full sign-in / sign-up ---- */
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !locked) submit(); }}>
          <div className="card" style={{ marginBottom: 16 }}>
            {mode === "in" ? <>
              <label className="flabel" htmlFor="li-email">{t("Email")}</label>
              <input id="li-email" className="input" placeholder="you@example.com" type="email" autoComplete="email"
                value={email} onChange={(e) => setEmail(e.target.value)} />
              <div style={{ height: 10 }} />
              <label className="flabel" htmlFor="li-pw">{t("Password")}</label>
              <div className="pwfield">
                <input id="li-pw" className="input" type={showPw ? "text" : "password"} autoComplete="current-password"
                  value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="pwfield__eye" onClick={() => setShowPw((s) => !s)}>{showPw ? t("Hide") : t("Show")}</button>
              </div>
            </> : null}
            {err && <div className="loginerr">{err}</div>}
          </div>

          <button type="submit" className="btn" disabled={busy || locked}>
            {locked ? t("Locked · {n}s", { n: cooldown }) : busy ? t("Please wait…") : mode === "in" ? t("Sign in") : t("Create account")}
          </button>

          <button type="button" className={mode === "in" ? "btn secondary" : "linklike"} disabled={busy}
            style={mode === "in" ? { marginTop: 10 } : { marginTop: 14, display: "block", width: "100%", textAlign: "center" }}
            onClick={() => { setErr(""); setPassword(""); setConfirm(""); if (mode === "in") { setMode("up"); setEmail(""); setName(""); setSurname(""); setIsBiz(false); setBizName(""); setPhone(""); setTried(false); } else { setMode("in"); setEmail(""); } }}>
            {mode === "in" ? t("Create a new account") : t("I already have an account")}
          </button>

          {mode === "in" && (
            <button type="button" className="linklike" style={{ marginTop: 12, display: "block", width: "100%", textAlign: "center" }}
              onClick={() => { setErr(""); setResetMode(true); setResetSent(false); }}>
              {t("Forgot password?")}
            </button>
          )}
        </form>
      )}
      </div>
    </div>
  );
}
