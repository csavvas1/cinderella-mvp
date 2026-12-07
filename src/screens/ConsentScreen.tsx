import { useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useStore } from "../context/AppStore";
import { CUSTOMER_DOC_IDS, getLegalDoc } from "../data/legal";
import LegalDocModal from "../components/LegalDocModal";
import { t } from "../lib/i18n";

// Full-screen MANDATORY consent shown to a new account at first entry, BEFORE
// the app is usable. The user must open/read each document and tick Agree; only
// then is consent recorded and the app unlocked. There is no skip.
export default function ConsentScreen() {
  const { recordConsent, userName } = useStore();
  const [agreed, setAgreed] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [viewDoc, setViewDoc] = useState<string | null>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const docs = CUSTOMER_DOC_IDS.map(getLegalDoc).filter(Boolean) as NonNullable<ReturnType<typeof getLegalDoc>>[];
  const allOpened = docs.every((d) => opened.has(d.id));
  const canConfirm = agreed && allOpened;

  return (
    <div className="screen consentscreen">
      <div className="consentscreen__head">
        <h1 className="h1" style={{ marginBottom: 4 }}>{(() => {
          const first = (userName || "").split(" ")[0];
          const real = first && first.toLowerCase() !== "new";
          return real ? t("Welcome, {name}", { name: first }) : t("Welcome");
        })()}</h1>
        <p className="sub" style={{ marginTop: 0 }}>
          {t("Before you start, please read and agree to our policies.")}
        </p>
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        {docs.map((d, i) => {
          const seen = opened.has(d.id);
          return (
            <button key={d.id} className="legalrow"
              onClick={() => { setViewDoc(d.id); setOpened((p) => new Set(p).add(d.id)); }}
              style={{ borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
              <span className="legalrow__txt">
                <b>{d.title}</b>
                {seen && <span className="tiny muted"><Check size={13} style={{ verticalAlign: "-2px" }} /> {t("Opened")}</span>}
              </span>
              <span className="dayrow__chev"><ChevronRight size={18} /></span>
            </button>
          );
        })}
      </div>

      <label className="consentrow" style={{ marginTop: 18 }}>
        <input type="checkbox" checked={agreed} disabled={!allOpened} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{t("I confirm I have read and agree to all of the documents above.")}</span>
      </label>

      {!allOpened && <div className="tiny muted" style={{ margin: "-4px 0 10px" }}>{t("Open each document above to continue.")}</div>}
      <button className="btn" disabled={!canConfirm} style={{ opacity: canConfirm ? 1 : 0.5 }}
        onClick={() => setPrefsOpen(true)}>
        {t("Agree & Confirm")}
      </button>

      {viewDoc && <LegalDocModal docId={viewDoc} onClose={() => setViewDoc(null)} />}

      {prefsOpen && <PrefsModal onDone={() => recordConsent(CUSTOMER_DOC_IDS)} />}
    </div>
  );
}

function onActKey(e: React.KeyboardEvent, act: () => void) {
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault(); act();
}

// Notification + device permission choices. Shown after first consent, and once
// to existing accounts that never saw it. Offers default on (soft opt-in) with
// the chance to switch off here, in Account, or via the email unsubscribe link.
export function PrefsModal({ onDone }: { onDone?: () => void }) {
  const { confirmPrefs, pushEnabled, requestPushPermission } = useStore();
  const [promos, setPromos] = useState(true);
  const [location, setLocation] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [permErr, setPermErr] = useState("");

  function askLocation() {
    if (location || locBusy) return;
    if (!navigator.geolocation) { setPermErr(t("Location isn't available on this device.")); return; }
    setLocBusy(true); setPermErr("");
    navigator.geolocation.getCurrentPosition(
      () => { setLocBusy(false); setLocation(true); },
      () => { setLocBusy(false); setPermErr(t("Location access was not allowed.")); },
      { timeout: 10000 },
    );
  }

  async function askPush() {
    if (pushEnabled || pushBusy) return;
    setPushBusy(true); setPermErr("");
    const res = await requestPushPermission();
    setPushBusy(false);
    if (!res.granted) setPermErr(res.error || t("Notifications were not allowed."));
  }

  function finish() {
    confirmPrefs(promos);
    onDone?.();
  }

  return (
    <div className="modal__backdrop">
      <div className="modal">
        <b style={{ fontSize: 16, color: "var(--text)" }}>{t("Your preferences")}</b>
        <div className="card row between" style={{ marginTop: 12, cursor: "pointer", opacity: pushBusy ? 0.6 : 1 }} onClick={askPush}
          role="switch" aria-checked={pushEnabled} tabIndex={0} onKeyDown={(e) => onActKey(e, askPush)}>
          <b style={{ fontSize: 14 }}>{t("Push notifications")}</b>
          <div className={"switch" + (pushEnabled ? " on" : "")}><div className="switch__dot" /></div>
        </div>
        <div className="card row between" style={{ marginTop: 10, cursor: "pointer", opacity: locBusy ? 0.6 : 1 }} onClick={askLocation}
          role="switch" aria-checked={location} tabIndex={0} onKeyDown={(e) => onActKey(e, askLocation)}>
          <b style={{ fontSize: 14 }}>{t("Location")}</b>
          <div className={"switch" + (location ? " on" : "")}><div className="switch__dot" /></div>
        </div>
        <div className="card row between" style={{ marginTop: 10, cursor: "pointer" }} onClick={() => setPromos(!promos)}
          role="switch" aria-checked={promos} tabIndex={0} onKeyDown={(e) => onActKey(e, () => setPromos(!promos))}>
          <b style={{ fontSize: 14 }}>{t("Offers and promotions")}</b>
          <div className={"switch" + (promos ? " on" : "")}><div className="switch__dot" /></div>
        </div>
        {permErr && <div className="loginerr" style={{ marginTop: 8 }}>{permErr}</div>}
        <button className="btn" style={{ marginTop: 14 }} onClick={finish}>{t("Continue")}</button>
      </div>
    </div>
  );
}
