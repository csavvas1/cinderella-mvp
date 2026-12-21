import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useStore } from "../context/AppStore";
import { CUSTOMER_DOC_IDS, getLegalDoc } from "../data/legal";
import LegalDocModal from "../components/LegalDocModal";
import { t } from "../lib/i18n";

// Full-screen MANDATORY consent shown to a new account at first entry, BEFORE
// the app is usable. One tick agrees to all documents (each can be opened to read).
export default function ConsentScreen() {
  const { recordConsent, confirmPrefs, requestPushPermission, userName } = useStore();
  const [agreed, setAgreed] = useState(false);
  const [viewDoc, setViewDoc] = useState<string | null>(null);

  const docs = CUSTOMER_DOC_IDS.map(getLegalDoc).filter(Boolean) as NonNullable<ReturnType<typeof getLegalDoc>>[];

  function confirm() {
    // Push must be asked inside the tap (iOS needs the user gesture); location after it, via the OS prompt.
    void requestPushPermission().finally(() => {
      navigator.geolocation?.getCurrentPosition(() => {}, () => {}, { timeout: 10000 });
    });
    confirmPrefs(true);
    recordConsent(CUSTOMER_DOC_IDS);
  }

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
        {docs.map((d, i) => (
          <button key={d.id} className="legalrow" onClick={() => setViewDoc(d.id)}
            style={{ borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
            <span className="legalrow__txt"><b>{d.title}</b></span>
            <span className="dayrow__chev"><ChevronRight size={18} /></span>
          </button>
        ))}
      </div>

      <label className="consentrow" style={{ marginTop: 18 }}>
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{t("I confirm I have read and agree to all of the documents above.")}</span>
      </label>

      <button className="btn" disabled={!agreed} style={{ opacity: agreed ? 1 : 0.5 }} onClick={confirm}>
        {t("Agree & Confirm")}
      </button>

      {viewDoc && <LegalDocModal docId={viewDoc} onClose={() => setViewDoc(null)} />}
    </div>
  );
}
