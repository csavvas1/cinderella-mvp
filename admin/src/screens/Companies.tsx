import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, DateRange, Loading, Pill, fmtDay, inRange } from "../ui";
import { VerifPill } from "./CompanyDetail";

const STATUSES: [string, string][] = [
  ["review", "In review"], ["changes_requested", "Changes requested"], ["setup", "Setup"],
  ["approved", "Approved"], ["suspended", "Suspended"], ["signup", "Not registered yet"],
];

export const pct = (v: unknown) => v == null ? "" : String(Math.round(Number(v) * 1000) / 10);

export default function Companies() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get("status") ?? "";
  const setStatus = (s: string) => setSp(s ? { status: s } : {});
  const [text, setText] = useState("");
  const [city, setCity] = useState("");
  const [commission, setCommission] = useState("");
  const [staff, setStaff] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data: all, error, loading } = useApi<Row[]>("companies", { status: "all" }, 60_000);
  const nav = useNavigate();

  const count = (k: string) => (all ?? []).filter((c) => c.status === k).length;
  const cities = useMemo(() => [...new Set((all ?? []).flatMap((c) => c.cities ?? []))].sort(), [all]);

  const data = useMemo(() => {
    if (!all) return null;
    const t = text.trim().toLowerCase();
    return all.filter((c) =>
      (!status || c.status === status) &&
      (!city || (c.cities ?? []).includes(city)) &&
      (!commission || (commission === "default" ? c.commission_override == null : c.commission_override != null)) &&
      (!staff || (staff === "none" ? !c.activeStaff : (c.activeStaff ?? 0) > 0)) &&
      inRange(c.created_at, from, to) &&
      (!t || [c.owner?.account_no, c.display_name, c.legal_name, c.reg_no, c.vat_no, c.owner?.email, c.owner?.phone, ...(c.cities ?? [])]
        .some((v) => String(v ?? "").toLowerCase().includes(t))));
  }, [all, status, text, city, commission, staff, from, to]);

  const filtered = !!(status || text || city || commission || staff || from || to);
  const clear = () => { setStatus(""); setText(""); setCity(""); setCommission(""); setStaff(""); setFrom(""); setTo(""); };

  return (
    <>
      <h1>Companies</h1>
      <Card>
        <div className="row mb">
          <input type="search" placeholder="Account no, company, reg/VAT no, email, city…" value={text} onChange={(e) => setText(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses{all ? ` (${all.length})` : ""}</option>
            {STATUSES.map(([k, label]) => <option key={k} value={k}>{label}{all ? ` (${count(k)})` : ""}</option>)}
          </select>
          <select value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">Any city</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={commission} onChange={(e) => setCommission(e.target.value)}>
            <option value="">Any commission</option>
            <option value="default">Default</option>
            <option value="override">Custom rate</option>
          </select>
          <select value={staff} onChange={(e) => setStaff(e.target.value)}>
            <option value="">Any staff</option>
            <option value="some">Has staff</option>
            <option value="none">No staff</option>
          </select>
          <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
          {filtered && <button className="btn" onClick={clear}>Clear filters</button>}
          {all && data && <span className="muted small">{data.length} of {all.length}</span>}
        </div>
        {status === "signup" && (
          <div className="small muted mb">Signed up as a business but haven't tapped "Get started" on the Business tab, so there's no company to review yet. Click a row to open the owner's profile.</div>
        )}
        <Loading error={error} loading={loading && !data} />
        {data && !data.length && <div className="muted">No companies match.</div>}
        {data && data.length > 0 && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr><th>Company</th><th className="num">Owner acct</th><th className="num">Staff</th><th>Cities</th><th>Commission</th><th>Registry</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className="click" onClick={() => nav(c.signup ? `/users/${c.id}` : `/companies/${c.id}`)}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        {c.logo_url && <img src={c.logo_url} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: "cover" }} />}
                        <div><b>{c.display_name || "—"}</b><div className="small muted">{c.legal_name}</div></div>
                      </div>
                    </td>
                    <td className="num mono" title={c.owner?.email ?? ""}>
                      {c.owner?.account_no
                        ? <Link to={`/users/${c.owner_id ?? c.owner?.id}`} onClick={(e) => e.stopPropagation()}>{c.owner.account_no}</Link>
                        : "—"}
                    </td>
                    <td className="num">{c.activeStaff ?? 0}</td>
                    <td className="small">{(c.cities ?? []).join(", ") || "—"}</td>
                    <td>{c.commission_override == null ? <span className="muted">default</span> : `${pct(c.commission_override)}%`}</td>
                    <td>{c.signup ? <span className="muted">—</span> : <VerifPill v={{ status: c.verification_status }} />}</td>
                    <td>{c.signup ? <span className="pill" title="No company created yet">not registered</span> : <Pill s={c.status} />}</td>
                    <td className="small">{fmtDay(c.created_at?.slice(0, 10))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
