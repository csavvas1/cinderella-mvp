import { useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../context/AppStore";
import { APP_NAME } from "../data/brand";
import { CLEANER_DOC_IDS } from "../data/legal";
import ConsentGate from "./ConsentGate";
import CleanerSetup from "./CleanerSetup";
import { t } from "../lib/i18n";
import PhoneInput, { phoneError } from "./PhoneInput";
import { validatePhone, type CountryCode } from "../lib/phone";

type Step = "intro" | "consent" | "setup";

export default function BecomeCleaner({ onClose }: { onClose: () => void }) {
  const { userPhone, setUserPhone, hasAcceptedCurrent, recordConsent, activateAgent, agentUnlocked, setRole } = useStore();
  const [step, setStep] = useState<Step>("intro");
  const [phone, setPhone] = useState(userPhone);
  const [phoneCc, setPhoneCc] = useState<CountryCode>("CY");
  const [phoneErr, setPhoneErr] = useState("");
  const needPhone = !validatePhone(userPhone).ok;
  const canContinue = !needPhone || !!phone.trim();

  // a previously approved cleaner re-activating goes straight in; everyone else does the setup checklist
  function activate() {
    activateAgent();
    if (agentUnlocked) { onClose(); setRole("agent"); }
    else setStep("setup");
  }

  function next() {
    if (needPhone) {
      const v = validatePhone(phone, phoneCc);
      if (!v.ok) { setPhoneErr(phoneError(phone, phoneCc)); return; }
      setUserPhone(v.e164);
    }
    // already accepted at the current version: re-activating shouldn't re-prompt
    if (hasAcceptedCurrent(CLEANER_DOC_IDS)) activate();
    else setStep("consent");
  }

  if (step === "setup") return <CleanerSetup onClose={onClose} />;

  let ui;
  if (step === "consent") {
    ui = (
      <ConsentGate
        title={t("Cleaner (Service Provider) Agreement")}
        intro={t("You're joining as an independent, self-employed provider. Please read and accept before activating.")}
        docIds={CLEANER_DOC_IDS}
        confirmLabel={t("I agree, activate cleaner mode")}
        onCancel={onClose}
        alertsTick
        onConfirm={() => { recordConsent(CLEANER_DOC_IDS); activate(); }}
      />
    );
  } else {
    ui = (
      <div className="modal__backdrop" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div style={{ textAlign: "center", marginBottom: 8 }}><b style={{ fontSize: 18 }}>{t("Become a cleaner")}</b></div>
          <p className="sub" style={{ textAlign: "center" }}>{t("Turn {app} into income. Pick up cleaning jobs near you, on your own schedule.", { app: APP_NAME })}</p>
          <div className="actfeat"><div><b>{t("Work when you want")}</b><div className="tiny muted">{t("Set your days, hours and breaks.")}</div></div></div>
          <div className="actfeat"><div><b>{t("Set your own rate")}</b><div className="tiny muted">{t("Weekday and weekend prices, your call.")}</div></div></div>
          <div className="actfeat"><div><b>{t("Get paid weekly")}</b><div className="tiny muted">{t("Earnings transfer straight to your bank.")}</div></div></div>
          <div className="actfeat"><div><b>{t("Earn more by referring")}</b><div className="tiny muted">{t("Invite cleaners you trust, when they have a good month, you both get a bonus, every month.")}</div></div></div>
          <div className="actfeat"><div><b>{t("Quick approval")}</b><div className="tiny muted">{t("We check your ID and details before you go live.")}</div></div></div>
          <div className="note" style={{ marginTop: 14 }}>{t("You'll join as an")} <b>{t("independent, self-employed")}</b> {t("service provider. You're responsible for your own income tax and social insurance.")}</div>
          {needPhone && (
            <>
              <div className="label" style={{ marginTop: 14 }}>{t("Phone")}</div>
              <PhoneInput value={phone} onChange={(v) => { setPhone(v); setPhoneErr(""); }} country={phoneCc} onCountry={(c) => { setPhoneCc(c); setPhoneErr(""); }} bad={!!phoneErr} />
              {phoneErr && <div className="loginerr" style={{ marginTop: 8 }}>{phoneErr}</div>}
            </>
          )}
          <div style={{ height: 14 }} />
          <button className="btn agent" disabled={!canContinue} style={{ opacity: canContinue ? 1 : 0.5 }} onClick={next}>{t("Activate")}</button>
          <div style={{ height: 8 }} />
          <button className="btn secondary" onClick={onClose}>{t("Maybe later")}</button>
        </div>
      </div>
    );
  }

  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
