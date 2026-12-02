import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { Row, useApi } from "../api";
import { AuditList, Card, Loading, Pager } from "../ui";

const TYPES = ["", "booking", "job", "notification", "user", "address", "property_member", "review", "external_booking", "identity_verification", "webauthn_credential", "message", "message_thread"];
const PAGE = 100;

function nextDay(d: string): string {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

export default function Activity() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const actor = sp.get("actor") ?? undefined;
  const entityId = sp.get("entity") ?? undefined;
  const [entityType, setEntityType] = useState("");
  const [op, setOp] = useState("");
  const [hideNoise, setHideNoise] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [entityType, op, hideNoise, from, to, actor, entityId]);

  const { data, error, loading, reload } = useApi<Row>("audit", {
    entityType: entityType || undefined, op: op || undefined, hideNoise, actor, entityId,
    from: from || undefined, to: to ? nextDay(to) : undefined, page, pageSize: PAGE,
  });

  return (
    <>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>Activity</h1>
        <button className="btn" onClick={reload} disabled={loading}><RefreshCw size={15} /> Refresh</button>
      </div>
      <Card>
        <div className="row mb">
          <select value={entityType} onChange={(e) => setEntityType(e.target.value)}>
            {TYPES.map((t) => <option key={t} value={t}>{t || "All entities"}</option>)}
          </select>
          <select value={op} onChange={(e) => setOp(e.target.value)}>
            <option value="">Created + updated</option>
            <option value="created">Created</option>
            <option value="updated">Updated</option>
          </select>
          <label className="row small muted">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="row small muted">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="chk small"><input type="checkbox" checked={hideNoise} onChange={(e) => setHideNoise(e.target.checked)} /> Hide noise (passkey use, notification read)</label>
          {(actor || entityId) && <button className="btn" onClick={() => nav("/activity")}>Clear {actor ? "user" : "entity"} filter</button>}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <>
            <AuditList rows={data.rows} />
            <Pager page={page} pageSize={PAGE} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
