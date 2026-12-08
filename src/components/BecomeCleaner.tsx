import { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useStore } from "../context/AppStore";
import { APP_NAME } from "../data/brand";
import { CLEANER_DOC_IDS } from "../data/legal";
import ConsentGate from "./ConsentGate";
import { t } from "../lib/i18n";

type Step = "intro" | "consent" | "done";

export default function BecomeCleaner({ onClose }: { onClose: () => void }) {
  const { userPhone, setUserPhone, hasAcceptedCurrent, recordConsent, activateAgent, setRole } = useStore();
  const nav = useNavigate();
  const [step, setStep] = useState<Step>("intro");
  const [phone, setPhone] = useState(userPhone);
  const needPhone = !userPhone.trim();
  const canContinue = !needPhone || phone.trim().length >= 6;

  // role flips on close: switching while on a customer route unmounts AppBar (and this modal)
  function activate() {
    activateAgent();
    setStep("done");
  }

  function finish(to?: string) {
    onClose();
    setRole("agent");
    if (to) nav(to);
  }

  function next() {
    if (needPhone) setUserPhone(phone.trim());
    // already accepted at the current version: re-activating shouldn't re-prompt
    if (hasAcceptedCurrent(CLEANER_DOC_IDS)) activate();
    else setStep("consent");
  }

  let ui;
  if (step === "consent") {
    ui = (
      <ConsentGate
        title={t("Cleaner (Service Provider) Agreement")}
        intro={t("You're joining as an independent, self-employed provider. Please read and accept before activating.")}
        docIds={CLEANER_DOC_IDS}
        confirmLabel={t("I agree, activate cleaner mode")}
        onCancel={onClose}
        onConfirm={() => { recordConsent(CLEANER_DOC_IDS); activate(); }}
      />
    );
  } else if (step === "done") {
    ui = (
      <div className="modal__backdrop" onClick={() => finish()}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div style={{ textAlign: "center", marginBottom: 8 }}><b style={{ fontSize: 18 }}>{t("You're a cleaner now")}</b></div>
          <p className="sub" style={{ textAlign: "center" }}>{t("One more way to earn: invite other cleaners you trust.")}</p>
          <div className="referhero" style={{ marginTop: 6 }}>
            <div className="referhero__title">{t("Refer & earn more")}</div>
            <p className="referhero__sub">
              {t("When a cleaner you invited has a good month, you")} <b>{t("both")}</b> {t("get a bonus on top of your pay, and it repeats every month they keep it up.")}
            </p>
          </div>
          <div style={{ height: 14 }} />
          <button className="btn agent" onClick={() => finish("/agent/referrals")}>
            {t("Go to Refer & earn")}
          </button>
          <div style={{ height: 8 }} />
          <button className="btn secondary" onClick={() => finish()}>{t("Later")}</button>
        </div>
      </div>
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
          <div className="actfeat"><div><b>{t("Quick verification")}</b><div className="tiny muted">{t("EU citizens verified instantly. Others upload a work permit.")}</div></div></div>
          <div className="note" style={{ marginTop: 14 }}>{t("You'll join as an")} <b>{t("independent, self-employed")}</b> {t("service provider. You're responsible for your own income tax and social insurance.")}</div>
          {needPhone && (
            <>
              <div className="label" style={{ marginTop: 14 }}>{t("Phone")}</div>
              <input className="input" type="tel" inputMode="tel" autoComplete="tel" value={phone}
                onChange={(e) => setPhone(e.target.value)} placeholder="+357" />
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
