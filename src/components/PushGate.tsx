import { useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../context/AppStore";
import { t } from "../lib/i18n";
import { isIos, refreshPushHealth, type PushHealth } from "../lib/push";

export const PUSH_PAUSE_MSG = "Your availability is paused because notifications are off. Turn them on to resume.";

function isAndroid() { return /Android/i.test(navigator.userAgent); }

// Platform-specific steps for the states a button can't fix on its own.
export function PushHelp({ health }: { health: PushHealth }) {
  if (health === "needs_install") {
    return (
      <div className="pushhelp">
        <b>{t("Add Cinderella to your Home Screen")}</b>
        <ol>
          <li>{t("Tap the Share button in Safari.")}</li>
          <li>{t("Choose \"Add to Home Screen\".")}</li>
          <li>{t("Open Cinderella from the new icon and turn on notifications.")}</li>
        </ol>
        <p className="sub">{t("On iPhone, notifications only work when the app is opened from the Home Screen.")}</p>
      </div>
    );
  }
  if (health === "denied") {
    return (
      <div className="pushhelp">
        <b>{t("Notifications are blocked")}</b>
        {isIos() ? (
          <ol>
            <li>{t("Open the iPhone Settings app.")}</li>
            <li>{t("Go to Notifications, then Cinderella.")}</li>
            <li>{t("Turn on Allow Notifications, then come back here.")}</li>
          </ol>
        ) : isAndroid() ? (
          <ol>
            <li>{t("Open your phone Settings, then Apps.")}</li>
            <li>{t("Find Cinderella (or your browser), then Notifications.")}</li>
            <li>{t("Allow notifications, then come back here.")}</li>
          </ol>
        ) : (
          <ol>
            <li>{t("Click the lock icon next to the address bar.")}</li>
            <li>{t("Set Notifications to Allow.")}</li>
            <li>{t("Reload the page.")}</li>
          </ol>
        )}
      </div>
    );
  }
  if (health === "unsupported") {
    return (
      <div className="pushhelp">
        <b>{t("This browser can't receive notifications")}</b>
        <p className="sub">{t("Open Cinderella in Chrome or Safari, or install it on your phone.")}</p>
      </div>
    );
  }
  return null;
}

// Button + help used by every push prompt. Uses the store action so the
// account's push toggle state stays in sync.
function EnableButton({ health, className, onDemoFix }: { health: PushHealth; className: string; onDemoFix?: () => void }) {
  const { requestPushPermission } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (health !== "off") return null;
  async function enable() {
    if (onDemoFix) { onDemoFix(); return; }
    setBusy(true);
    setErr(null);
    const r = await requestPushPermission();
    await refreshPushHealth();
    setBusy(false);
    if (r.error) setErr(r.error);
  }
  return (
    <>
      <button className={className} onClick={enable} disabled={busy}>
        {busy ? t("Turning on…") : t("Turn on notifications")}
      </button>
      {err && <p className="sub" style={{ color: "var(--red)", marginTop: 6 }}>{err}</p>}
    </>
  );
}

export function AgentPushBanner({ health, onOpen }: { health: PushHealth; onOpen: () => void }) {
  return (
    <div className="verifybar pushbar">
      <span className="verifybar__txt">{t("Paused — notifications are off. You can't receive or accept jobs.")}</span>
      <button className="verifybar__btn" onClick={onOpen}>{health === "off" ? t("Turn on") : t("How to fix")}</button>
    </div>
  );
}

// locked = within working hours (or a job awaits approval): no way to dismiss
// until notifications work again, apart from contacting support.
export function AgentPushGateCard({ health, locked, lockedBy, onClose, onSupport, onDemoFix }: {
  health: PushHealth;
  locked: boolean;
  lockedBy?: string;
  onClose: () => void;
  onSupport: () => void;
  onDemoFix?: () => void;
}) {
  const ui = (
    <div className="modal__backdrop center" onClick={locked ? undefined : onClose}>
      <div className="modal" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div style={{ textAlign: "center", margin: "4px 0 8px" }}><b style={{ fontSize: 18 }}>{locked ? t("Turn on job alerts") : t("You're paused")}</b></div>
        {locked ? (
          <>
            <p className="sub" style={{ textAlign: "center" }}>{lockedBy
              ? t("{company} keeps your job alerts on at all times. New jobs and approval requests come through them.", { company: lockedBy })
              : t("You're within your working hours, so job alerts must stay on. New jobs and approval requests come through them.")}</p>
            <p className="sub" style={{ textAlign: "center" }}>{t("Until they're on, customers can't book you and you can't accept jobs.")}</p>
          </>
        ) : (
          <>
            <p className="sub" style={{ textAlign: "center" }}>{t(PUSH_PAUSE_MSG)}</p>
            <p className="sub" style={{ textAlign: "center" }}>{t("Customers can't book you and you can't accept jobs until notifications are on.")}</p>
          </>
        )}
        <PushHelp health={health} />
        <div style={{ height: 12 }} />
        <EnableButton health={health} className="btn agent" onDemoFix={onDemoFix} />
        <div style={{ height: 8 }} />
        {locked
          ? <button className="btn secondary" onClick={onSupport}>{t("Need help? Contact support")}</button>
          : <button className="btn secondary" onClick={onClose}>{t("Not now")}</button>}
      </div>
    </div>
  );
  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}

// Soft prompt (customers at checkout, company owners). Never blocks.
export function PushSoftPrompt({ health, text, onDismiss, dismissLabel }: {
  health: PushHealth;
  text: string;
  onDismiss: () => void;
  dismissLabel: string;
}) {
  return (
    <div className="card pushprompt">
      <b style={{ display: "block", lineHeight: 1.35 }}>{t(text)}</b>
      <PushHelp health={health} />
      <div className="pushprompt__actions">
        <EnableButton health={health} className="btn" />
        <button className="btn secondary" onClick={onDismiss}>{t(dismissLabel)}</button>
      </div>
    </div>
  );
}
