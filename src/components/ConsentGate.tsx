import { useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { getLegalDoc } from "../data/legal";
import LegalDocModal from "./LegalDocModal";
import { t } from "../lib/i18n";

export const JOB_ALERTS_CONSENT = "I agree job alerts stay on while I work with Cinderella. They can't be turned off in the app.";

// Blocking consent screen. Lists the required documents (tap any to read), and
// requires an explicit confirmation before the user can proceed. Used at signup
// (customer docs) and when activating the cleaner side (Service Provider
// Agreement). There is no way past it except Confirm (after ticking) or Cancel.
export default function ConsentGate({
  title, intro, docIds, confirmLabel, onConfirm, onCancel, alertsTick,
}: {
  title: string;
  intro: string;
  docIds: readonly string[];
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  alertsTick?: boolean;
}) {
  const [agreed, setAgreed] = useState(false);
  const [alertsOk, setAlertsOk] = useState(!alertsTick);
  const ok = agreed && alertsOk;
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [viewDoc, setViewDoc] = useState<string | null>(null);

  return (
    <div className="modal__backdrop">
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 10 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onCancel} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <p className="sub" style={{ marginTop: 0, fontSize: 14 }}>{intro}</p>

        <div className="card" style={{ padding: 0, overflow: "hidden", marginTop: 4 }}>
          {docIds.map((id, i) => {
            const d = getLegalDoc(id);
            if (!d) return null;
            const seen = opened.has(id);
            return (
              <button key={id} className="legalrow"
                onClick={() => { setViewDoc(id); setOpened((p) => new Set(p).add(id)); }}
                style={{ borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
                <span className="legalrow__txt">
                  <b>{d.title}</b>
                  {seen && <span className="tiny muted"><Check size={13} style={{ verticalAlign: "-2px" }} /> {t("Opened")}</span>}
                </span>
                <span className="tiny muted">{t("Read")} <ChevronRight size={12} style={{ verticalAlign: "-2px" }} /></span>
              </button>
            );
          })}
        </div>

        <label className="consentrow" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{t("I confirm I have read and agree to the document(s) above.")}</span>
        </label>
        {alertsTick && (
          <label className="consentrow" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={alertsOk} onChange={(e) => setAlertsOk(e.target.checked)} />
            <span>{t(JOB_ALERTS_CONSENT)}</span>
          </label>
        )}

        <button className="btn" disabled={!ok} style={{ opacity: ok ? 1 : 0.5 }}
          onClick={onConfirm}>
          {confirmLabel}
        </button>
        <div style={{ height: 8 }} />
        <button className="btn secondary" onClick={onCancel}>{t("Cancel")}</button>

        {viewDoc && <LegalDocModal docId={viewDoc} onClose={() => setViewDoc(null)} />}
      </div>
    </div>
  );
}
