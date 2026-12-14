import Mascot, { PageHeader } from "../../components/Mascot";
import { t } from "../../lib/i18n";

export default function BusinessCalendar() {
  return (
    <div className="pad">
      <PageHeader title={t("Team calendar")} scene="calendar" />
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("Nothing scheduled")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Your team's schedules and bookings will appear here.")}</p>
      </div>
    </div>
  );
}
