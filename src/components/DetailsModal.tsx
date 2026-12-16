import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { isBiometricAvailable, prefetchBiometricOptions, verifyBiometric } from "../lib/webauthn";
import { t } from "../lib/i18n";
import PhoneInput, { phoneError } from "./PhoneInput";
import { formatPhone, validatePhone, type CountryCode } from "../lib/phone";

type Editing = null | "phone" | "password" | "business";

export default function DetailsModal({
  email, phone, business, onClose, onSavePhone, onSaveBusiness, onChangePassword,
}: {
  email: string;
  phone: string;
  business: { companyName: string; vatNo?: string } | null;
  onClose: () => void;
  onSavePhone: (v: string) => void;
  onSaveBusiness: (b: { companyName: string; vatNo?: string } | null) => void;
  onChangePassword: (newPassword: string) => Promise<{ error?: string }>;
}) {
  const [editing, setEditing] = useState<Editing>(null);

  // phone draft — saved directly (no SMS verification)
  const [phoneDraft, setPhoneDraft] = useState(phone);
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
  const [bizName, setBizName] = useState(business?.companyName ?? "");
  const [bizVat, setBizVat] = useState(business?.vatNo ?? "");

  // password change — wired to Supabase. A logged-in session can set a new
  // password without re-entering the old one; the real password is never shown
  // (it's stored only as a one-way hash and cannot be retrieved).
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [pwOk, setPwOk] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);          // show-while-typing toggle
  const [bioGate, setBioGate] = useState(false);        // biometric prompt before the form
  const [bioScanning, setBioScanning] = useState(false);
  const [bioErr, setBioErr] = useState("");
  const [bioAvail, setBioAvail] = useState(false);
  useEffect(() => {
    isBiometricAvailable().then((ok) => { setBioAvail(ok); if (ok && email) prefetchBiometricOptions(email); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Real biometric confirmation before revealing the password-change form. If the
  // device has a platform authenticator, run the actual WebAuthn check; if it
  // fails, block. If no biometric is enrolled/available, fall through — the
  // active Supabase session already proves identity, so we don't lock the user
  // out of changing their password just because they never set up Face ID.
  async function askBiometric() {
    setBioErr("");
    if (!bioAvail) { setEditing("password"); return; }
    setBioGate(true);
    setBioScanning(true);
    try {
      const ok = (await verifyBiometric(email)).verified;
      setBioScanning(false); setBioGate(false);
      if (ok) setEditing("password");
      else setBioErr(t("Couldn't verify. Try again."));
    } catch {
      // no enrolled credential for this account (or user cancelled): allow the
      // change to proceed on the strength of the existing session.
      setBioScanning(false); setBioGate(false); setEditing("password");
    }
  }

  async function savePassword() {
    setPwErr(""); setPwOk(false);
    if (newPw.length < 6) { setPwErr(t("New password must be at least 6 characters.")); return; }
    if (newPw !== confirmPw) { setPwErr(t("New passwords don't match.")); return; }
    setPwBusy(true);
    const res = await onChangePassword(newPw);
    setPwBusy(false);
    if (res.error) { setPwErr(res.error); return; }
    setPwOk(true); setNewPw(""); setConfirmPw("");
    setTimeout(() => { setEditing(null); setPwOk(false); }, 1200);
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{t("My details")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>

        {/* EMAIL — read-only (account identity, not editable) */}
        <div className="detailrow">
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="detailrow__lbl">{t("Email")}</div>
            <div className="detailrow__val" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{email}</div>
          </div>
        </div>

        {/* PHONE — saved directly, no verification */}
        {editing === "phone" ? (
          <div className="card">
            <div className="label">{t("Phone")}</div>
            <PhoneInput value={phoneDraft} onChange={(v) => { setPhoneDraft(v); setPhoneErr(""); }}
              country={phoneCc} onCountry={(c) => { setPhoneCc(c); setPhoneErr(""); }} autoFocus bad={!!phoneErr} />
            {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn sm secondary grow" onClick={() => { setPhoneDraft(phone); setPhoneErr(""); setEditing(null); }}>{t("Cancel")}</button>
              <button className="btn sm grow" disabled={!phoneDraft || phoneDraft === phone}
                style={{ opacity: (!phoneDraft || phoneDraft === phone) ? 0.5 : 1 }}
                onClick={() => {
                  const v = validatePhone(phoneDraft, phoneCc);
                  if (!v.ok) { setPhoneErr(phoneError(phoneDraft, phoneCc)); return; }
                  onSavePhone(v.e164); setEditing(null);
                }}>{t("Save")}</button>
            </div>
          </div>
        ) : (
          <DetailRow label={t("Phone")} value={phone ? formatPhone(phone) : t("Not set")} onEdit={() => { setPhoneDraft(phone); setPhoneErr(""); setEditing("phone"); }} />
        )}

        {/* BUSINESS — books on the business commission tier */}
        {editing === "business" ? (
          <div className="card">
            <label className="label" htmlFor="dm-biz-name" style={{ display: "block" }}>{t("Company name")}</label>
            <input id="dm-biz-name" className="input" autoComplete="organization" value={bizName} onChange={(e) => setBizName(e.target.value)} autoFocus />
            <label className="label" htmlFor="dm-biz-vat" style={{ display: "block" }}>{t("VAT number (optional)")}</label>
            <input id="dm-biz-vat" className="input" value={bizVat} onChange={(e) => setBizVat(e.target.value)} />
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn sm secondary grow" onClick={() => setEditing(null)}>{t("Cancel")}</button>
              <button className="btn sm grow" disabled={!bizName.trim()} style={{ opacity: bizName.trim() ? 1 : 0.5 }}
                onClick={() => { onSaveBusiness({ companyName: bizName.trim(), vatNo: bizVat.trim() || undefined }); setEditing(null); }}>{t("Save")}</button>
            </div>
            {business && (
              <button className="btn sm secondary" style={{ marginTop: 8 }}
                onClick={() => { onSaveBusiness(null); setBizName(""); setBizVat(""); setEditing(null); }}>{t("I don't book for a business")}</button>
            )}
          </div>
        ) : (
          <DetailRow label={t("Business")}
            value={business ? business.companyName + (business.vatNo ? ` · ${business.vatNo}` : "") : t("Not set")}
            onEdit={() => { setBizName(business?.companyName ?? ""); setBizVat(business?.vatNo ?? ""); setEditing("business"); }} />
        )}

        {/* PASSWORD — change only (behind a biometric gate); the current password
            is never displayed (one-way hash). Eye toggle shows what you type. */}
        {bioGate ? (
          <div className="card" style={{ textAlign: "center" }}>
            <div className="bioscan" style={{ margin: "6px auto" }}>
              <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
                <circle cx="9" cy="10" r="1" /><circle cx="15" cy="10" r="1" /><path d="M9 14a4 4 0 0 0 6 0" />
              </svg>
            </div>
            <b style={{ fontSize: 14 }}>{bioScanning ? t("Verifying…") : t("Confirm it's you")}</b>
          </div>
        ) : editing === "password" ? (
          <div className="card">
            <div className="label">{t("New password")}</div>
            <div className="pwfield">
              <input className="input" type={showPw ? "text" : "password"} value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder={t("At least 6 characters")} autoComplete="new-password" autoFocus />
              <button type="button" className="pwfield__eye" onClick={() => setShowPw((s) => !s)}>{showPw ? t("Hide") : t("Show")}</button>
            </div>
            <div className="label">{t("Confirm new password")}</div>
            <input className="input" type={showPw ? "text" : "password"} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
            {pwErr && <div className="note amber" style={{ marginTop: 10 }}>{pwErr}</div>}
            {pwOk && <div className="refapplied" style={{ marginTop: 10 }}>{t("Password updated.")}</div>}
            <div className="row" style={{ gap: 8, marginTop: 12 }}>
              <button className="btn sm secondary grow" onClick={() => { setEditing(null); setPwErr(""); setNewPw(""); setConfirmPw(""); setShowPw(false); }}>{t("Cancel")}</button>
              <button className="btn sm grow" disabled={pwBusy} onClick={savePassword}>{pwBusy ? t("Updating…") : t("Update")}</button>
            </div>
          </div>
        ) : (
          <div>
            <div className="detailrow">
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="detailrow__lbl">{t("Password")}</div>
                <div className="detailrow__val">••••••••••</div>
              </div>
              <button className="detailrow__edit" onClick={askBiometric}>{t("Change")}</button>
            </div>
            {bioErr && <div className="note amber" style={{ marginTop: 8 }}>{bioErr}</div>}
          </div>
        )}

      </div>
    </div>
  );
}

function DetailRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="detailrow">
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="detailrow__lbl">{label}</div>
        <div className="detailrow__val" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</div>
      </div>
      <button className="detailrow__edit" onClick={onEdit}>{t("Edit")}</button>
    </div>
  );
}
