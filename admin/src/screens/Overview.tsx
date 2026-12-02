import { Link } from "react-router-dom";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { Row, useApi } from "../api";
import { AuditList, Card, Loading, Pill, Stat, money } from "../ui";

export default function Overview() {
  const { data, error, loading, reload } = useApi<Row>("overview", {}, 60000);
  const s = data?.stats;

  return (
    <>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>Overview</h1>
        <button className="btn" onClick={reload} disabled={loading}><RefreshCw size={15} /> Refresh</button>
      </div>
      {!data && <Loading error={error} loading={loading} />}
      {data && error && <div className="err mb">Refresh failed: {error}</div>}
      {s && (
        <>
          <div className="grid stats">
            <Stat label="Users" value={s.users} sub={`${s.agents} cleaners · ${s.newUsers7d} new (7d)`} />
            <Stat label="Bookings" value={s.bookings} />
            <Stat label="Today" value={s.today} sub={data.today} />
            <Stat label="Next 7 days" value={s.next7} />
            <Stat label="Revenue" value={money(s.revenue)} sub={`${money(s.revenueMonth)} this month`} />
            <Stat label="Commission" value={money(s.commission)} sub={`${money(s.commissionMonth)} this month`} />
            <Stat label="Tips" value={money(s.tips)} />
          </div>

          <div className="grid two">
            <Card title="Bookings by status">
              <StatusChips counts={s.bookingsByStatus} />
            </Card>
            <Card title="Jobs by status">
              <StatusChips counts={s.jobsByStatus} />
            </Card>
          </div>

          <div className="grid two">
            <Card title={`Issues (${data.issues.length})`}>
              {data.issues.length === 0 ? (
                <div className="ok"><CheckCircle2 size={18} /> No issues detected</div>
              ) : (
                data.issues.map((i: Row, n: number) => {
                  const to = i.bookingId ? `/bookings/${i.bookingId}` : i.userId ? `/users/${i.userId}` : null;
                  return (
                    <div className="issue" key={n}>
                      <span className={`dot ${i.severity}`} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{to ? <Link to={to}>{i.title}</Link> : i.title}</div>
                        <div className="muted small">{i.detail}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </Card>
            <Card title="Recent activity" right={<Link to="/activity" className="small">View all</Link>}>
              <AuditList rows={data.recent} compact />
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function StatusChips({ counts }: { counts: Record<string, number> }) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <div className="muted">None.</div>;
  return (
    <div className="row">
      {entries.map(([k, v]) => <span key={k} className="row" style={{ gap: 4 }}><Pill s={k} /><b>{v}</b></span>)}
    </div>
  );
}
