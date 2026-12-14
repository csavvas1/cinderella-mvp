import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Building2, Camera, ChevronRight, Euro, EyeOff, FileText, Image as ImageIcon, MapPin, ShieldCheck, Wallet, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { uploadUserFile } from "../../lib/supabase";
import { CY_CITIES } from "../../data/addressPresets";
import { ibanValid, companyChecklist, companyReady, type CompanyPatch } from "../../lib/company";
import { t } from "../../lib/i18n";

type Editor = null | "details" | "logo" | "cities" | "rates" | "payout" | "insurance";

function DoneTick() {
  return (
    <span className="donetick" aria-label={t("Done")}>
      <svg viewBox="0 0 24 24" width="24" height="24" role="img">
        <path d="M12 1.5 15 4l3.7-.3 1.2 3.5L23 9.4l-1.5 3.4L23 16.2l-3.1 2.2-1.2 3.5L15 21.6 12 24l-3-2.4-3.7.3-1.2-3.5L1 16.2l1.5-3.4L1 9.4l3.1-2.2L5.3 3.7 9 4Z" fill="currentColor" />
        <path d="M8.6 12.4 11 14.8l4.6-5.2" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function Sheet({ title, onClose, children, compact }: { title: string; onClose: () => void; children: ReactNode; compact?: boolean }) {
  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className={compact ? "modal" : "modal tall"} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const RING = 2 * Math.PI * 30;

export default function CompanySetup({ onClose }: { onClose: () => void }) {
  const { company, saveCompany, submitCompany, setRole } = useStore();
  const [editor, setEditor] = useState<Editor>(null);
  const [busy, setBusy] = useState(false);
  const [cityBusy, setCityBusy] = useState(false);
  const [err, setErr] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState("");
  const logoInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);

  // drafts, re-seeded each time a sheet opens
  const [legal, setLegal] = useState("");
  const [display, setDisplay] = useState("");
  const [regNo, setRegNo] = useState("");
  const [vatNo, setVatNo] = useState("");
  const [wkday, setWkday] = useState("");
  const [wkend, setWkend] = useState("");
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");

  // close + jump into Business mode the moment the admin approves (review -> approved),
  // but stay open when an already-approved owner opens this screen to edit details
  const prevStatus = useRef(company?.status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = company?.status;
    if (was === "review" && company?.status === "approved") { onClose(); setRole("business"); }
  }, [company?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!company) return null;
  const c = company;
  const k = companyChecklist(c);
  const ready = companyReady(c);
  const st = c.status;
  const inReview = st === "review";
  const approved = st === "approved";
  const suspended = st === "suspended";

  function open(e: Exclude<Editor, null>) {
    setErr("");
    if (e === "details") { setLegal(c.legalName); setDisplay(c.displayName); setRegNo(c.regNo ?? ""); setVatNo(c.vatNo ?? ""); }
    if (e === "rates") { setWkday(c.rateCard.weekday ? String(c.rateCard.weekday) : ""); setWkend(c.rateCard.weekend ? String(c.rateCard.weekend) : ""); }
    if (e === "payout") { setHolder(c.payout?.holder ?? ""); setIban(c.payout?.iban ?? ""); }
    setEditor(e);
  }

  async function save(patch: CompanyPatch) {
    setErr(""); setBusy(true);
    const res = await saveCompany(patch);
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    setEditor(null);
  }

  async function onFilePicked(e: ChangeEvent<HTMLInputElement>, folder: "company-logo" | "company-docs") {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErr(""); setBusy(true);
    try {
      const { url } = await uploadUserFile(folder, f, f.name);
      const res = await saveCompany(folder === "company-logo" ? { logoUrl: url } : { insuranceUrl: url });
      if (res.error) setErr(res.error);
      else setEditor(null);
    } catch (er) {
      setErr((er as Error).message || t("Upload failed."));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCity(city: string) {
    if (cityBusy) return;
    const cities = c.cities.includes(city) ? c.cities.filter((x) => x !== city) : [...c.cities, city];
    setErr(""); setCityBusy(true);
    const res = await saveCompany({ cities });
    setCityBusy(false);
    if (res.error) setErr(res.error);
  }

  const ibanClean = iban.replace(/\s+/g, "").toUpperCase();
  const ibanOk = ibanValid(ibanClean);
  const wkdayN = Number(wkday.replace(",", "."));
  const wkendN = Number(wkend.replace(",", "."));
  const ratesOk = Number.isFinite(wkdayN) && wkdayN > 0 && Number.isFinite(wkendN) && wkendN > 0;

  const steps: { key: string; label: string; sub: string; icon: ReactNode; done: boolean; open: () => void }[] = [
    { key: "details", label: t("Company details"), icon: <Building2 size={18} />, done: k.details,
      sub: k.details ? c.legalName : t("Legal name, display name, registration"), open: () => open("details") },
    { key: "logo", label: t("Logo"), icon: <Camera size={18} />, done: k.logo,
      sub: k.logo ? t("Added") : t("Shown to customers next to your cleaners"), open: () => open("logo") },
    { key: "cities", label: t("Cities served"), icon: <MapPin size={18} />, done: k.cities,
      sub: k.cities ? c.cities.join(", ") : t("Where your team works"), open: () => open("cities") },
    { key: "rates", label: t("Team rate card"), icon: <Euro size={18} />, done: k.rates,
      sub: k.rates ? t("€{a}/h weekday · €{b}/h weekend", { a: String(c.rateCard.weekday), b: String(c.rateCard.weekend) }) : t("Default hourly price for your staff"), open: () => open("rates") },
    { key: "payout", label: t("Payout bank details"), icon: <Wallet size={18} />, done: k.payout,
      sub: k.payout && c.payout ? `${c.payout.holder} · ••••${c.payout.iban.slice(-4)}` : t("Where we send your company's earnings"), open: () => open("payout") },
    { key: "insurance", label: t("Insurance (optional)"), icon: <FileText size={18} />, done: k.insurance,
      sub: k.insurance ? t("Uploaded") : t("Public liability certificate"), open: () => open("insurance") },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const nextKey = steps.find((s) => !s.done)?.key;

  async function submit() {
    setSubmitErr(""); setSubmitBusy(true);
    const res = await submitCompany();
    setSubmitBusy(false);
    if (res.error) setSubmitErr(res.error);
  }

  const title = approved ? t("Your company")
    : suspended ? t("Company suspended")
    : inReview ? t("Application sent")
    : st === "changes_requested" ? t("A few changes needed")
    : ready ? t("Ready to submit")
    : t("Set up your company");

  const ui = (
    <div className="setupscreen" role="dialog" aria-modal="true" aria-label={t("Company setup")}>
      <div className="setupscreen__top"><button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button></div>
      <div className="setuphead">
        <div className="setuphead__txt">
          <div className="setuphead__eyebrow">{t("Company setup")}</div>
          <div className="setuphead__title">{title}</div>
        </div>
        <div className={"setupring" + (doneCount === steps.length ? " is-full" : "")} role="img" aria-label={t("{done} of {total}", { done: doneCount, total: steps.length })}>
          <svg viewBox="0 0 68 68" width="68" height="68">
            <circle className="setupring__track" cx="34" cy="34" r="30" fill="none" strokeWidth="6" />
            <circle className="setupring__fill" cx="34" cy="34" r="30" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - doneCount / steps.length)} />
          </svg>
          <span className="setupring__t"><b>{doneCount}/{steps.length}</b><small>{t("steps")}</small></span>
        </div>
      </div>

      {inReview ? (
        <div className="card setupscreen__review">
          <div className="reviewspin" />
          <b style={{ display: "block", marginTop: 12, fontSize: 16 }}>{t("Under review")}</b>
          <p className="sub" style={{ marginTop: 4 }}>{t("We'll notify you once your company is approved.")}</p>
        </div>
      ) : suspended ? (
        <div className="setupnote setupnote--changes"><span className="setupnote__ic"><AlertCircle size={16} /></span><div><b>{t("Suspended")}</b>{c.reviewNote || t("Your company is paused. Contact support to resolve this.")}</div></div>
      ) : st === "changes_requested" ? (
        <div className="setupnote setupnote--changes"><span className="setupnote__ic"><AlertCircle size={16} /></span><div><b>{t("Changes requested")}</b>{c.reviewNote}</div></div>
      ) : approved ? (
        <div className="setupnote"><span className="setupnote__ic"><ShieldCheck size={16} /></span><div><b>{t("Approved")}</b>{t("Changes you make here apply straight away.")}</div></div>
      ) : (
        <div className="setupnote"><span className="setupnote__ic"><EyeOff size={16} /></span><div><b>{t("Not visible yet")}</b>{t("Customers can't see your team until your company is approved.")}</div></div>
      )}

      <div className="card setsteps">
        {steps.map((s, i) => (
          <button key={s.key} type="button" onClick={s.open} style={{ animationDelay: `${80 + i * 35}ms` }}
            className={"setstep" + (s.done ? " is-done" : "") + (!inReview && !approved && s.key === nextKey ? " is-next" : "")}>
            <span className="setstep__ic">{s.icon}</span>
            <span className="setstep__txt"><span className="setstep__label">{s.label}</span><span className="setstep__sub">{s.sub}</span></span>
            <span className="setstep__end">{s.done ? <DoneTick /> : <ChevronRight size={18} />}</span>
          </button>
        ))}
      </div>

      <div className="setupfoot">
        {submitErr && <div className="loginerr" style={{ marginBottom: 10 }}>{submitErr}</div>}
        {(st === "setup" || st === "changes_requested") && (
          <>
            <button className="btn agent" disabled={!ready || submitBusy} onClick={submit}>{submitBusy ? t("Submitting…") : t("Submit for review")}</button>
            <div style={{ height: 8 }} />
          </>
        )}
        <button className="btn secondary" onClick={onClose}>{st === "setup" || st === "changes_requested" ? t("Finish later") : t("Close")}</button>
      </div>

      {editor === "details" && (
        <Sheet title={t("Company details")} onClose={() => setEditor(null)}>
          <div className="label">{t("Legal name")}</div>
          <input className="input" value={legal} onChange={(e) => setLegal(e.target.value)} placeholder="Sparkle Cleaning Ltd" autoFocus />
          <div className="label">{t("Display name")}</div>
          <input className="input" value={display} onChange={(e) => setDisplay(e.target.value)} placeholder="Sparkle" />
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <div className="label">{t("Registration no.")}</div>
              <input className="input" value={regNo} onChange={(e) => setRegNo(e.target.value)} placeholder="HE 123456" />
            </div>
            <div className="grow">
              <div className="label">{t("VAT no.")}</div>
              <input className="input" value={vatNo} onChange={(e) => setVatNo(e.target.value)} placeholder="CY12345678X" />
            </div>
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" disabled={busy || !legal.trim() || !display.trim()}
            onClick={() => save({ legalName: legal, displayName: display, regNo, vatNo })}>{busy ? t("Saving…") : t("Save")}</button>
        </Sheet>
      )}

      {editor === "logo" && (
        <Sheet title={t("Logo")} onClose={() => setEditor(null)} compact>
          <input ref={logoInput} type="file" accept="image/*" hidden onChange={(e) => onFilePicked(e, "company-logo")} />
          {c.logoUrl && <div className="photochoice__prev"><img src={c.logoUrl} alt="" /></div>}
          <div className="photochoice">
            <button type="button" disabled={busy} onClick={() => logoInput.current?.click()}>
              <span className="photochoice__ic"><ImageIcon size={18} /></span>
              <span>{busy ? t("Uploading…") : c.logoUrl ? t("Replace logo") : t("Choose logo")}</span>
            </button>
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
        </Sheet>
      )}

      {editor === "cities" && (
        <Sheet title={t("Cities served")} onClose={() => setEditor(null)} compact>
          <div className="citychips">
            {CY_CITIES.map((city) => (
              <button key={city} type="button" className={"citychip" + (c.cities.includes(city) ? " active" : "")} disabled={cityBusy} onClick={() => void toggleCity(city)}>{city}</button>
            ))}
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" onClick={() => setEditor(null)}>{t("Done")}</button>
        </Sheet>
      )}

      {editor === "rates" && (
        <Sheet title={t("Team rate card")} onClose={() => setEditor(null)} compact>
          <p className="sub" style={{ marginTop: 0 }}>{t("Default hourly price for every staff member. You can override it per person later.")}</p>
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <div className="label">{t("Weekday €/h")}</div>
              <input className="input" inputMode="decimal" value={wkday} onChange={(e) => setWkday(e.target.value)} placeholder="15" />
            </div>
            <div className="grow">
              <div className="label">{t("Weekend €/h")}</div>
              <input className="input" inputMode="decimal" value={wkend} onChange={(e) => setWkend(e.target.value)} placeholder="18" />
            </div>
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" disabled={busy || !ratesOk} onClick={() => save({ rateCard: { weekday: wkdayN, weekend: wkendN } })}>{busy ? t("Saving…") : t("Save")}</button>
        </Sheet>
      )}

      {editor === "payout" && (
        <Sheet title={t("Payout bank details")} onClose={() => setEditor(null)} compact>
          <div className="label">{t("Account holder name")}</div>
          <input className="input" value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Sparkle Cleaning Ltd" />
          <div className="label">{t("IBAN")}</div>
          <input className="input" value={iban} onChange={(e) => setIban(e.target.value)} placeholder="CY00 0000 0000 0000 0000 0000 0000" autoCapitalize="characters" />
          {iban.trim() && !ibanOk && <div className="loginerr" style={{ marginTop: 8 }}>{t("That IBAN doesn't look right.")}</div>}
          <div className="note" style={{ marginTop: 12 }}>{t("Company earnings are paid to this account weekly.")}</div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" disabled={busy || !ibanOk || !holder.trim()}
            onClick={() => save({ payout: { iban: ibanClean, holder: holder.trim() } })}>{busy ? t("Saving…") : t("Save")}</button>
        </Sheet>
      )}

      {editor === "insurance" && (
        <Sheet title={t("Insurance (optional)")} onClose={() => setEditor(null)} compact>
          <p className="sub" style={{ marginTop: 0 }}>{t("Upload your public liability certificate. Only our team can see it.")}</p>
          <input ref={docInput} type="file" accept="image/*,application/pdf" hidden onChange={(e) => onFilePicked(e, "company-docs")} />
          <div className="photochoice">
            <button type="button" disabled={busy} onClick={() => docInput.current?.click()}>
              <span className="photochoice__ic"><FileText size={18} /></span>
              <span>{busy ? t("Uploading…") : c.insuranceUrl ? t("Replace document") : t("Upload document")}</span>
            </button>
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
        </Sheet>
      )}
    </div>
  );

  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
