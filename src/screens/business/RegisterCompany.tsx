import { useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../context/AppStore";
import { APP_NAME } from "../../data/brand";
import { CLEANER_DOC_IDS } from "../../data/legal";
import ConsentGate from "../../components/ConsentGate";
import CompanySetup from "./CompanySetup";
import { t } from "../../lib/i18n";

type Step = "intro" | "consent" | "setup";

export default function RegisterCompany({ onClose }: { onClose: () => void }) {
  const { company, hasAcceptedCurrent, recordConsent, registerCompany } = useStore();
  const [step, setStep] = useState<Step>(company ? "setup" : "intro");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function create() {
    setErr(""); setBusy(true);
    const res = await registerCompany();
    setBusy(false);
    if (res.error) { setErr(res.error); setStep("intro"); return; }
    setStep("setup");
  }

  function next() {
    if (hasAcceptedCurrent(CLEANER_DOC_IDS)) void create();
    else setStep("consent");
  }

  if (step === "setup") return <CompanySetup onClose={onClose} />;

  let ui;
  if (step === "consent") {
    ui = (
      <ConsentGate
        title={t("Service Provider Agreement")}
        intro={t("Your company joins as an independent service provider and vouches for the staff it adds. Please read and accept before continuing.")}
        docIds={CLEANER_DOC_IDS}
        confirmLabel={t("I agree, register my company")}
        onCancel={onClose}
        onConfirm={() => { recordConsent(CLEANER_DOC_IDS); void create(); }}
      />
    );
  } else {
    ui = (
      <div className="modal__backdrop" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div style={{ textAlign: "center", marginBottom: 8 }}><b style={{ fontSize: 18 }}>{t("Turn on your Business tab")}</b></div>
          <p className="sub" style={{ textAlign: "center" }}>{t("Bring your team to {app}. Customers book your cleaners, you run the schedule.", { app: APP_NAME })}</p>
          <p className="sub" style={{ textAlign: "center" }}>{t("You can still book cleaners for your own office from the Customer tab.")}</p>
          <div className="actfeat"><div><b>{t("Your team, one account")}</b><div className="tiny muted">{t("Invite staff by email. They get a work-only app.")}</div></div></div>
          <div className="actfeat"><div><b>{t("You stay in control")}</b><div className="tiny muted">{t("Set schedules, approve changes, reassign jobs.")}</div></div></div>
          <div className="actfeat"><div><b>{t("Your brand on every booking")}</b><div className="tiny muted">{t("Customers see each cleaner with your company badge.")}</div></div></div>
          <div className="actfeat"><div><b>{t("One weekly payout")}</b><div className="tiny muted">{t("All your team's earnings go to the company account.")}</div></div></div>
          <div className="note" style={{ marginTop: 14 }}>{t("We review every company before its team goes live.")}</div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn agent" disabled={busy} onClick={next}>{busy ? t("Creating…") : t("Get started")}</button>
          <div style={{ height: 8 }} />
          <button className="btn secondary" onClick={onClose}>{t("Maybe later")}</button>
        </div>
      </div>
    );
  }

  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
