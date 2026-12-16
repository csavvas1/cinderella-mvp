import { useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { Camera, Image as ImageIcon, X } from "lucide-react";
import { useStore, type AgentProfile } from "../context/AppStore";
import { uploadUserFile } from "../lib/supabase";
import { LANGUAGES } from "../data/cleaners";
import { useMyCompany } from "../screens/business/shared";
import { t } from "../lib/i18n";
import { CLEANER_DOC_IDS } from "../data/legal";
import LegalDocModal from "./LegalDocModal";
import { JOB_ALERTS_CONSENT } from "./ConsentGate";
import PhoneInput, { phoneError } from "./PhoneInput";
import { validatePhone, type CountryCode } from "../lib/phone";

const BIO_MIN = 20;

// Demo accounts have no storage session: keep the photo local, shrunk so it
// fits in the persisted demo state.
function localThumb(f: File): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image();
    const src = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 256 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(src);
      res(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(src); rej(new Error(t("Upload failed."))); };
    img.src = src;
  });
}
const phoneOk = (p: string, cc: CountryCode = "CY") => validatePhone(p, cc).ok;

// Staff can't work until customers can see who is coming: a face, a phone the
// company and customer can reach, languages and a short intro.
export function staffProfileComplete(p: AgentProfile, phone: string) {
  return !!p.photoUrl && phoneOk(phone) && (p.languages?.length ?? 0) > 0 && p.bio.trim().length >= BIO_MIN;
}

