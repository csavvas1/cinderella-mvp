import Mascot, { PageHeader } from "../../components/Mascot";
import { t } from "../../lib/i18n";

export default function BusinessJobs() {
  return (
    <div className="pad">
      <PageHeader title={t("Team jobs")} scene="jobs" />
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("No team jobs yet")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Once your staff join, every booking for your team shows up here.")}</p>
      </div>
    </div>
  );
}
