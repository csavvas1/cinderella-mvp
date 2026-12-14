import Mascot, { PageHeader } from "../../components/Mascot";
import { t } from "../../lib/i18n";

export default function BusinessTeam() {
  return (
    <div className="pad">
      <PageHeader title={t("Team")} scene="hello" />
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("Inviting staff is coming soon")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("You'll add your cleaners here by email. They'll get a work-only app.")}</p>
      </div>
    </div>
  );
}
