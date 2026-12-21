import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useStore } from "../context/AppStore";
import WordmarkGreek from "../components/WordmarkGreek";
import Mascot, { type MascotMood } from "../components/Mascot";
import { prefetchBiometricOptions } from "../lib/webauthn";
import { ArrowLeft, Briefcase, Check, Eye, EyeOff, Globe, Home } from "lucide-react";
import { fmtDate, lang, setLang, t, useLang, type Lang } from "../lib/i18n";
import type { GuestPick } from "../lib/guest";
import Avatar from "../components/Avatar";
import { callingCode, validatePhone, type CountryCode } from "../lib/phone";
import { CountrySheet, phoneError } from "../components/PhoneInput";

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

// Boxed field with a floating label (input must come before its label).
function Fl({ id, label, bad, msg, className = "", trail, children }: { id: string; label: string; bad?: boolean; msg?: string; className?: string; trail?: ReactNode; children: ReactNode }) {
  return (
    <div className={"sx__f" + (bad ? " bad" : "") + (className ? " " + className : "")}>
      <div className="sx__box">{children}<label htmlFor={id}>{label}</label>{trail}</div>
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

type BuddyAct = "wave" | "cheer" | "shake" | "huff";
const BUDDY_STAGES: MascotMood[] = ["glad", "idle", "bored", "grumpy", "angry"];
const BUDDY_STAGE_MS = 15000;
const BUDDY_ACT_MS: Record<BuddyAct, number> = { wave: 1800, cheer: 1000, shake: 800, huff: 700 };
const PW_FOCUS = "#li-pw, #su-pw2, .sx__peek, .sx__eye";
const between = (a: number, b: number) => a + Math.random() * (b - a);
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

// Glad on arrival with a wave now and then; left alone it cools to bored, then grumpy,
// then angry. Any typing, tap or pointer move cheers it back up. Eyes follow the caret
// and the pointer, and both hands cover the eyes while a password is typed.
function SignInBuddy({ spanRef, leaving, fixed, showPw, err, ready }: {
  spanRef: RefObject<HTMLSpanElement>; leaving: boolean; fixed: boolean; showPw: boolean; err: string; ready: boolean;
}) {
  const [stage, setStage] = useState(0);
  const [act, setAct] = useState<BuddyAct | null>(null);
  const [blip, setBlip] = useState<MascotMood | null>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [pw, setPw] = useState(false);
  const s = useRef({ idleAt: 0, next: 0, stage: 0, greeted: false, typing: false, pw: false, act: null as BuddyAct | null, actT: 0, blipT: 0 }).current;
  const still = useRef(window.matchMedia("(prefers-reduced-motion: reduce)").matches).current;

  const play = (a: BuddyAct) => {
    if (still || s.act) return;
    s.act = a; setAct(a);
    s.actT = window.setTimeout(() => { s.act = null; setAct(null); }, BUDDY_ACT_MS[a]);
  };
  const flash = (m: MascotMood, ms: number) => {
    clearTimeout(s.blipT); setBlip(m);
    s.blipT = window.setTimeout(() => setBlip(null), ms);
  };

  useEffect(() => {
    const span = spanRef.current;
    const root = span?.closest<HTMLElement>(".sx");
    if (leaving || fixed || !span || !root) return;
    const now0 = Date.now();
    s.idleAt = now0; s.next = now0 + 3000; s.greeted = false;
    const center = () => { const m = span.getBoundingClientRect(); return { x: m.left + m.width / 2, y: m.top + m.height * 0.45 }; };
    const poke = () => {
      const now = Date.now();
      s.idleAt = now;
      s.next = Math.max(s.next, now + between(5000, 8000));
      if (s.stage >= 2) play("cheer");
      if (s.stage) { s.stage = 0; setStage(0); }
    };
    const follow = (el: HTMLInputElement) => {
      const r = el.getBoundingClientRect(), c = center();
      const caret = r.left + 14 + Math.min(el.value.length * 8, r.width - 28);
      s.typing = true;
      setLook({ x: clamp1((caret - c.x) / 90), y: clamp1((r.top + r.height / 2 - c.y) / 140) });
    };
    const sync = () => {
      const a = document.activeElement;
      s.pw = !!a && root.contains(a) && a.matches(PW_FOCUS);
      setPw(s.pw);
      if (a instanceof HTMLInputElement && root.contains(a) && a.type !== "checkbox" && a.type !== "radio") follow(a);
      else if (s.typing) { s.typing = false; setLook({ x: 0, y: 0 }); }
    };
    let raf = 0;
    const onFocus = () => { poke(); setTimeout(sync, 0); };
    const onBlur = () => setTimeout(sync, 0);
    const onInput = (e: Event) => { poke(); if (e.target instanceof HTMLInputElement) follow(e.target); };
    const onPointer = (e: PointerEvent) => {
      poke();
      if (s.typing || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const c = center();
        setLook({ x: clamp1((e.clientX - c.x) / 150), y: clamp1((e.clientY - c.y) / 150) });
      });
    };
    root.addEventListener("focusin", onFocus);
    root.addEventListener("focusout", onBlur);
    root.addEventListener("input", onInput);
    root.addEventListener("keydown", poke);
    root.addEventListener("pointerdown", onPointer);
    root.addEventListener("pointermove", onPointer);
    const tick = window.setInterval(() => {
      const now = Date.now();
      const st = Math.min(BUDDY_STAGES.length - 1, Math.floor((now - s.idleAt) / BUDDY_STAGE_MS));
      if (st !== s.stage) { s.stage = st; setStage(st); if (!s.typing) setLook({ x: 0, y: 0 }); }
      if (now < s.next || s.pw) return;
      if (!s.greeted) { s.greeted = true; play("wave"); s.next = now + between(6000, 9000); }
      else if (st <= 1) {
        if (Math.random() < 0.65) play("wave"); else flash("wink", 900);
        s.next = now + (st ? between(9000, 13000) : between(6000, 9000));
      } else if (st === 2) {
        if (!s.typing) setLook({ x: Math.random() < 0.5 ? -1 : 1, y: -0.2 });
        s.next = now + between(3500, 5500);
      } else if (st === 3) {
        if (!s.typing) setLook({ x: 0, y: 0.3 });
        s.next = now + between(5000, 7000);
      } else {
        play("huff");
        s.next = now + between(3500, 5000);
      }
    }, 500);
    return () => {
      root.removeEventListener("focusin", onFocus);
      root.removeEventListener("focusout", onBlur);
      root.removeEventListener("input", onInput);
      root.removeEventListener("keydown", poke);
      root.removeEventListener("pointerdown", onPointer);
      root.removeEventListener("pointermove", onPointer);
      clearInterval(tick); cancelAnimationFrame(raf);
    };
  }, [leaving, fixed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { clearTimeout(s.actT); clearTimeout(s.blipT); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (err && !leaving) { play("shake"); flash("worried", 1600); } }, [err]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) play("cheer"); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const mood: MascotMood = leaving ? "happy" : fixed ? "worried" : blip ?? (pw ? (showPw ? "peek" : "cover") : BUDDY_STAGES[stage]);
  const handsOff = leaving || mood === "cover" || mood === "peek";
  return (
    <>
      <span ref={spanRef} aria-hidden="true" onPointerDown={() => play("cheer")}
        className={"sx__buddy" + (leaving ? " sx__buddy--hop" : act ? " sx__buddy--" + act : "")}>
        <Mascot mood={mood} size={BUDDY_SIZE} shadow={false} look={leaving || fixed ? undefined : look} />
      </span>
      <span aria-hidden="true" className={"sx__grip" + (act === "wave" ? " sx__grip--wave" : "") + (handsOff ? " sx__grip--off" : "")}>
        <svg viewBox="0 0 120 120">
          <defs>
            <radialGradient id="sx-hand" cx=".4" cy=".35" r=".8">
              <stop offset="0" stopColor="#ffcf5a" /><stop offset=".7" stopColor="#ffc94d" /><stop offset="1" stopColor="#f4b93c" />
            </radialGradient>
          </defs>
          <g className="sx__grip-l"><g transform="translate(27.5 88.5)"><GripHand /></g></g>
          <g transform="translate(92.5 88.5) scale(-1 1)"><GripHand /></g>
          <g className="sx__mitt"><g transform="translate(16 72) rotate(-10) scale(1.15)"><MittHand /></g></g>
        </svg>
      </span>
    </>
  );
}

const BUDDY_SIZE = 156;
const HAND = { fill: "url(#sx-hand)", stroke: "#c98d17", strokeWidth: 1.05, strokeLinejoin: "round" } as const;
const HAND_EDGE = { stroke: "#c98d17", fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

// fingertips curled over the sheet edge
function GripHand() {
  const tips = "C8 4.2 5.8 5.4 4 4.4 C3 5.8 1 6 0 4.8 C-1 6 -3 5.8 -4 4.4 C-5.8 5.4 -8 4.2 -8 1.6";
  return (
    <>
      <path d={"M-8 1.6 C-8.4 -3.6 -4.6 -6.6 0 -6.6 C4.6 -6.6 8.4 -3.6 8 1.6 " + tips + " Z"} {...HAND} />
      <path d={"M8 1.6 " + tips} {...HAND_EDGE} strokeWidth={1.6} />
    </>
  );
}

function MittHand() {
  return (
    <>
      <path d="M-1 7.6 C-5.4 7.6 -7.6 4.2 -7.4 0 C-7.2 -4.6 -4.2 -7.4 -.4 -7.2 C1.4 -7.1 2.7 -6.2 3.3 -4.6 C3.5 -8.4 8.6 -9.8 9.5 -6.2 C10.1 -3.8 8.7 -1.6 6.6 -.6 C7.4 1.8 6.8 5.4 4.2 6.9 C2.8 7.6 1 7.7 -1 7.6 Z" {...HAND} />
      <path d="M-6.9 3.8 C-5.8 6.6 -3.6 7.6 -1 7.6 C1 7.7 2.8 7.6 4.2 6.9" {...HAND_EDGE} strokeWidth={1.75} />
    </>
  );
}

type LoginProps = { demoSignup?: boolean; initialMode?: "in" | "up"; onBack?: () => void; pick?: GuestPick | null };
export default function Login({ demoSignup = false, initialMode, onBack, pick = null }: LoginProps = {}) {
  const { loginDemo, login, signup, resetPassword, biometricEnabled, biometricEmail, loginWithBiometric, disableBiometric, lastAccount, beginAuthTransition, endAuthTransition, continueAsGuest, cleaners } = useStore();
  useLang();
  const [mode, setMode] = useState<"in" | "up">(() => initialMode ?? (demoSignup || captureReferral() ? "up" : "in"));
  const [name, setName] = useState("");
  const [surname, setSurname] = useState("");
  const [isBiz, setIsBiz] = useState(demoSignup);
  const [bizName, setBizName] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState<CountryCode>("CY");
  const [ccOpen, setCcOpen] = useState(false);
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
  const [leaving, setLeaving] = useState(false);
  const buddyRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(continueAsGuest, 1800);
    return () => clearTimeout(id);
  }, [leaving]); // eslint-disable-line react-hooks/exhaustive-deps

  function enterAsGuest() {
    if (leaving) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { continueAsGuest(); return; }
    const el = buddyRef.current;
    if (el) {
      const b = el.getBoundingClientRect();
      const phone = document.querySelector(".phone")?.getBoundingClientRect();
      const box = phone ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      el.style.setProperty("--hop-x", `${box.left + box.width / 2 - (b.left + b.width / 2)}px`);
      el.style.setProperty("--hop-y", `${box.top + box.height / 2 - (b.top + b.height / 2)}px`);
    }
    setLeaving(true);
  }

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
    const pe = phoneError(phone, country);
    if (pe) fieldErr.phone = pe;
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
    const pv = validatePhone(phone, country);
    const e164 = pv.ok ? pv.e164 : phone.trim();
    if (demoSignup && mode === "up") { loginDemo("signup", fullName, isBiz ? { companyName: bizName.trim() } : null, e164); return; }
    setBusy(true);
    beginAuthTransition(); // curtain covers instantly — no dead wait on the form
    const res = mode === "up"
      ? await signup(email, password, fullName, e164, refCode || undefined, isBiz ? { companyName: bizName } : null)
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

  const bioLabel = detectPlatform() === "android" ? t("Log in with fingerprint") : t("Log in with Face ID");
  const view: "quick" | "reset" | "up" | "in" = showQuick ? "quick" : resetMode ? "reset" : mode === "up" ? "up" : "in";
  const firstName = (lastAccount?.name || "").trim().split(/\s+/)[0];
  const ready = view === "in" ? /^\S+@\S+\.\S+$/.test(email.trim()) && password.length >= 6 : view === "up" && !Object.keys(fieldErr).length;

  const toSignUp = () => { setErr(""); setPassword(""); setConfirm(""); setEmail(""); setName(""); setSurname(""); setIsBiz(false); setBizName(""); setPhone(""); setCountry("CY"); setTried(false); setMode("up"); };
  const toSignIn = () => { setErr(""); setPassword(""); setConfirm(""); setEmail(""); setMode("in"); };

  const langSwitch = (
    <div className={"sx__lang" + (lang === "el" ? " el" : "")} role="radiogroup" aria-label={t("Language")}>
      <Globe size={14} strokeWidth={2.4} aria-hidden="true" />
      <span className="sx__lang-track">
        <i aria-hidden="true" />
        {(["en", "el"] as Lang[]).map((l) => (
          <button key={l} type="button" role="radio" aria-checked={lang === l} data-testid={`lang-${l}`}
            className={lang === l ? "on" : ""} onClick={() => setLang(l)}>{l === "en" ? "English" : "Ελληνικά"}</button>
        ))}
      </span>
    </div>
  );

  const pwEye = (
    <button type="button" className="sx__peek" aria-label={showPw ? t("Hide") : t("Show")} onClick={() => setShowPw((v) => !v)}>
      {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  );

  const picked = pick ? cleaners.find((c) => c.id === pick.cleanerId) : undefined;
  const pickCard = pick && picked ? (
    <div className="sx__pick">
      <Avatar photoUrl={picked.photoUrl} name={picked.name} className="avatar sm" />
      <div className="sx__pick-main">
        <div className="sx__pick-name">{picked.name}</div>
        <div className="sx__pick-sub">{[pick.date && fmtDate(pick.date, false), pick.time].filter(Boolean).join(" · ")}</div>
      </div>
      <span className="sx__pick-tag">{t("Saved")}</span>
    </div>
  ) : null;

  let sheet: ReactNode;
  if (view === "quick") {
    sheet = (
      <div className="sx__sheet sx__quick">
        <h2>{firstName ? t("Welcome back, {name}", { name: firstName }) : t("Welcome back")}</h2>
        <p className="sx__sub">{lastAccount?.email}</p>
        <button type="button" className={"biotap" + (scanning ? " biotap--busy" : "")} onClick={bioLogin} aria-label={bioLabel} aria-busy={scanning}>
          <BiometricIcon size={52} />
        </button>
        <div className="biotap__lbl">{scanning ? t("Checking…") : bioLabel}</div>
        {err && <div className="loginerr" role="alert">{err}</div>}
        <p className="sx__alt">
          <button type="button" onClick={() => { setErr(""); setUseDifferent(true); setMode("in"); setEmail(lastAccount?.email ?? ""); }}>{t("Sign in with password")}</button>
        </p>
      </div>
    );
  } else if (view === "reset") {
    sheet = (
      <form className="sx__sheet" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !resetSent && !leaving) sendReset(); }}>
        <button type="button" className="sx__back" onClick={() => { setResetMode(false); setResetSent(false); setErr(""); }}>
          <ArrowLeft size={16} strokeWidth={2.4} />{t("Back to sign in")}
        </button>
        <h2>{t("Reset your password")}</h2>
        <p className="sx__sub">{t("Enter your account email and we'll send you a reset link.")}</p>
        <Fl id="reset-email" label={t("Email")}>
          <input id="reset-email" type="email" placeholder=" " autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Fl>
        {err && <div className="loginerr">{err}</div>}
        {resetSent && <div className="refapplied">{t("If that email has an account, a reset link is on its way. Check your inbox.")}</div>}
        <button type="submit" className="btn sx__go" disabled={busy || resetSent}>
          {busy ? t("Sending…") : resetSent ? t("Link sent") : t("Send reset link")}
        </button>
      </form>
    );
  } else if (view === "in") {
    sheet = (
      <form className="sx__sheet" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !locked && !leaving) submit(); }}>
        {pickCard}
        <h2>{t("Welcome back")}</h2>
        <p className="sx__sub">{t("Sign in to book and manage your cleans.")}</p>
        <Fl id="li-email" label={t("Email")}>
          <input id="li-email" type="email" placeholder=" " autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Fl>
        <Fl id="li-pw" label={t("Password")} className="sx__pw" trail={pwEye}>
          <input id="li-pw" type={showPw ? "text" : "password"} placeholder=" " autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Fl>
        <button type="button" className="sx__forgot" onClick={() => { setErr(""); setResetMode(true); setResetSent(false); }}>{t("Forgot password?")}</button>
        {err && <div className="loginerr">{err}</div>}
        <button type="submit" className="btn sx__go" disabled={busy || locked}>
          {locked ? t("Locked · {n}s", { n: cooldown }) : busy ? t("Please wait…") : t("Sign in")}
        </button>
        {!onBack && (
          <button type="button" className="btn secondary sx__guest" disabled={leaving} onClick={enterAsGuest}>{t("Continue as guest")}</button>
        )}
        <p className="sx__alt">
          {t("New to Cinderella?")}{" "}
          <button type="button" disabled={busy} onClick={toSignUp}>{t("Create account")}</button>
        </p>
      </form>
    );
  } else {
    sheet = (
      <form className="sx__sheet" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !locked && !leaving) submit(); }}>
        {pickCard}
        <h2>{t("Create your account")}</h2>

        <div className={"sx__seg" + (isBiz ? " biz" : "")} role="radiogroup" aria-label={t("Account type")}>
          <i className="sx__thumb" aria-hidden="true" />
          {([[false, Home, t("Personal")], [true, Briefcase, t("Business")]] as const).map(([biz, Ic, label]) => (
            <button key={String(biz)} type="button" role="radio" aria-checked={isBiz === biz} data-testid={biz ? "su-kind-biz" : "su-kind-personal"}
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

        <div className="sx__phone">
          <button type="button" className={"sx__cc" + (bad("phone") ? " bad" : "")} onClick={() => setCcOpen(true)} title={t("Country code")}>
            {country} +{callingCode(country)}
          </button>
          <Fl id="su-phone" label={t("Mobile number")} bad={bad("phone")} msg={fieldErr.phone}>
            <input id="su-phone" type="tel" inputMode="tel" placeholder=" " autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Fl>
        </div>
        {ccOpen && <CountrySheet value={country} onPick={setCountry} onClose={() => setCcOpen(false)} />}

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
          <button type="button" disabled={busy} onClick={toSignIn}>{t("Log in")}</button>
        </p>
      </form>
    );
  }

  return (
    <div className={"screen sx sx--" + view + (authing ? " sx--out" : "") + (leaving ? " sx--leaving" : "")}>
      {onBack && (
        <button type="button" className="sx__back sx__back--overlay" onClick={onBack}>
          <ArrowLeft size={16} strokeWidth={2.4} />{t("Back")}
        </button>
      )}
      <div className="sx__hero">
        <WordmarkGreek height={view === "up" ? 56 : 64} />
        <p>{t("Spotless homes, booked in a tap.")}</p>
        {langSwitch}
      </div>
      <div className="sx__wrap">
        <SignInBuddy spanRef={buddyRef} leaving={leaving} fixed={view === "reset"} showPw={showPw} err={err} ready={ready} />
        <div className="sx__swap" key={view}>{sheet}</div>
      </div>
    </div>
  );
}
