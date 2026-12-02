import { useNavigate } from "react-router-dom";
import { CheckCircle2, ChevronRight, RefreshCw } from "lucide-react";
import { Row, useApi } from "../api";
import { Card, Loading, Pill, Stat, money } from "../ui";

export default function Overview() {
  const nav = useNavigate();
  const { data, error, loading, reload } = useApi<Row>("overview", {}, 60000);
  const s = data?.stats;
  const all = s?.allTime, mo = s?.month;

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
          {!s.paymentsLive && (
            <div className="banner">
              In-app payments are off (free launch) — customers pay cleaners directly. {money(s.collected)} collected in-app;
              commission below is what the app <b>records</b>, not money received.
            </div>
          )}

          <div className="section-title">Company</div>
          <div className="grid stats">
            <Stat label="Commission earned" value={money(all.commission)} sub={`${money(mo.commission)} this month`} />
            <Stat label="Refunds given back" value={money(all.refunds)}
              sub={`${all.refundCount} refund${all.refundCount === 1 ? "" : "s"}${s.refundsPending.count ? ` · ${s.refundsPending.count} pending (${money(s.refundsPending.value)})` : ""}`} />
            <Stat label="Net (commission − refunds)" value={money(all.net)} sub={`${money(mo.net)} this month`} />
            <Stat label="Collected in-app" value={money(s.collected)} sub={s.paymentsLive ? "via Stripe" : "payments off"} />
          </div>

          <div className="section-title">Marketplace</div>
          <div className="grid stats">
            <Stat label="Users" value={s.users} sub={`${s.agents} cleaners · ${s.newUsers7d} new (7d)`} />
            <Stat label="Completed cleanings" value={all.completed} sub={`${money(all.bookingValue)} booking value`} />
            <Stat label="Paid to cleaners" value={money(all.cleanerPay)} sub={`+ ${money(all.tips)} tips`} />
            <Stat label="Cleanings today" value={s.today} sub={data.today} />
          </div>

          <Card title={`Issues (${data.issues.length})`} className="mb">
            {data.issues.length === 0 ? (
              <div className="ok"><CheckCircle2 size={18} /> No issues detected</div>
            ) : (
              data.issues.map((i: Row, n: number) => (
                <div className={`issue ${i.link ? "click" : ""}`} key={n} onClick={() => i.link && nav(i.link)}>
                  <span className={`dot ${i.severity}`} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{i.title}</div>
                    <div className="muted small">{[i.who, i.detail].filter(Boolean).join(" · ")}</div>
                  </div>
                  {i.link && <ChevronRight size={16} className="muted" />}
                </div>
              ))
            )}
          </Card>

          <div className="grid two">
            <Card title={`Bookings by status (${s.bookings})`}>
              <StatusChips counts={s.bookingsByStatus} />
            </Card>
            <Card title="Jobs by status">
              <StatusChips counts={s.jobsByStatus} />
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
