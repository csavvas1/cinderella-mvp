import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, DateRange, Loading, UserLink, fmtTime, inRange } from "../ui";

const TABS = [["open", "Open"], ["actioned", "Actioned"], ["dismissed", "Dismissed"], ["", "All"]] as const;

const REASON: Record<string, string> = {
  harassment: "Harassment or abuse",
  inappropriate: "Inappropriate content",
  scam: "Scam or fraud",
  off_platform: "Off-platform payment / contact",
  spam: "Spam",
  other: "Other",
};

const STATUS_TONE: Record<string, string> = { open: "amber", actioned: "green", dismissed: "" };

function StatusPill({ s }: { s: string }) {
  return <span className={`pill ${STATUS_TONE[s] ?? ""}`}>{s}</span>;
}

export default function Reports() {
  const [sp, setSp] = useSearchParams();
  const [status, setStatus] = useState("open");
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const openId = sp.get("id");
  const { data, error, loading, reload } = useApi<Row>("reports", { status: status || undefined }, 60_000);
  const rows: Row[] = (data?.rows ?? []).filter((r: Row) => (!reason || r.reason === reason) && inRange(r.created_at, from, to));

  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(sp);
    if (id) next.set("id", id); else next.delete("id");
    setSp(next, { replace: true });
  };

  return (
    <>
      <h1>Chat reports</h1>
      <Card>
        <div className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={status === k ? "on" : ""} onClick={() => setStatus(k)}>
              {label}{k === "open" && data ? <span className="n">{data.open}</span> : null}
            </button>
          ))}
        </div>
        <div className="row mb">
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">All reasons</option>
            {Object.entries(REASON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
          {(reason || from || to) && <button className="btn" onClick={() => { setReason(""); setFrom(""); setTo(""); }}>Clear filters</button>}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr><th>Filed</th><th>Reason</th><th>Reported</th><th className="num">Reporters</th><th>By</th><th>Details</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((r: Row) => (
                  <tr key={r.id} className="click" onClick={() => setOpen(r.id)}>
                    <td className="nowrap muted small">{fmtTime(r.created_at)}</td>
                    <td className="nowrap">{REASON[r.reason] ?? r.reason}</td>
                    <td><UserLink u={r.reported} id={r.reported_id} /></td>
                    <td className="num">{r.reportersAgainst > 1 ? <span className="pill red">{r.reportersAgainst}</span> : r.reportersAgainst}</td>
                    <td><UserLink u={r.reporter} id={r.reporter_id} /></td>
                    <td className="small" style={{ maxWidth: 320 }}>{r.details ? (r.details.length > 90 ? r.details.slice(0, 87) + "…" : r.details) : <span className="muted">—</span>}</td>
                    <td><StatusPill s={r.status} /></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={7} className="muted">No reports.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {openId && <ReportModal id={openId} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}

function ReportModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data, error, loading, reload } = useApi<Row>("report", { id });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { setNote(data?.report?.admin_note ?? ""); }, [data?.report?.id, data?.report?.admin_note]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const resolve = async (status: "actioned" | "dismissed" | "open") => {
    setBusy(true); setErr(null);
    try {
      await call("resolveReport", { id, status, note });
      reload(); onChanged();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const r: Row | undefined = data?.report;
  const users: Row = data?.users ?? {};
  const msgs: Row[] = data?.messages ?? [];
  const history: Row[] = data?.history ?? [];
  const nameOf = (uid: string) => users[uid]?.name || users[uid]?.email || uid.slice(0, 8);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="between mb">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{r ? REASON[r.reason] ?? r.reason : "Report"}</div>
            {r && <div className="muted small">Filed {fmtTime(r.created_at)} · <span className="mono">#{r.id.slice(0, 8)}</span></div>}
          </div>
          <div className="row">
            {r && <StatusPill s={r.status} />}
            <button className="btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
          </div>
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && !r && <div className="muted">Report not found.</div>}
        {r && (
          <>
            <div className="grid two">
              <div>
                <div className="section-title">Reported</div>
                <UserLink u={users[r.reported_id]} id={r.reported_id} />
                <div className="section-title" style={{ marginTop: 12 }}>Reported by</div>
                <UserLink u={users[r.reporter_id]} id={r.reporter_id} />
              </div>
              <div>
                <div className="section-title">Reporter's details</div>
                <div style={{ whiteSpace: "pre-wrap" }}>{r.details || <span className="muted">No details given.</span>}</div>
              </div>
            </div>

            <div className="section-title">Conversation{msgs.length ? ` (last ${msgs.length} messages)` : ""}</div>
            {!r.thread_id && <div className="muted mb">Not linked to a chat.</div>}
            {r.thread_id && !msgs.length && <div className="muted mb">No messages in this chat.</div>}
            {msgs.length > 0 && (
              <ul className="tx mb">
                {msgs.map((m: Row) => (
                  <li key={m.id} className={m.from_user_id === r.reported_id ? "is-reported" : ""}>
                    <div className="tx__meta"><b>{nameOf(m.from_user_id)}</b> · {fmtTime(m.created_at)}</div>
                    <div className="tx__body">{m.body}</div>
                  </li>
                ))}
              </ul>
            )}

            {history.length > 0 && (
              <>
                <div className="section-title">Other reports against this user ({history.length})</div>
                <ul className="audit mb">
                  {history.map((h: Row) => (
                    <li key={h.id}>
                      <div className="head">
                        <span className="when">{fmtTime(h.created_at)}</span>
                        <span className="what">{REASON[h.reason] ?? h.reason}</span>
                        <span className="muted small">by {nameOf(h.reporter_id)}</span>
                        <StatusPill s={h.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <div className="section-title">Admin note</div>
            <textarea className="mb" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="What was done (warning sent, account suspended, no breach found…)" style={{ width: "100%" }} />
            {r.resolved_at && (
              <div className="muted small mb">
                {r.status === "actioned" ? "Actioned" : "Dismissed"} {fmtTime(r.resolved_at)} by {r.resolved_by ? nameOf(r.resolved_by) : "admin"}
              </div>
            )}
            {err && <div className="err mb">{err}</div>}
            <div className="row">
              {r.status === "open" ? (
                <>
                  <button className="btn primary" disabled={busy} onClick={() => resolve("actioned")}>Mark actioned</button>
                  <button className="btn" disabled={busy} onClick={() => resolve("dismissed")}>Dismiss</button>
                </>
              ) : (
                <>
                  <button className="btn" disabled={busy} onClick={() => resolve(r.status)}>Save note</button>
                  <button className="btn" disabled={busy} onClick={() => resolve("open")}>Reopen</button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
