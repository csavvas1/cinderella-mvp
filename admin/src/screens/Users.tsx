import { FormEvent, MouseEvent, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, DateRange, Loading, Pill, fmtTime, inRange } from "../ui";

type Msg = { ok: boolean; text: string } | null;
const stop = (e: MouseEvent) => e.stopPropagation();

export default function Users() {
  const nav = useNavigate();
  const { data, error, loading, reload } = useApi<Row>("users");
  const [role, setRole] = useState("all");
  const [text, setText] = useState("");
  const [idCheck, setIdCheck] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  const rows: Row[] = useMemo(() => {
    const t = text.trim().toLowerCase();
    const co = (u: Row): Row | null => u.company ?? null;
    const isStaff = (u: Row) => co(u)?.role !== "owner" && co(u)?.member === "active";
    const match = (u: Row) => {
      switch (role) {
        case "all": return true;
        case "admins": return u.is_admin;
        case "cleaners": return u.is_agent && !isStaff(u);
        case "customers": return !u.is_agent;
        case "business": return !!co(u) || u.account_kind === "staff";
        case "owners": return co(u)?.role === "owner";
        case "staff": return isStaff(u);
        case "bizcustomers": return !!u.business_customer?.company_name;
        default: return true;
      }
    };
    return (data?.rows ?? []).filter((u: Row) =>
      match(u) &&
      (!idCheck || (idCheck === "none" ? !u.verification : u.verification === idCheck)) &&
      inRange(u.created_at, from, to) &&
      (!t || [u.account_no, u.name, u.email, u.phone, u.id, co(u)?.name, co(u)?.accountNo, u.business_customer?.company_name]
        .some((v) => String(v ?? "").toLowerCase().includes(t))));
  }, [data, role, text, idCheck, from, to]);

  async function act(id: string, action: string, params: Row, ok: string) {
    setBusy(id); setMsg(null);
    try {
      await call(action, { id, ...params });
      setMsg({ ok: true, text: ok });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const label = (u: Row) => u.name || u.email;
  const changeRole = (u: Row, r: string) => act(u.id, "setRole", { role: r }, `${label(u)} is now a ${r}.`);
  const toggleAdmin = (u: Row) => {
    const grant = !u.is_admin;
    if (!confirm(grant
      ? `Make ${u.email} an admin?\n\nThey get full access to this dashboard, and their email and ID are marked verified.`
      : `Remove admin access from ${u.email}?`)) return;
    act(u.id, "setAdmin", { admin: grant }, grant ? `${label(u)} is now an admin.` : `${label(u)} is no longer an admin.`);
  };
  const remove = (u: Row) => {
    if (!confirm(`Delete the account ${u.email}?\n\nThis can't be undone.`)) return;
    act(u.id, "removeUser", {}, `${u.email} removed.`);
  };

  return (
    <>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>Users</h1>
        <button className="btn primary" onClick={() => { setAdding((a) => !a); setMsg(null); }}><UserPlus size={15} /> Add user</button>
      </div>
      {adding && <AddUser onDone={(m) => { setMsg(m); if (m.ok) { setAdding(false); reload(); } }} onCancel={() => setAdding(false)} />}
      <Card>
        <div className="row mb">
          <input type="search" placeholder="Account no, name, email, phone, company…" value={text} onChange={(e) => setText(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="all">All</option>
            <option value="admins">Admins</option>
            <option value="cleaners">Independent cleaners</option>
            <option value="customers">Customers only</option>
            <option value="business">All business</option>
            <option value="owners">Business owners</option>
            <option value="staff">Business staff</option>
            <option value="bizcustomers">Business customers</option>
          </select>
          <select value={idCheck} onChange={(e) => setIdCheck(e.target.value)}>
            <option value="">Any ID check</option>
            <option value="none">No ID check</option>
            <option value="submitted">Submitted</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
          </select>
          <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
          {(text || role !== "all" || idCheck || from || to) && <button className="btn" onClick={() => { setText(""); setRole("all"); setIdCheck(""); setFrom(""); setTo(""); }}>Clear filters</button>}
          {data && <span className="muted small">{rows.length} of {data.rows.length}</span>}
          {msg && <span className={msg.ok ? "okmsg" : "err"}>{msg.text}</span>}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th className="num">Acct</th><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Business</th><th>Admin</th>
                  <th className="num">Bookings</th><th className="num">Jobs</th><th className="num">Properties</th>
                  <th className="num">Push</th><th>ID check</th><th>Joined</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="click" onClick={() => nav(`/users/${u.id}`)}>
                    <td className="num mono">{u.account_no ?? "—"}</td>
                    <td><b>{u.name || "—"}</b></td>
                    <td>{u.email}</td>
                    <td className="nowrap">{u.phone || <span className="muted">—</span>}</td>
                    <td onClick={stop}>
                      {u.company && u.company.role !== "owner" && u.company.member === "active"
                        ? <span className="muted small" title="Managed by their company">staff</span>
                        : (
                          <select className="rolesel" value={u.is_agent ? "cleaner" : "customer"} disabled={busy === u.id}
                            onChange={(e) => changeRole(u, e.target.value)}>
                            <option value="customer">customer</option>
                            <option value="cleaner">cleaner</option>
                          </select>
                        )}
                    </td>
                    <td onClick={stop}><BizCell u={u} /></td>
                    <td onClick={stop}>
                      <button className={`pill admintog ${u.is_admin ? "teal" : ""}`} disabled={busy === u.id} onClick={() => toggleAdmin(u)}
                        title={u.is_admin ? "Remove admin access" : "Make admin"}>
                        {u.is_admin ? <><ShieldCheck size={12} /> admin</> : "—"}
                      </button>
                    </td>
                    <td className="num">{u.bookings}</td>
                    <td className="num">{u.jobs}</td>
                    <td className="num">{u.properties}</td>
                    <td className="num">{u.pushSubs || <span className="err">0</span>}</td>
                    <td><Pill s={u.verification} /></td>
                    <td className="nowrap muted small">{fmtTime(u.created_at)}</td>
                    <td onClick={stop}>
                      <button className="iconbtn" disabled={busy === u.id} onClick={() => remove(u)} title="Delete account" aria-label="Delete account">
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={14} className="muted">No users match.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function BizCell({ u }: { u: Row }) {
  const c: Row | null = u.company ?? null;
  if (!c) {
    if (u.account_kind === "staff") return <span className="pill amber">staff · no company</span>;
    if (u.business_customer?.company_name) return <span className="small muted" title="Books as a business">{u.business_customer.company_name}</span>;
    return <span className="muted">—</span>;
  }
  const what = c.role === "owner" ? "owner" : c.member === "removed" ? "left" : c.role === "admin" ? "co. admin" : "staff";
  return (
    <span className="nowrap small">
      <Link to={`/companies/${c.id}`}>{c.name}</Link>
      <span className="muted"> · #{c.accountNo ?? "?"}</span>{" "}
      <span className={`pill ${c.role === "owner" ? "purple" : c.member === "removed" ? "" : "teal"}`}>{what}</span>
    </span>
  );
}

function AddUser({ onDone, onCancel }: { onDone: (m: { ok: boolean; text: string }) => void; onCancel: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("customer");
  const [isAdmin, setIsAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await call<Row>("addUser", { email: email.trim(), name: name.trim(), role, admin: isAdmin });
      onDone({ ok: true, text: `${r.email} added as ${r.role}${r.admin ? " and admin" : ""}.` });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Add user" className="mb">
      <form className="row" onSubmit={submit}>
        <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ minWidth: 240 }} />
        <input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="customer">Customer</option>
          <option value="cleaner">Cleaner</option>
        </select>
        <label className="chk"><input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} /> Admin</label>
        <button className="btn primary" disabled={busy} type="submit">{busy ? "Adding…" : "Add"}</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
        {err && <span className="err">{err}</span>}
      </form>
    </Card>
  );
}
