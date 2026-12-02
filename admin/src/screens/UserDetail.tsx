import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Row, useApi } from "../api";
import { AuditList, Card, Json, KV, Loading, Pill, UserLink, fmtDay, fmtTime, money } from "../ui";

export default function UserDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, error, loading } = useApi<Row>("user", { id });

  if (!data) return <Loading error={error} loading={loading} />;
  if (!data.profile) return <div className="muted">User not found.</div>;
  const u = data.profile, v = data.verification;

  return (
    <>
      <div className="row mb">
        <Link to="/users" className="row small"><ArrowLeft size={15} /> Users</Link>
      </div>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>{u.name || u.email}</h1>
        <span className="row">
          {u.is_agent ? <span className="pill teal">cleaner</span> : <span className="pill">customer</span>}
          {u.pro && <span className="pill purple">pro</span>}
        </span>
      </div>

      <div className="grid two">
        <Card title="Profile">
          <KV items={[
            ["ID", <span className="mono">{u.id}</span>],
            ["Email", <>{u.email} {u.email_verified ? <span className="pill green">verified</span> : <span className="pill amber">unverified</span>}</>],
            ["Phone", u.phone],
            ["Account no.", u.account_no],
            ["Opens app as", u.launch_side],
            ["Customer rating", u.customer_rating != null ? `${u.customer_rating}★ (${u.customer_reviews_count ?? 0}) · ${u.customer_cancellations ?? 0} cancellations` : null],
            ["Referral code", u.referral_code],
            ["Referred by", u.referred_by_code],
            ["Subscription", u.subscription_status ? <Pill s={u.subscription_status} /> : null],
            ["Stripe customer", u.stripe_customer_id ? <span className="mono">{u.stripe_customer_id}</span> : null],
            ["Email notifications", u.email_notifications === false ? "off" : "on"],
            ["Push notifications", u.push_notifications === false ? "off" : "on"],
            ["Joined", fmtTime(u.created_at)],
          ]} />
          {u.agent_profile && <Json value={u.agent_profile} label="Cleaner profile" />}
        </Card>

        <div className="grid" style={{ alignContent: "start" }}>
          <Card title="ID verification">
            {!v ? <div className="muted">Not submitted.</div> : (
              <KV items={[
                ["Status", <Pill s={v.status} />],
                ["Document", `${v.doc_type ?? "?"} · ${v.doc_number ?? ""}`],
                ["Expiry", v.expiry],
                ["Photos", String(v.photos)],
                ["Submitted", fmtTime(v.submitted_at)],
                ["Updated", fmtTime(v.updated_at)],
              ]} />
            )}
          </Card>
          <Card title="Devices">
            <h2 className="small muted" style={{ margin: "0 0 6px" }}>Push subscriptions ({data.pushSubs.length})</h2>
            {!data.pushSubs.length ? <div className="err small mb">None — this user gets no push alerts.</div> : (
              <ul className="small" style={{ margin: "0 0 12px", paddingLeft: 18 }}>
                {data.pushSubs.map((s: Row, i: number) => <li key={i}>{s.host} · {fmtTime(s.created_at)}</li>)}
              </ul>
            )}
            <h2 className="small muted" style={{ margin: "0 0 6px" }}>Passkeys ({data.passkeys.length})</h2>
            {!data.passkeys.length ? <div className="muted small">None.</div> : (
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {data.passkeys.map((p: Row) => <li key={p.id}>{p.device_label || "device"} · added {fmtTime(p.created_at)} · last used {fmtTime(p.last_used_at)}</li>)}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card title={`Properties (${data.addresses.length} own, ${data.shared.length} shared)`} className="mb">
        {!data.addresses.length && !data.shared.length ? <div className="muted">None.</div> : (
          <div className="tablewrap">
            <table>
              <thead><tr><th>Name</th><th>Address</th><th>Type</th><th>Rooms</th><th>Auto-dispatch</th><th>Access</th></tr></thead>
              <tbody>
                {data.addresses.map((a: Row) => (
                  <tr key={a.id}>
                    <td><b>{a.nickname || "—"}</b></td><td>{a.address}</td><td>{a.property_type}</td>
                    <td className="nowrap">{a.bedrooms ?? "?"} bed · {a.bathrooms ?? "?"} bath</td>
                    <td>{a.auto_dispatch ? "on" : "off"}</td><td>owner</td>
                  </tr>
                ))}
                {data.shared.map((a: Row) => {
                  const m = data.memberships.find((x: Row) => x.address_id === a.id);
                  return (
                    <tr key={a.id}>
                      <td><b>{a.nickname || "—"}</b></td><td>{a.address}</td><td colSpan={3} className="muted">owner: <UserLink id={a.user_id} /></td>
                      <td>{m?.role ?? "member"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid two">
        <Card title={`Bookings as customer (${data.bookings.length})`} right={data.bookings.length > 0 && <Link to={`/bookings?user=${u.id}`} className="small">Open in Bookings</Link>}>
          {!data.bookings.length ? <div className="muted">None.</div> : (
            <div className="tablewrap">
              <table>
                <thead><tr><th>Date</th><th>Property</th><th>Cleaner</th><th className="num">Total</th><th>Status</th></tr></thead>
                <tbody>
                  {data.bookings.map((b: Row) => (
                    <tr key={b.id} className="click" onClick={() => nav(`/bookings/${b.id}`)}>
                      <td className="nowrap">{fmtDay(b.date, b.time)}</td><td>{b.address_nickname}</td><td>{b.cleaner_name}</td>
                      <td className="num">{money(b.total)}</td><td><Pill s={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title={`Jobs as cleaner (${data.jobs.length})`}>
          {!data.jobs.length ? <div className="muted">None.</div> : (
            <div className="tablewrap">
              <table>
                <thead><tr><th>Date</th><th>Customer</th><th className="num">Pay</th><th>Status</th></tr></thead>
                <tbody>
                  {data.jobs.map((j: Row) => (
                    <tr key={j.id} className={j.booking_id ? "click" : ""} onClick={() => j.booking_id && nav(`/bookings/${j.booking_id}`)}>
                      <td className="nowrap">{fmtDay(j.date, j.time)}</td><td>{j.customer_name}<div className="muted small">{j.address}</div></td>
                      <td className="num">{money(j.cleaner_pay)}</td><td><Pill s={j.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {data.billing.length > 0 && (
        <Card title={`Billing (${data.billing.length})`} className="mb">
          <div className="tablewrap">
            <table>
              <thead><tr><th>When</th><th>Kind</th><th className="num">Amount</th><th>Ref</th></tr></thead>
              <tbody>
                {data.billing.map((e: Row) => (
                  <tr key={e.id}>
                    <td className="nowrap small">{fmtTime(e.created_at)}</td><td>{e.kind}</td>
                    <td className="num">{money(e.amount)}</td><td className="mono">{e.stripe_ref}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title={`Activity (${data.audit.length})`} right={<Link to={`/activity?actor=${u.id}`} className="small">Full feed</Link>}>
        <AuditList rows={data.audit} />
      </Card>
    </>
  );
}
