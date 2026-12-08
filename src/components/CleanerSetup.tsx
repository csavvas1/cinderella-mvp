import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CalendarClock, Camera, ChevronRight, Euro, FileText, MapPin, Plus, ShieldCheck, Wallet, X } from "lucide-react";
import { useStore, type TaxDetails } from "../context/AppStore";
import Dropdown from "./Dropdown";
import TimeSelect from "./TimeSelect";
import { uploadUserFile } from "../lib/supabase";
import { CY_CITIES } from "../data/addressPresets";
import { LANGUAGES, marketStats } from "../data/cleaners";
import { cardExpiryStatus } from "../data/platform";
import { t, LOCALE } from "../lib/i18n";

const EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_FULL: Record<string, string> = {
  Mon: t("Monday"), Tue: t("Tuesday"), Wed: t("Wednesday"), Thu: t("Thursday"),
  Fri: t("Friday"), Sat: t("Saturday"), Sun: t("Sunday"),
};

type Editor = "cities" | "rates" | "schedule" | "payout" | "identity" | "tax";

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

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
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
}

export default function CleanerSetup({ onClose }: { onClose: () => void }) {
  const {
    userName, agentProfile, setAgentProfile, verification, submitVerification,
    taxDetails, saveTaxDetails, agentStatus, agentReviewNote, submitForReview,
  } = useStore();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editDay, setEditDay] = useState<string | null>(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState("");

  // approval lands while open (demo auto-approve / realtime): App shows "You're live"
  useEffect(() => { if (agentStatus === "approved") onClose(); }, [agentStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- profile photo ----
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  async function uploadPhoto(f: File) {
    setPhotoBusy(true);
    try {
      const { url } = await uploadUserFile("profile", f, f.name);
      setAgentProfile({ ...agentProfile, photoUrl: url });
    } catch { /* ignore upload failure */ }
    finally { setPhotoBusy(false); }
  }

  // ---- cities + languages ----
  const serviceCities = agentProfile.serviceCities ?? [];
  const languages = agentProfile.languages ?? [];
  function toggleCity(city: string) {
    const next = serviceCities.includes(city) ? serviceCities.filter((c) => c !== city) : [...serviceCities, city];
    setAgentProfile({ ...agentProfile, serviceCities: next });
  }
  function toggleLanguage(l: string) {
    const next = languages.includes(l) ? languages.filter((x) => x !== l) : [...languages, l];
    setAgentProfile({ ...agentProfile, languages: next });
  }

  // ---- rates ----
  const wkdayStats = marketStats("weekday");
  const wkendStats = marketStats("weekend");
  function position(rate: number, s: ReturnType<typeof marketStats>) {
    if (rate <= s.min) return { label: t("Cheapest"), cls: "green" };
    if (rate >= s.max) return { label: t("Premium"), cls: "amber" };
    return { label: t("Around average"), cls: "sky" };
  }

  // ---- schedule ----
  const sched = agentProfile.daySchedule ?? {};
  function setSched(next: Record<string, { start: string; end: string }[]>) {
    setAgentProfile({ ...agentProfile, daySchedule: next });
  }
  function toggleDay(d: string) {
    const next = { ...sched };
    if (next[d] && next[d].length) delete next[d];
    else next[d] = [{ start: "09:00", end: "17:00" }];
    setSched(next);
  }
  function setDaySlot(d: string, i: number, key: "start" | "end", v: string) {
    const slots = (sched[d] ?? []).map((s, k) => {
      if (k !== i) return s;
      const next = { ...s, [key]: v };
      if (key === "start" && next.end <= v) {
        const [h, m] = v.split(":").map(Number);
        const mins = h * 60 + m + 30;
        next.end = `${String(Math.min(23, Math.floor(mins / 60))).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
      }
      return next;
    });
    setSched({ ...sched, [d]: slots });
  }
  function addDaySlot(d: string) {
    const slots = sched[d] ?? [];
    const last = slots[slots.length - 1];
    setSched({ ...sched, [d]: [...slots, { start: last?.end || "14:00", end: "18:00" }] });
  }
  function removeDaySlot(d: string, i: number) {
    setSched({ ...sched, [d]: (sched[d] ?? []).filter((_, k) => k !== i) });
  }

  // ---- payout ----
  const [payType, setPayType] = useState<"bank" | "card">(agentProfile.payoutType || "bank");
  const [payName, setPayName] = useState(agentProfile.payoutName || "");
  const [payNum, setPayNum] = useState("");
  const [payExp, setPayExp] = useState(agentProfile.payoutExpiry || "");
  const [payCvc, setPayCvc] = useState("");

  // ---- identity ----
  const verifyStatus: "none" | "submitted" | "verified" =
    verification?.status === "verified" ? "verified" : verification?.status === "submitted" ? "submitted" : "none";
  const [docType, setDocType] = useState<"id" | "passport">("id");
  const [idPhotos, setIdPhotos] = useState<string[]>([]);
  const [idNumber, setIdNumber] = useState("");
  const [idExpiry, setIdExpiry] = useState("");
  const [idBusy, setIdBusy] = useState(false);
  const [idErr, setIdErr] = useState("");
  const idInput = useRef<HTMLInputElement>(null);

  // ---- tax (DAC7) ----
  const [tax, setTax] = useState<TaxDetails>({ legalName: "", birthDate: "", tin: "", tinCountry: "CY", address: "", city: "", postcode: "", country: "CY", vatNumber: "" });
  const [taxBusy, setTaxBusy] = useState(false);
  const [taxErr, setTaxErr] = useState("");
  const regionNames = new Intl.DisplayNames([LOCALE], { type: "region" });
  const euOptions = EU_COUNTRIES.map((c) => ({ c, n: regionNames.of(c) || c })).sort((a, b) => a.n.localeCompare(b.n, LOCALE));
  const countryName = (c: string) => euOptions.find((o) => o.c === c)?.n || c;
  const countryCode = (n: string) => euOptions.find((o) => o.n === n)?.c || "CY";
  function openTax() {
    setTaxErr("");
    setTax(taxDetails ? { ...taxDetails, vatNumber: taxDetails.vatNumber || "" }
      : { legalName: agentProfile.displayName || userName || "", birthDate: "", tin: "", tinCountry: "CY", address: "", city: "", postcode: "", country: "CY", vatNumber: "" });
    setEditor("tax");
  }
  async function submitTax() {
    setTaxErr("");
    const tin = tax.tin.replace(/[\s-]/g, "").toUpperCase();
    if (tax.tinCountry === "CY" && !/^\d{8}[A-Z]$/.test(tin)) { setTaxErr(t("A Cyprus tax ID has 8 digits and a letter, e.g. 12345678A.")); return; }
    if (tin.length < 5) { setTaxErr(t("Enter a valid tax ID.")); return; }
    setTaxBusy(true);
    const res = await saveTaxDetails({
      legalName: tax.legalName.trim(), birthDate: tax.birthDate, tin, tinCountry: tax.tinCountry,
      address: tax.address.trim(), city: tax.city.trim(), postcode: tax.postcode.trim(), country: tax.country,
      vatNumber: (tax.vatNumber || "").replace(/\s/g, "").toUpperCase() || undefined,
    });
    setTaxBusy(false);
    if (res.error) { setTaxErr(res.error); return; }
    setEditor(null);
  }

  // ---- checklist ----
  const steps: { key: string; label: string; icon: ReactNode; done: boolean; open: () => void }[] = [
    { key: "photo", label: t("Profile photo"), icon: <Camera size={17} />, done: !!agentProfile.photoUrl, open: () => photoInput.current?.click() },
    { key: "cities", label: t("Cities you work in"), icon: <MapPin size={17} />, done: serviceCities.length > 0, open: () => setEditor("cities") },
    { key: "rates", label: t("Your rate"), icon: <Euro size={17} />, done: agentProfile.rateWeekday > 0 && agentProfile.rateWeekend > 0, open: () => setEditor("rates") },
    { key: "schedule", label: t("Work schedule"), icon: <CalendarClock size={17} />, done: Object.values(sched).some((s) => s && s.length), open: () => setEditor("schedule") },
    { key: "payout", label: t("Get paid"), icon: <Wallet size={17} />, done: !!agentProfile.payoutType && cardExpiryStatus(agentProfile.payoutExpiry) !== "expired", open: () => setEditor("payout") },
    { key: "identity", label: t("Identity verification"), icon: <ShieldCheck size={17} />, done: verifyStatus !== "none", open: () => setEditor("identity") },
    { key: "tax", label: t("Tax details"), icon: <FileText size={17} />, done: !!taxDetails, open: openTax },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const allDone = doneCount === steps.length;
  const inReview = agentStatus === "review";

  async function submit() {
    setSubmitErr(""); setSubmitBusy(true);
    const res = await submitForReview();
    setSubmitBusy(false);
    if (res.error) setSubmitErr(res.error);
  }

  const ui = (
    <>
      <div className="setupscreen" role="dialog" aria-modal="true" aria-label={t("Cleaner setup")}>
        <div className="between">
          <b style={{ fontSize: 22 }}>{t("Cleaner setup")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>

        <div className="setupscreen__prog">
          <span className="setupscreen__bar"><i style={{ width: `${(doneCount / steps.length) * 100}%` }} /></span>
          <span className="setupprog__t">{t("{done} of {total}", { done: doneCount, total: steps.length })}</span>
        </div>

        {inReview ? (
          <div className="card setupscreen__review">
            <div className="reviewspin" />
            <b style={{ display: "block", marginTop: 12, fontSize: 16 }}>{t("Under review")}</b>
            <p className="sub" style={{ marginTop: 4 }}>{t("We'll notify you once you're approved.")}</p>
          </div>
        ) : agentStatus === "changes" ? (
          <div className="note amber">
            <b>{t("Changes requested")}</b>
            {agentReviewNote && <div style={{ marginTop: 4 }}>{agentReviewNote}</div>}
          </div>
        ) : (
          <div className="note amber">{t("You're not visible to customers until setup is complete and approved.")}</div>
        )}

        <input ref={photoInput} type="file" accept="image/*" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadPhoto(f); e.target.value = ""; }} />
        <div className="card setgroup" style={{ marginTop: 14 }}>
          {steps.map((s) => (
            <div key={s.key} className="setrow setrow--tap" role="button" onClick={s.open}>
              <div className="setrow__main">
                <span className="setrow__ic setrow__ic--agent">{s.icon}</span>
                <span className="setrow__label">{s.label}</span>
              </div>
              {s.key === "photo" && photoBusy
                ? <span className="tiny muted">{t("Uploading…")}</span>
                : s.key === "identity" && verifyStatus === "submitted"
                  ? <span className="statuspill statuspill--ok">{t("Submitted")}</span>
                  : s.done ? <DoneTick /> : <span className="setupscreen__chev"><ChevronRight size={18} /></span>}
            </div>
          ))}
        </div>

        <div className="grow" />
        {submitErr && <div className="loginerr" style={{ marginTop: 10 }}>{submitErr}</div>}
        <div style={{ height: 16 }} />
        {!inReview && (
          <>
            <button className="btn agent" disabled={!allDone || submitBusy} style={{ opacity: allDone && !submitBusy ? 1 : 0.5 }} onClick={submit}>
              {submitBusy ? t("Submitting…") : t("Submit for review")}
            </button>
            <div style={{ height: 8 }} />
          </>
        )}
        <button className="btn secondary" onClick={onClose}>{inReview ? t("Close") : t("Finish later")}</button>
      </div>

      {editor === "cities" && (
        <Sheet title={t("Cities you work in")} onClose={() => setEditor(null)}>
          <div className="citychips">
            {CY_CITIES.map((city) => (
              <button key={city} type="button" className={"citychip" + (serviceCities.includes(city) ? " active" : "")} onClick={() => toggleCity(city)}>
                {t(city)}
              </button>
            ))}
          </div>
          <div className="label" style={{ marginTop: 16 }}>{t("Languages you speak")}</div>
          <div className="citychips">
            {LANGUAGES.map((l) => (
              <button key={l} type="button" className={"citychip" + (languages.includes(l) ? " active" : "")} onClick={() => toggleLanguage(l)}>
                {t(l)}
              </button>
            ))}
          </div>
          <div style={{ height: 14 }} />
          <button className="btn" onClick={() => setEditor(null)}>{t("Done")}</button>
        </Sheet>
      )}

      {editor === "rates" && (
        <Sheet title={t("Your rate")} onClose={() => setEditor(null)}>
          <RateCard title={t("Weekday")} rate={agentProfile.rateWeekday} stats={wkdayStats} pos={position(agentProfile.rateWeekday, wkdayStats)}
            onChange={(r) => setAgentProfile({ ...agentProfile, rateWeekday: r })} />
          <RateCard title={t("Weekend")} rate={agentProfile.rateWeekend} stats={wkendStats} pos={position(agentProfile.rateWeekend, wkendStats)}
            onChange={(r) => setAgentProfile({ ...agentProfile, rateWeekend: r })} />
          <div style={{ height: 14 }} />
          <button className="btn" onClick={() => setEditor(null)}>{t("Done")}</button>
        </Sheet>
      )}

      {editor === "schedule" && (
        <Sheet title={t("Work schedule")} onClose={() => setEditor(null)}>
          <div className="card" style={{ padding: "2px 0" }}>
            {WEEKDAYS.map((d, idx) => {
              const on = !!(sched[d] && sched[d].length);
              const summary = on ? sched[d].map((s) => `${s.start}–${s.end}`).join(", ") : t("Day off");
              return (
                <div key={d} className="dayrow" style={{ borderTop: idx ? "1px solid var(--border)" : "none" }}>
                  <div className={"switch sm" + (on ? " on" : "")} onClick={() => toggleDay(d)}><div className="switch__dot" /></div>
                  <span className="dayrow__name">{t(d)}</span>
                  <button className="dayrow__sum" disabled={!on} onClick={() => on && setEditDay(d)}>
                    <span className={on ? "" : "muted"}>{summary}</span>
                    {on && <span className="dayrow__chev"><ChevronRight size={16} /></span>}
                  </button>
                </div>
              );
            })}
          </div>
          <div style={{ height: 14 }} />
          <button className="btn" onClick={() => setEditor(null)}>{t("Done")}</button>
        </Sheet>
      )}

      {editDay && (
        <Sheet title={t("{day} hours", { day: DAY_FULL[editDay] })} onClose={() => setEditDay(null)}>
          {(sched[editDay] ?? []).map((s, i) => {
            const prevEnd = i > 0 ? (sched[editDay] ?? [])[i - 1].end : undefined;
            return (
              <div key={i} className="slotrow">
                <div className="grow"><TimeSelect value={s.start} min={prevEnd} onChange={(v) => setDaySlot(editDay, i, "start", v)} /></div>
                <span className="slotdash">–</span>
                <div className="grow"><TimeSelect value={s.end} min={s.start} onChange={(v) => setDaySlot(editDay, i, "end", v)} /></div>
                {(sched[editDay] ?? []).length > 1 && (
                  <button className="iconbtn" title={t("Remove")} onClick={() => removeDaySlot(editDay, i)}><X size={16} /></button>
                )}
              </div>
            );
          })}
          <button className="addslot" onClick={() => addDaySlot(editDay)}><Plus size={14} style={{ verticalAlign: "-2px" }} /> {t("Add another time range")}</button>
          <div style={{ height: 14 }} />
          <button className="btn" onClick={() => setEditDay(null)}>{t("Done")}</button>
        </Sheet>
      )}

      {editor === "payout" && (
        <Sheet title={t("Payout method")} onClose={() => setEditor(null)}>
          <div className="seg" style={{ marginBottom: 12 }}>
            <button className={payType === "bank" ? "active" : ""} onClick={() => setPayType("bank")}>{t("Bank")}</button>
            <button className={payType === "card" ? "active" : ""} onClick={() => setPayType("card")}>{t("Card")}</button>
          </div>
          {agentProfile.payoutType && (
            <div className="tiny muted" style={{ marginBottom: 8 }}>{agentProfile.payoutName} · {agentProfile.payoutNumber}</div>
          )}
          <div className="label">{payType === "card" ? t("Cardholder name") : t("Account holder name")}</div>
          <input className="input" value={payName} onChange={(e) => setPayName(e.target.value)} placeholder={t("Full name")} />
          <div className="label">{payType === "card" ? t("Card number") : "IBAN"}</div>
          <input className="input" value={payNum} onChange={(e) => setPayNum(e.target.value)} inputMode="numeric"
            placeholder={payType === "card" ? "•••• •••• •••• ••••" : "CY00 0000 0000 0000 0000 0000 0000"} />
          {payType === "card" && (
            <div className="row" style={{ gap: 10 }}>
              <div className="grow">
                <div className="label">{t("Expiry (MM/YY)")}</div>
                <input className="input" value={payExp} inputMode="numeric" placeholder={t("MM/YY")}
                  onChange={(e) => { let v = e.target.value.replace(/[^\d]/g, "").slice(0, 4); if (v.length >= 3) v = v.slice(0, 2) + "/" + v.slice(2); setPayExp(v); }} />
              </div>
              <div className="grow">
                <div className="label">CVC</div>
                <input className="input" value={payCvc} inputMode="numeric" placeholder="•••" onChange={(e) => setPayCvc(e.target.value.replace(/[^\d]/g, "").slice(0, 4))} />
              </div>
            </div>
          )}
          <div className="note" style={{ marginTop: 12 }}>{t("Used only to send you your earnings. Payouts transfer a few days after each job.")}</div>
          <div style={{ height: 14 }} />
          {(() => {
            const cardValid = payName && payNum && /^\d{2}\/\d{2}$/.test(payExp) && payCvc.length >= 3;
            const bankValid = payName && payNum;
            const valid = payType === "card" ? cardValid : bankValid;
            return (
              <button className="btn" disabled={!valid} style={{ opacity: valid ? 1 : 0.5 }}
                onClick={() => {
                  const masked = payType === "card"
                    ? "•••• " + payNum.replace(/\s/g, "").slice(-4)
                    : payNum.replace(/\s/g, "").replace(/.(?=.{4})/g, "•").replace(/(.{4})/g, "$1 ").trim();
                  setAgentProfile({ ...agentProfile, payoutType: payType, payoutName: payName, payoutNumber: masked, payoutExpiry: payType === "card" ? payExp : "" });
                  setPayNum(""); setPayCvc("");
                  setEditor(null);
                }}>
                {payType === "card" ? t("Save card") : t("Save bank account")}
              </button>
            );
          })()}
        </Sheet>
      )}

      {editor === "identity" && (
        <Sheet title={t("Identity verification")} onClose={() => setEditor(null)}>
          {verifyStatus !== "none" ? (
            <div style={{ textAlign: "center", padding: "16px 0 6px" }}>
              <b style={{ display: "block", fontSize: 16 }}>{verifyStatus === "verified" ? t("Verified") : t("Submitted for review")}</b>
              <p className="sub" style={{ marginTop: 4 }}>{verifyStatus === "verified" ? t("Your identity is confirmed.") : t("We'll check your document as part of your application.")}</p>
              <div style={{ height: 16 }} />
              <button className="btn secondary" onClick={() => setEditor(null)}>{t("Close")}</button>
            </div>
          ) : (
            <>
              {verification?.status === "rejected" && (
                <div className="note amber" style={{ marginBottom: 12 }}>{t("Your last document was rejected. Please upload a new one.")}</div>
              )}
              <div className="label" style={{ marginTop: 0 }}>{t("Document type")}</div>
              <div className="seg" style={{ marginBottom: 12 }}>
                <button className={docType === "id" ? "active" : ""} onClick={() => { if (docType !== "id") { setDocType("id"); setIdPhotos([]); } }}>{t("ID card")}</button>
                <button className={docType === "passport" ? "active" : ""} onClick={() => { if (docType !== "passport") { setDocType("passport"); setIdPhotos([]); } }}>{t("Passport")}</button>
              </div>
              <input ref={idInput} type="file" accept="image/*,application/pdf" hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0]; if (!f) return;
                  setIdErr(""); setIdBusy(true);
                  try {
                    const { url } = await uploadUserFile("id", f, f.name);
                    setIdPhotos([url]);
                  } catch (err) { setIdErr((err as Error).message || t("Upload failed.")); }
                  finally { setIdBusy(false); e.target.value = ""; }
                }} />
              <div className="vdoc">
                <div className="between">
                  <b style={{ fontSize: 14 }}>{docType === "passport" ? t("Passport photo page") : t("ID card (front & back)")}</b>
                  {idPhotos.length > 0 && <span className="statuspill statuspill--ok">{t("Added")}</span>}
                </div>
                <div className="row" style={{ gap: 8, marginTop: 12 }}>
                  <button className="btn sm secondary grow" onClick={() => idInput.current?.click()}>{idPhotos.length ? t("Re-upload document") : t("Upload document")}</button>
                </div>
              </div>
              <div className="label" style={{ marginTop: 14 }}>{docType === "passport" ? t("Passport number") : t("ID number")}</div>
              <input className="input" value={idNumber} onChange={(e) => setIdNumber(e.target.value.toUpperCase())} />
              <div className="label">{t("Expiry date")}</div>
              <input className="input expiryinput" value={idExpiry} inputMode="numeric" placeholder={t("MM / YY")} maxLength={5}
                onChange={(e) => { let v = e.target.value.replace(/[^\d]/g, "").slice(0, 4); if (v.length >= 3) v = v.slice(0, 2) + "/" + v.slice(2); setIdExpiry(v); }} />
              {idErr && <div className="note amber" style={{ marginTop: 12 }}>{idErr}</div>}
              <div style={{ height: 16 }} />
              {(() => {
                const ok = idPhotos.length > 0 && idNumber.trim() && /^\d{2}\/\d{2}$/.test(idExpiry);
                return (
                  <button className="btn" disabled={!ok || idBusy} style={{ opacity: ok && !idBusy ? 1 : .5 }}
                    onClick={async () => {
                      setIdErr(""); setIdBusy(true);
                      const res = await submitVerification({ docType, docNumber: idNumber.trim(), expiry: idExpiry, photos: idPhotos });
                      setIdBusy(false);
                      if (res.error) setIdErr(res.error);
                      else setEditor(null);
                    }}>
                    {idBusy ? t("Saving…") : t("Save")}
                  </button>
                );
              })()}
            </>
          )}
        </Sheet>
      )}

      {editor === "tax" && (() => {
        const d = new Date(); d.setFullYear(d.getFullYear() - 16);
        const maxBirth = d.toISOString().slice(0, 10);
        const valid = tax.legalName.trim() && tax.birthDate && tax.tin.trim() && tax.address.trim() && tax.city.trim() && tax.postcode.trim();
        const names = euOptions.map((o) => o.n);
        return (
          <Sheet title={t("Tax details")} onClose={() => setEditor(null)}>
            <div className="note">{t("EU law (DAC7) requires the platform to report the payments you receive here to the tax authorities once a year. We do not file any tax return for you.")}</div>
            <div className="label">{t("Full legal name")}</div>
            <input className="input" value={tax.legalName} onChange={(e) => setTax({ ...tax, legalName: e.target.value })} />
            <div className="label">{t("Date of birth")}</div>
            <input className="input" type="date" max={maxBirth} value={tax.birthDate} onChange={(e) => setTax({ ...tax, birthDate: e.target.value })} />
            <div className="label">{t("Tax ID (TIN)")}</div>
            <input className="input" value={tax.tin} autoCapitalize="characters" placeholder={tax.tinCountry === "CY" ? "12345678A" : ""}
              onChange={(e) => setTax({ ...tax, tin: e.target.value })} />
            <div className="label">{t("Country that issued your tax ID")}</div>
            <Dropdown value={countryName(tax.tinCountry)} options={names} onChange={(v) => setTax({ ...tax, tinCountry: countryCode(v) })} />
            <div className="label">{t("Home address")}</div>
            <input className="input" value={tax.address} onChange={(e) => setTax({ ...tax, address: e.target.value })} />
            <div className="row" style={{ gap: 10 }}>
              <div className="grow">
                <div className="label">{t("City")}</div>
                <input className="input" value={tax.city} onChange={(e) => setTax({ ...tax, city: e.target.value })} />
              </div>
              <div style={{ width: 120 }}>
                <div className="label">{t("Postcode")}</div>
                <input className="input" value={tax.postcode} inputMode="numeric" onChange={(e) => setTax({ ...tax, postcode: e.target.value })} />
              </div>
            </div>
            <div className="label">{t("Country")}</div>
            <Dropdown value={countryName(tax.country)} options={names} onChange={(v) => setTax({ ...tax, country: countryCode(v) })} />
            <div className="label">{t("VAT number (only if registered)")}</div>
            <input className="input" value={tax.vatNumber || ""} autoCapitalize="characters" onChange={(e) => setTax({ ...tax, vatNumber: e.target.value })} />
            {taxErr && <div className="loginerr" style={{ marginTop: 10 }}>{taxErr}</div>}
            <div style={{ height: 14 }} />
            <button className="btn" disabled={!valid || taxBusy} style={{ opacity: valid && !taxBusy ? 1 : 0.5 }} onClick={submitTax}>
              {taxBusy ? t("Saving…") : t("Save")}
            </button>
          </Sheet>
        );
      })()}
    </>
  );

  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}

// Shown once after the first approval; the agent views unlock from here.
export function AgentLiveModal({ onReferrals, onJobs }: { onReferrals: () => void; onJobs: () => void }) {
  const ui = (
    <div className="modal__backdrop center">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ textAlign: "center", marginBottom: 8 }}><b style={{ fontSize: 18 }}>{t("You're live")}</b></div>
        <p className="sub" style={{ textAlign: "center" }}>{t("Customers can now find and book you.")}</p>
        <div className="referhero" style={{ marginTop: 6 }}>
          <div className="referhero__title">{t("Refer & earn more")}</div>
          <p className="referhero__sub">
            {t("When a cleaner you invited has a good month, you")} <b>{t("both")}</b> {t("get a bonus on top of your pay, and it repeats every month they keep it up.")}
          </p>
        </div>
        <div style={{ height: 14 }} />
        <button className="btn agent" onClick={onJobs}>{t("Go to Jobs")}</button>
        <div style={{ height: 8 }} />
        <button className="btn secondary" onClick={onReferrals}>{t("Go to Refer & earn")}</button>
      </div>
    </div>
  );
  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}

function RateCard({ title, rate, stats, pos, onChange }: {
  title: string;
  rate: number;
  stats: { min: number; max: number; avg: number };
  pos: { label: string; cls: string };
  onChange: (r: number) => void;
}) {
  const span = Math.max(1, stats.max - stats.min);
  const clamp = Math.min(stats.max, Math.max(stats.min, rate));
  const pct = ((clamp - stats.min) / span) * 100;
  const avgPct = ((stats.avg - stats.min) / span) * 100;
  // first tap on an unset rate jumps to the market average
  const dec = (v: number) => onChange(v <= 0 ? stats.avg : Math.max(1, +(v - 0.5).toFixed(2)));
  const inc = (v: number) => onChange(v <= 0 ? stats.avg : Math.min(50, +(v + 0.5).toFixed(2)));
  const unset = rate <= 0;
  return (
    <div className="ratecard ratecard--mini">
      <div className="ratecard__head">
        <span className="ratecard__title">{title}</span>
        <div className="ratestep">
          <button className="stepbtn sm" onClick={() => dec(rate)}>−</button>
          {unset
            ? <span className="ratecard__amt sm" style={{ color: "var(--muted)" }}>{t("Set")}</span>
            : <span className="ratecard__amt sm">€{rate % 1 === 0 ? rate.toFixed(0) : rate.toFixed(1)}</span>}
          <button className="stepbtn sm" onClick={() => inc(rate)}>+</button>
        </div>
        {unset
          ? <span className="badge amber">{t("Not set")}</span>
          : <span className={"badge " + pos.cls}>{pos.label}</span>}
      </div>
      <div className="rangebar" style={{ marginTop: 8 }}>
        <div className="rangebar__track">
          <div className="rangebar__avg" style={{ left: `${avgPct}%` }} />
          {!unset && <div className="rangebar__you" style={{ left: `${pct}%` }} />}
        </div>
        <div className="rangebar__labels">
          <span>€{stats.min}</span>
          <span className="rangebar__avglbl">{t("avg €{n}", { n: stats.avg })}</span>
          <span>€{stats.max}</span>
        </div>
      </div>
    </div>
  );
}
