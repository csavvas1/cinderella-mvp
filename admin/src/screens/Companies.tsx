import { useNavigate, useSearchParams } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, Loading, Pill, fmtDay } from "../ui";

const TABS: [string, string][] = [
  ["review", "In review"], ["changes_requested", "Changes requested"], ["approved", "Approved"],
  ["suspended", "Suspended"], ["setup", "Setup"], ["all", "All"],
];

export const pct = (v: unknown) => v == null ? "" : String(Math.round(Number(v) * 1000) / 10);

export default function Companies() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get("status") ?? "review";
  const { data, error, loading } = useApi<Row[]>("companies", { status }, 60_000);
  const nav = useNavigate();
  return (
    <>
      <h1>Companies</h1>
      <Card>
        <div className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={status === k ? "on" : ""} onClick={() => setSp({ status: k })}>{label}</button>
          ))}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && !data.length && <div className="muted">No companies here.</div>}
        {data && data.length > 0 && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr><th className="num">Biz acct</th><th>Company</th><th>Owner</th><th className="num">Staff</th><th>Cities</th><th>Commission</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className="click" onClick={() => nav(`/companies/${c.id}`)}>
                    <td className="num mono" title="Owner's account no.">{c.owner?.account_no ?? "—"}</td>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        {c.logo_url && <img src={c.logo_url} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: "cover" }} />}
                        <div><b>{c.display_name || "—"}</b><div className="small muted">{c.legal_name}</div></div>
                      </div>
                    </td>
                    <td>{c.owner?.name || c.owner?.email || "—"}</td>
                    <td className="num">{c.activeStaff ?? 0}</td>
                    <td className="small">{(c.cities ?? []).join(", ") || "—"}</td>
                    <td>{c.commission_override == null ? <span className="muted">default</span> : `${pct(c.commission_override)}%`}</td>
                    <td><Pill s={c.status} /></td>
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
