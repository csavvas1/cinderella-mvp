import { useState } from "react";
import { Link } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, DateRange, Loading, UserLink, fmtTime, inRange, uniq } from "../ui";

const ACTION_LABEL: Record<string, string> = {
  view_user: "Viewed user",
  view_booking: "Viewed booking",
  view_report: "Viewed report",
  search: "Searched",
  save_settings: "Changed fee settings",
  add_promo: "Added fee promo",
  edit_promo: "Edited fee promo",
  delete_promo: "Deleted fee promo",
  add_event: "Saved promo event",
  edit_event: "Edited promo event",
  apply_event: "Applied promo event",
  delete_event: "Deleted promo event",
  decide_application: "Decided cleaner application",
  resolve_report: "Resolved report",
  download_statement: "Downloaded statement",
  export_finance: "Exported finance report",
  update_address: "Edited property",
  decide_refund: "Decided refund",
  suspend_user: "Suspended user",
  unsuspend_user: "Lifted suspension",
  set_booking_status: "Changed booking status",
  cancel_booking: "Cancelled booking",
  reassign_cleaner: "Reassigned cleaner",
  message_user: "Messaged user",
  broadcast: "Sent announcement",
  delete_draft: "Deleted announcement draft",
};
const orderRef = (id: unknown) => `#${String(id ?? "").slice(0, 8).toUpperCase()}`;

export default function System() {
  const [tab, setTab] = useState<"errors" | "log">("errors");
  return (
    <>
      <h1>System</h1>
      <Card>
        <div className="tabs">
          <button className={tab === "errors" ? "on" : ""} onClick={() => setTab("errors")}>Function errors</button>
          <button className={tab === "log" ? "on" : ""} onClick={() => setTab("log")}>Admin log</button>
        </div>
        {tab === "errors" ? <Errors /> : <AdminLog />}
      </Card>
    </>
  );
}

