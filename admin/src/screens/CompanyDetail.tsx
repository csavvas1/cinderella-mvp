import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, KV, Loading, Pill, UserLink, fmtTime } from "../ui";
import { pct } from "./Companies";

export default function CompanyDetail() {
  const { id = "" } = useParams();
  const { data: c, error, loading, reload } = useApi<Row>("companyDetail", { id });
  const [note, setNote] = useState("");
  const [rate, setRate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(action: string, params: Row) {
    setBusy(true); setErr(null);
    try { await call(action, { id, ...params }); setNote(""); setRate(null); reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (!c) return <Loading error={error} loading={loading} />;
  const rateVal = rate ?? pct(c.commission_override);
  const iban = String(c.payout?.iban ?? "");
  const reviewable = c.status === "review" || c.status === "changes_requested";

  function suspend() {
    const reason = prompt(`Suspend ${c!.display_name}? Its team stops being bookable.\n\nReason (sent to the owner):`);
    if (!reason?.trim()) return;
    run("setCompanySuspended", { suspended: true, reason });
  }

  return (
    <>
      <Link to="/companies" className="row small"><ArrowLeft size={15} /> Companies</Link>
      <div className="between mb">
        <div className="row" style={{ gap: 12 }}>
          {c.logo_url && <img src={c.logo_url} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: "cover" }} />}
          <h1 style={{ margin: 0 }}>{c.display_name || c.legal_name || "Company"}</h1>
        </div>
        <Pill s={c.status} />
      </div>

      <Card title="Details">
        <KV items={[
          ["Owner", <UserLink u={c.owner} id={c.owner_id} />],
          ["Legal name", c.legal_name || "—"],
          ["Display name", c.display_name || "—"],
          ["Registration no.", c.reg_no || "—"],
          ["VAT no.", c.vat_no || "—"],
          ["Cities", (c.cities ?? []).join(", ") || "—"],
          ["Rate card", c.rate_card?.weekday ? `€${c.rate_card.weekday}/h weekday · €${c.rate_card.weekend}/h weekend` : "—"],
          ["Payout", iban ? `${c.payout?.holder ?? ""} · ••••${iban.slice(-4)}` : "—"],
          ["Insurance", c.insurance_url ? <a href={c.insurance_url} target="_blank" rel="noreferrer">Open document</a> : "—"],
          ["Created", fmtTime(c.created_at)],
          ["Approved", c.approved_at ? fmtTime(c.approved_at) : "—"],
          ["Last note", c.review_note || "—"],
        ]} />
      </Card>

      {reviewable && (
        <Card title="Review">
          <textarea className="mb" rows={2} maxLength={600} value={note} placeholder="Note to the company (required for changes)"
            onChange={(e) => setNote(e.target.value)} style={{ width: "100%" }} />
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => run("decideCompany", { decision: "approve", note })}>Approve</button>
            <button className="btn" disabled={busy || !note.trim() || c.status !== "review"} onClick={() => run("decideCompany", { decision: "changes", note })}>Request changes</button>
          </div>
        </Card>
      )}

      <Card title="Commission override">
        <div className="small muted mb">Empty = the platform business tier applies.</div>
        <div className="row">
          <input className="pct" inputMode="decimal" value={rateVal} placeholder="12.5"
            onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))} /> %
          <button className="btn primary" disabled={busy || rate === null || rate === ""}
            onClick={() => run("setCompanyCommission", { value: Number(rate) / 100 })}>Save</button>
          <button className="btn" disabled={busy || c.commission_override == null}
            onClick={() => run("setCompanyCommission", { value: null })}>Clear</button>
        </div>
      </Card>

      <Card title="Suspension">
        {c.status === "suspended"
          ? <button className="btn" disabled={busy} onClick={() => { if (confirm(`Lift the suspension on ${c.display_name}?`)) run("setCompanySuspended", { suspended: false }); }}>Unsuspend</button>
          : <button className="btn" disabled={busy} onClick={suspend}>Suspend company</button>}
      </Card>

      {err && <div className="err">{err}</div>}
    </>
  );
}