export default function StaffOnboarding({ onSupport }: { onSupport: () => void }) {
  const { userName, userPhone, setUserPhone, agentProfile, setAgentProfile, isDemo, needsCleanerConsent, recordConsent } = useStore();
  const { data } = useMyCompany();
  const company = data?.company;
  const [photo, setPhoto] = useState(agentProfile.photoUrl || "");
  const [phone, setPhone] = useState(userPhone);
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [langs, setLangs] = useState<string[]>(agentProfile.languages ?? []);
  const [bio, setBio] = useState(agentProfile.bio || "");
  const [picker, setPicker] = useState(false);
  const [askConsent] = useState(needsCleanerConsent);
  const [agreed, setAgreed] = useState(false);
  const [viewDoc, setViewDoc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const cameraInput = useRef<HTMLInputElement>(null);
  const libInput = useRef<HTMLInputElement>(null);

  async function onPicked(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErr(""); setBusy(true);
    try {
      setPhoto(isDemo ? await localThumb(f) : (await uploadUserFile("profile", f, f.name)).url);
      setPicker(false);
    } catch (ex) { setErr((ex as Error).message || t("Upload failed.")); }
    finally { setBusy(false); }
  }

  const toggleLang = (l: string) => setLangs((xs) => xs.includes(l) ? xs.filter((x) => x !== l) : [...xs, l]);
  const bioLeft = Math.max(0, BIO_MIN - bio.trim().length);
  const missing = [
    !photo && t("a profile photo"),
    !phoneOk(phone, phoneCc) && t("your phone number"),
    !langs.length && t("a language"),
    bioLeft > 0 && t("a short intro"),
    askConsent && !agreed && t("your agreement to job alerts"),
  ].filter(Boolean) as string[];

  function finish() {
    if (missing.length) return;
    const v = validatePhone(phone, phoneCc);
    if (!v.ok) return;
    if (askConsent) recordConsent(CLEANER_DOC_IDS);
    setUserPhone(v.e164);
    setAgentProfile({ ...agentProfile, photoUrl: photo, languages: langs, bio: bio.trim() });
  }

  const initials = (userName || "?").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const ui = (
    <>
      <div className="setupscreen staffob" role="dialog" aria-modal="true" aria-label={t("Finish your profile")}>
        <div className="staffob__head">
          {company && (
            <span className="staffob__co">
              {company.logoUrl ? <img src={company.logoUrl} alt="" /> : company.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="setuphead__eyebrow">{company ? t("Welcome to {company}", { company: company.name }) : t("Welcome")}</div>
          <div className="setuphead__title">{t("Finish your profile")}</div>
          <p className="sub" style={{ marginTop: 6 }}>{t("Customers see this before you arrive, so they know who is coming.")}</p>
        </div>

        <button type="button" className={"staffob__photo" + (photo ? " has" : "")} onClick={() => setPicker(true)} aria-label={photo ? t("Change photo") : t("Add a photo")}>
          {photo ? <img src={photo} alt="" /> : <span>{initials}</span>}
          <span className="staffob__cam"><Camera size={15} /></span>
        </button>
        <div className="staffob__photolbl">{busy ? t("Uploading…") : photo ? t("Looking good") : t("Add a clear photo of your face")}</div>

        <div className="card" style={{ marginTop: 14 }}>
          <label className="flabel" htmlFor="sob-phone">{t("Phone number")}</label>
          <PhoneInput id="sob-phone" value={phone} onChange={setPhone} country={phoneCc} onCountry={setPhoneCc}
            bad={phone.replace(/\D/g, "").length >= 8 && !phoneOk(phone, phoneCc)} />
          {phone.replace(/\D/g, "").length >= 8 && !phoneOk(phone, phoneCc) && (
            <div className="loginerr" style={{ marginTop: 8 }}>{phoneError(phone, phoneCc)}</div>
          )}
          <div className="label" style={{ marginTop: 14 }}>{t("Languages you speak")}</div>
          <div className="citychips">
            {LANGUAGES.map((l) => (
              <button key={l} type="button" className={"citychip" + (langs.includes(l) ? " active" : "")} onClick={() => toggleLang(l)}>{t(l)}</button>
            ))}
          </div>
          <label className="flabel" htmlFor="sob-bio" style={{ marginTop: 14, display: "block" }}>{t("About you")}</label>
          <textarea id="sob-bio" className="input" rows={3} maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)}
            placeholder={t("e.g. 5 years cleaning homes and holiday rentals. Careful with details and always on time.")} />
          <div className="tiny muted" style={{ marginTop: 4, textAlign: "right" }}>
            {bioLeft > 0 ? t("{n} more characters", { n: bioLeft }) : `${bio.trim().length}/300`}
          </div>
        </div>

        {askConsent && (
          <div className="card" style={{ marginTop: 14 }}>
            <label className="consentrow" style={{ margin: 0 }}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>{t(JOB_ALERTS_CONSENT)}</span>
            </label>
            <p className="tiny muted" style={{ margin: "8px 0 0 26px" }}>
              <button type="button" className="linkbtn" style={{ fontSize: "inherit" }} onClick={() => setViewDoc(true)}>{t("Read the Service Provider Agreement")}</button>
            </p>
          </div>
        )}

        <div className="setupfoot">
          {err && <div className="loginerr" style={{ marginBottom: 10 }}>{err}</div>}
          {missing.length > 0 && <p className="tiny muted" style={{ textAlign: "center", marginBottom: 8 }}>{t("Still needed: {list}", { list: missing.join(", ") })}</p>}
          <button className="btn agent" disabled={missing.length > 0 || busy} onClick={finish}>{t("Start working")}</button>
          <div style={{ height: 8 }} />
          <button className="btn secondary" onClick={onSupport}>{t("Need help? Contact support")}</button>
        </div>
      </div>

      {viewDoc && <LegalDocModal docId="cleaner_agreement" onClose={() => setViewDoc(false)} />}
      {picker && (
        <div className="modal__backdrop" onClick={() => setPicker(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Profile photo")}</b>
              <button className="iconbtn" onClick={() => setPicker(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <input ref={cameraInput} type="file" accept="image/*" capture="user" hidden onChange={onPicked} />
            <input ref={libInput} type="file" accept="image/*" hidden onChange={onPicked} />
            {busy ? (
              <div className="muted" style={{ textAlign: "center", padding: "14px 0" }}>{t("Uploading…")}</div>
            ) : (
              <div className="photochoice">
                <button type="button" onClick={() => cameraInput.current?.click()}>
                  <span className="photochoice__ic"><Camera size={17} /></span>{t("Take photo")}
                </button>
                <button type="button" onClick={() => libInput.current?.click()}>
                  <span className="photochoice__ic"><ImageIcon size={17} /></span>{t("Choose from library")}
                </button>
              </div>
            )}
            <p className="tiny muted" style={{ marginTop: 12, textAlign: "center" }}>{t("Use a clear, friendly photo of your face.")}</p>
          </div>
        </div>
      )}
    </>
  );
  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