function Errors() {
  const [fn, setFn] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, error, loading } = useApi<Row>("errors", { fn: fn || undefined }, 60_000);
  const summary: Row[] = data?.summary ?? [];
  const rows: Row[] = (data?.rows ?? []).filter((r: Row) => inRange(r.at, from, to));
  return (
    <>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <>
          <div className="section-title">Last 7 days by function</div>
          <div className="tablewrap mb">
            <table>
              <thead><tr><th>Function</th><th className="num">24h</th><th className="num">7d</th><th>Last error</th></tr></thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.fn} className="click" style={fn === s.fn ? { fontWeight: 700 } : undefined} onClick={() => setFn(fn === s.fn ? "" : s.fn)}>
                    <td className="mono">{s.fn}</td>
                    <td className="num">{s.day ? <span className="pill red">{s.day}</span> : 0}</td>
                    <td className="num">{s.week}</td>
                    <td className="nowrap muted small">{fmtTime(s.last)}</td>
                  </tr>
                ))}
                {!summary.length && <tr><td colSpan={4} className="muted">No errors in the last 7 days.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="section-title">
            Recent errors{fn ? <> in <span className="mono">{fn}</span> <a href="#" onClick={(e) => { e.preventDefault(); setFn(""); }}>show all</a></> : null}
          </div>
          <div className="row mb">
            <select value={fn} onChange={(e) => setFn(e.target.value)}>
              <option value="">All functions</option>
              {summary.map((s) => <option key={s.fn} value={s.fn}>{s.fn}</option>)}
            </select>
            <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
            {(fn || from || to) && <button className="btn" onClick={() => { setFn(""); setFrom(""); setTo(""); }}>Clear filters</button>}
          </div>
          <div className="tablewrap">
            <table>
              <thead><tr><th>When</th><th>Function</th><th className="num">Status</th><th>Request</th><th>Message</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="click" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    <td className="nowrap muted small">{fmtTime(r.at)}</td>
                    <td className="mono">{r.fn}</td>
                    <td className="num">{r.status}</td>
                    <td className="nowrap small mono">{r.method} {r.path}</td>
                    <td className="small mono" style={{ maxWidth: 520, whiteSpace: open === r.id ? "pre-wrap" : "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.message}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={5} className="muted">No errors.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function detailText(r: Row): string {
  const d = r.detail;
  if (!d) return "";
  if (r.action === "search") return `"${d.q}" (${d.hits} hits)`;
  if (r.action === "resolve_report") return `${d.status}${d.note ? ` · ${d.note}` : ""}`;
  if (r.action === "update_address") {
    const ch = Object.entries(d.changed ?? {}).map(([k, v]) => `${k}: ${(v as Row).from ?? "—"} → ${(v as Row).to ?? "—"}`);
    return `${d.property}${ch.length ? ` · ${ch.join(", ")}` : " · no changes"}`;
  }
  if (r.action === "decide_refund") return `${orderRef(d.booking_id)} · ${d.status}${d.note ? ` · ${d.note}` : ""}`;
  if (r.action === "suspend_user") return `${d.email ?? ""}${d.reason ? ` · ${d.reason}` : ""}`;
  if (r.action === "unsuspend_user") return d.email ?? "";
  if (r.action === "set_booking_status" || r.action === "cancel_booking") return `${orderRef(d.booking_id)} · ${d.from} → ${d.to}`;
  if (r.action === "reassign_cleaner") return `${orderRef(d.booking_id)} · ${d.from ?? "—"} → ${d.to ?? "—"}`;
  if (r.action === "message_user") return `"${d.title}"${d.push ? ` · push (${d.push})` : ""}${d.email === "sent" ? " · email" : ""}`;
  if (r.action === "broadcast") return `${d.type === "promo" ? "Promotion" : "Service notice"} · "${d.title}" · ${d.recipients} recipients`;
  if (r.action === "save_settings") return `monetisation ${d.before?.monetisation_enabled ? "on" : "off"} → ${d.after?.monetisation_enabled ? "on" : "off"}`;
  if (["add_promo", "edit_promo", "delete_promo", "add_event", "edit_event", "apply_event", "delete_event"].includes(r.action)) return `${d.label} · ${d.audience === "cleaners" ? "Cleaners" : d.audience === "business" ? "All companies" : String(d.audience ?? "").startsWith("company:") ? "One company" : "Customers"} · ${+(Number(d.rate) * 100).toFixed(2)}% · ${d.starts_on} → ${d.ends_on}${d.auto_yearly ? " · every year" : ""}`;
  if (r.action === "delete_draft") return `"${d.title || "Untitled"}" · ${d.audience}`;
  if (r.action === "decide_application") return `${d.decision}${d.note ? ` · ${d.note}` : ""}`;
  return JSON.stringify(d);
}

function AdminLog() {
  const { data, error, loading } = useApi<Row>("adminLog", {}, 60_000);
  const [action, setAction] = useState("");
  const [admin, setAdmin] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const all: Row[] = data?.rows ?? [];
  const admins = [...new Map(all.filter((r) => r.admin_uid).map((r) => [r.admin_uid, r.admin?.name || r.admin?.email || r.admin_uid.slice(0, 8)])).entries()];
  const rows = all.filter((r) => (!action || r.action === action) && (!admin || r.admin_uid === admin) && inRange(r.at, from, to));
  return (
    <>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <>
        <div className="row mb">
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>
            {uniq(all.map((r) => r.action)).map((a) => <option key={a} value={a}>{ACTION_LABEL[a] ?? a}</option>)}
          </select>
          <select value={admin} onChange={(e) => setAdmin(e.target.value)}>
            <option value="">All admins</option>
            {admins.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
          {(action || admin || from || to) && <button className="btn" onClick={() => { setAction(""); setAdmin(""); setFrom(""); setTo(""); }}>Clear filters</button>}
        </div>
        <div className="tablewrap">
          <table>
            <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap muted small">{fmtTime(r.at)}</td>
                  <td><UserLink u={r.admin} id={r.admin_uid} /></td>
                  <td className="nowrap">{ACTION_LABEL[r.action] ?? r.action}</td>
                  <td>
                    {r.target_type === "user" ? <UserLink u={r.target} id={r.target_id} />
                      : r.target_type === "booking" ? <Link to={`/bookings/${r.target_id}`} className="mono">#{String(r.target_id).slice(0, 8)}</Link>
                      : r.target_type === "report" ? <Link to={`/reports?id=${r.target_id}`} className="mono">#{String(r.target_id).slice(0, 8)}</Link>
                      : <span className="muted">{r.target_type ?? "—"}</span>}
                  </td>
                  <td className="small" style={{ maxWidth: 420 }}>{detailText(r)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="muted">No admin actions match.</td></tr>}
            </tbody>
          </table>
        </div>
        </>
      )}
    </>
  );
}
