import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Trail } from "../events";
import { AuditList, Card, Json, KV, Loading, Pill, UserLink, fmtDay, fmtTime, money } from "../ui";

function Photos({ list }: { list: unknown }) {
  const arr = Array.isArray(list) ? (list as unknown[]) : [];
  if (!arr.length) return <span className="muted">none</span>;
  return (
    <span className="row">
      {arr.map((p, i) => {
        const url = typeof p === "string" ? p : (p as Row)?.url;
        return typeof url === "string" && url.startsWith("http")
          ? <a key={i} href={url} target="_blank" rel="noreferrer">#{i + 1}</a>
          : <span key={i} className="muted">#{i + 1}</span>;
      })}
    </span>
  );
}

const OPEN = ["awaiting", "confirmed", "upcoming"];

function SupportActions({ b, reload }: { b: Row; reload: () => void }) {
  const users = useApi<Row>("users");
  const [status, setStatus] = useState("");
  const [cleaner, setCleaner] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const open = OPEN.includes(b.status);
  const pendingRefund = b.refund && typeof b.refund === "object" && b.refund.status !== "approved" && b.refund.status !== "declined";
  const cleaners = (users.data?.rows ?? []).filter((u: Row) => u.is_agent && u.id !== b.cleaner_id && u.id !== b.user_id);

  async function run(action: string, params: Row, ok: string) {
    setBusy(true); setMsg(null);
    try {
      await call(action, { id: b.id, ...params });
      setMsg({ ok: true, text: ok });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  const setTo = () => {
    if (!status || !confirm(`Set booking status to ${status}?`)) return;
    run("setBookingStatus", { status }, `Status set to ${status}.`).then(() => setStatus(""));
  };
  const cancel = () => {
    if (!confirm("Cancel this booking? Customer and cleaner are notified.")) return;
    run("setBookingStatus", { status: "cancelled" }, "Booking cancelled.");
  };
  const reassign = () => {
    const c = cleaners.find((u: Row) => u.id === cleaner);
    if (!c || !confirm(`Reassign this booking to ${c.name || c.email}?`)) return;
    run("reassignCleaner", { cleanerId: c.id }, `Reassigned to ${c.name || c.email}.`).then(() => setCleaner(""));
  };
  const decide = (s: "approved" | "declined") => {
    const note = prompt(`${s === "approved" ? "Approve" : "Decline"} refund?\n\nNote to customer:`);
    if (note === null) return;
    run("decideRefund", { status: s, note: note.trim() }, s === "approved" ? "Refund approved." : "Refund declined.");
  };

  return (
    <Card title="Support actions" className="mb">
      <div style={{ display: "grid", gap: 10 }}>
        <div className="row">
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">Set status</option>
            {["awaiting", "confirmed", "completed", "cancelled"].filter((s) => s !== b.status).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn" disabled={busy || !status} onClick={setTo}>Set</button>
          {b.status !== "cancelled" && <button className="btn" disabled={busy} onClick={cancel}>Cancel booking</button>}
        </div>
        {open && (
          <div className="row">
            <select value={cleaner} onChange={(e) => setCleaner(e.target.value)} aria-label="Cleaner">
              <option value="">Reassign to cleaner</option>
              {cleaners.map((u: Row) => <option key={u.id} value={u.id}>{u.name || u.email}{u.company?.member === "active" ? ` (${u.company.name})` : ""}</option>)}
            </select>
            <button className="btn" disabled={busy || !cleaner} onClick={reassign}>Reassign</button>
          </div>
        )}
        {pendingRefund && (
          <div className="row">
            <span className="small">Refund</span>
            <button className="btn" disabled={busy} onClick={() => decide("approved")}>Approve</button>
            <button className="btn" disabled={busy} onClick={() => decide("declined")}>Decline</button>
          </div>
        )}
      </div>
      {msg && <div className={`small ${msg.ok ? "okmsg" : "err"}`} style={{ marginTop: 8 }}>{msg.text}</div>}
    </Card>
  );
}

export default function BookingDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<Row>("booking", { id });
  const [minor, setMinor] = useState(false);

  if (!data) return <Loading error={error} loading={loading} />;
  if (!data.booking) return <div className="muted">Booking not found.</div>;
  const b = data.booking, j = data.job;
  const person = (uid?: string | null) => [data.customer, data.cleaner].find((p: Row | null) => p?.id === uid) ?? null;

  return (
    <>
      <div className="row mb">
        <Link to="/bookings" className="row small"><ArrowLeft size={15} /> Bookings</Link>
      </div>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>{b.address_nickname || b.address} · {fmtDay(b.date, b.time)}</h1>
        <span className="row"><Pill s={b.status} /> {j && <>job <Pill s={j.status} /></>}</span>
      </div>

      <SupportActions b={b} reload={reload} />

      <div className="grid two">
        <Card title="Booking">
          <KV items={[
            ["ID", <span className="mono">{b.id}</span>],
            ["Status", <Pill s={b.status} />],
            ["Date", fmtDay(b.date, b.time)],
            ["Duration", b.duration_hours != null ? `${b.duration_hours} h` : null],
            ["Rate", b.rate_per_hour != null ? `${money(b.rate_per_hour)}/h` : null],
            ["Total", money(b.total)],
            ["Commission", money(b.commission)],
            ["Cleaner pay", money(b.cleaner_pay)],
            ["Tip", b.tip ? money(b.tip) : null],
            ["Payment", b.payment_method],
            ["Urgent", b.urgent ? "yes" : "no"],
            ["Recurring", b.recurring ? `${b.recurrence ?? "yes"}${b.recur_days ? ` (${JSON.stringify(b.recur_days)})` : ""}` : "no"],
            ["Scope", b.scope ? <span className="small">{typeof b.scope === "string" ? b.scope : JSON.stringify(b.scope)}</span> : null],
            ["Created", fmtTime(b.created_at)],
            ["Confirmed", b.confirmed_at ? fmtTime(b.confirmed_at) : null],
            ["Cancelled", b.cancelled_at ? `${fmtTime(b.cancelled_at)} by ${b.cancelled_by ?? "?"}` : null],
            ["Refund", b.refund ? <span className="small">{JSON.stringify(b.refund)}</span> : null],
            ["Rating", b.rating ? `${b.rating}★ ${b.review_text ?? ""}` : null],
          ]} />
        </Card>

        <div className="grid" style={{ alignContent: "start" }}>
          <Card title="People">
            <KV items={[
              ["Customer", <><UserLink u={data.customer} id={b.user_id} />{data.customer?.email && <span className="muted small"> · {data.customer.email}</span>}</>],
              ["Cleaner", data.cleaner ? <><UserLink u={data.cleaner} /><span className="muted small"> · {data.cleaner.email}</span></> : b.cleaner_name || null],
              ["Cleaner id (booking)", b.cleaner_id ? <span className="mono">{b.cleaner_id}</span> : null],
            ]} />
          </Card>
          {data.company && (
            <Card title="Done for business">
              <KV items={[
                ["Company", <Link to={`/companies/${data.company.id}`}>{data.company.display_name || data.company.legal_name || "Company"}</Link>],
                ["Business acct no.", data.company.owner?.account_no != null ? <span className="mono">#{data.company.owner.account_no} <span className="muted small">(owner's account)</span></span> : null],
                ["Owner", <UserLink u={data.company.owner} id={data.company.owner_id} />],
                ["Company status", <Pill s={data.company.status} />],
              ]} />
              <div className="small muted" style={{ marginTop: 6 }}>Cleaner pay goes to the company, not the individual cleaner.</div>
            </Card>
          )}
          {data.address && (
            <Card title="Property">
              <KV items={[
                ["Name", data.address.nickname],
                ["Address", data.address.address],
                ["Type", data.address.property_type],
                ["Rooms", `${data.address.bedrooms ?? "?"} bed · ${data.address.bathrooms ?? "?"} bath`],
                ["Auto-dispatch", data.address.auto_dispatch ? "on" : "off"],
                ["Owner", <UserLink u={person(data.address.user_id)} id={data.address.user_id} />],
              ]} />
            </Card>
          )}
          {data.external && (
            <Card title="External booking">
              <KV items={[
                ["Platform", data.external.platform],
                ["Guest", data.external.guest],
                ["Stay", `${data.external.check_in ?? "?"} → ${data.external.check_out ?? "?"}`],
              ]} />
              <Json value={data.external} />
            </Card>
          )}
        </div>
      </div>

      <div className="grid two">
        <Card title="Job">
          {!j ? <div className="muted">No job linked.</div> : (
            <KV items={[
              ["ID", <span className="mono">{j.id}</span>],
              ["Status", <><Pill s={j.status} />{j.prev_status && <span className="muted small"> (was {j.prev_status})</span>}</>],
              ["Auto-accepted", j.auto_accepted ? "yes" : "no"],
              ["Cleaner pay", money(j.cleaner_pay)],
              ["Alerted", j.alerted_at ? fmtTime(j.alerted_at) : null],
              ["Seen by cleaner", j.seen_by_agent ? "yes" : "no"],
              ["Responded", j.responded_at ? `${fmtTime(j.responded_at)}${j.response ? ` · ${j.response}` : ""}` : null],
              ["Modified", j.modified_at ? `${fmtTime(j.modified_at)} · ${j.prev_date ?? ""} ${j.prev_time ?? ""} → ${j.date} ${j.time ?? ""}${j.modified_note ? ` · "${j.modified_note}"` : ""}` : null],
              ["Outcome", j.outcome ? `${typeof j.outcome === "string" ? j.outcome : JSON.stringify(j.outcome)} · ${fmtTime(j.outcome_at)}` : null],
              ["Cancelled", j.cancelled_at ? fmtTime(j.cancelled_at) : j.cleaner_cancelled_at ? `by cleaner ${fmtTime(j.cleaner_cancelled_at)}` : null],
              ["Before photos", <Photos list={j.before_photos} />],
              ["After photos", <Photos list={j.after_photos} />],
              ["Cleaner rated customer", j.agent_rating_of_customer ? `${j.agent_rating_of_customer}★ ${j.agent_rating_note ?? ""}` : null],
            ]} />
          )}
        </Card>

        <Card title={`Notifications (${data.notifications.length})`}>
          {!data.notifications.length ? <div className="muted">None.</div> : (
            <div className="tablewrap">
              <table>
                <thead><tr><th>When</th><th>To</th><th>Message</th><th>Read</th></tr></thead>
                <tbody>
                  {data.notifications.map((n: Row) => (
                    <tr key={n.id}>
                      <td className="nowrap small">{fmtTime(n.created_at)}</td>
                      <td><span className="small">{n.audience}</span><br /><UserLink u={person(n.user_id)} id={n.user_id} /></td>
                      <td><b>{n.title}</b><div className="muted small">{n.body}</div></td>
                      <td>{n.read ? "✓" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(data.bookingReminders.length > 0 || data.reviewReminders.length > 0) && (
            <>
              <h2 style={{ marginTop: 16 }}>Reminders sent</h2>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {data.bookingReminders.map((r: Row) => <li key={`b${r.id}`}>Booking reminder to {r.audience} · {fmtTime(r.sent_at)}</li>)}
                {data.reviewReminders.map((r: Row) => <li key={`r${r.id}`}>Review reminder ({r.stage}) · {fmtTime(r.sent_at)}</li>)}
              </ul>
            </>
          )}
        </Card>
      </div>

      {data.series?.length > 1 && (
        <Card title={`Recurring series (${data.series.length})`} className="mb">
          <div className="row">
            {data.series.map((s: Row) => (
              <Link key={s.id} to={`/bookings/${s.id}`} className="row small" style={{ fontWeight: s.id === b.id ? 800 : 400 }}>
                {s.date} <Pill s={s.status} />
              </Link>
            ))}
          </div>
        </Card>
      )}

      <Card title="Life trail" className="mb"
        right={<label className="chk small"><input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} /> Show minor events</label>}>
        <Trail audit={data.audit} notifications={data.notifications} geo={data.geo} showMinor={minor}
          roles={{ [b.user_id]: "customer", ...(data.cleaner?.id ? { [data.cleaner.id]: "cleaner" } : {}) }} />
        <details style={{ marginTop: 10 }}>
          <summary>Raw changes ({data.audit.length})</summary>
          <AuditList rows={data.audit} />
        </details>
      </Card>

      <Card>
        <Json value={b} label="Raw booking" />
        {j && <Json value={j} label="Raw job" />}
      </Card>
    </>
  );
}
