import { useState } from "react";
import Mascot, { PageHeader } from "../../components/Mascot";
import { PushSoftPrompt } from "../../components/PushGate";
import { usePushHealth } from "../../lib/usePushHealth";
import { t } from "../../lib/i18n";

export default function BusinessJobs() {
  const pushHealth = usePushHealth();
  const [promptOff, setPromptOff] = useState(() => sessionStorage.getItem("push-prompt-business") === "later");
  const showPrompt = !promptOff && (pushHealth === "off" || pushHealth === "denied" || pushHealth === "needs_install");
  return (
    <div className="pad">
      <PageHeader title={t("Team jobs")} scene="jobs" />
      {showPrompt && (
        <PushSoftPrompt
          health={pushHealth}
          text="Turn on notifications so you don't miss staff and job updates"
          dismissLabel="Not now"
          onDismiss={() => { sessionStorage.setItem("push-prompt-business", "later"); setPromptOff(true); }}
        />
      )}
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("No team jobs yet")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Once your staff join, every booking for your team shows up here.")}</p>
      </div>
    </div>
  );
}
