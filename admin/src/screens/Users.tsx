import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, Loading, Pill, fmtTime } from "../ui";

export default function Users() {
  const nav = useNavigate();
  const { data, error, loading } = useApi<Row>("users");
  const [role, setRole] = useState("all");
  const [text, setText] = useState("");

  const rows: Row[] = useMemo(() => {
    const t = text.trim().toLowerCase();
    return (data?.rows ?? []).filter((u: Row) =>
      (role === "all" || (role === "cleaners" ? u.is_agent : !u.is_agent)) &&
      (!t || [u.account_no, u.name, u.email, u.phone, u.id].some((v) => String(v ?? "").toLowerCase().includes(t))));
  }, [data, role, text]);

  return (
    <>
      <h1>Users</h1>
      <Card>
        <div className="row mb">
          <input type="search" placeholder="Account no, name, email, phone…" value={text} onChange={(e) => setText(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="all">All</option>
            <option value="cleaners">Cleaners</option>
            <option value="customers">Customers only</option>
          </select>
          {data && <span className="muted small">{rows.length} of {data.rows.length}</span>}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th className="num">Acct</th><th>Name</th><th>Email</th><th>Phone</th><th>Role</th>
                  <th className="num">Bookings</th><th className="num">Jobs</th><th className="num">Properties</th>
                  <th className="num">Push</th><th>ID check</th><th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="click" onClick={() => nav(`/users/${u.id}`)}>
                    <td className="num mono">{u.account_no ?? "—"}</td>
                    <td><b>{u.name || "—"}</b></td>
                    <td>{u.email}</td>
                    <td className="nowrap">{u.phone || <span className="muted">—</span>}</td>
                    <td>{u.is_agent ? <span className="pill teal">cleaner</span> : <span className="pill">customer</span>}</td>
                    <td className="num">{u.bookings}</td>
                    <td className="num">{u.jobs}</td>
                    <td className="num">{u.properties}</td>
                    <td className="num">{u.pushSubs || <span className="err">0</span>}</td>
                    <td><Pill s={u.verification} /></td>
                    <td className="nowrap muted small">{fmtTime(u.created_at)}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={11} className="muted">No users match.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
