import { useState } from "react";
import { Row, call, useApi } from "../api";
import { Card, KV, Loading, Pill, UserLink, fmtTime, money } from "../ui";

const TABS = [["review", "Waiting"], ["changes", "Changes requested"]] as const;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const mask = (s?: string) => (s ? (s.length > 4 ? "•••• " + s.replace(/\s/g, "").slice(-4) : s) : null);

function schedule(ds: Row | undefined): string | null {
  if (!ds) return null;
  const parts = DAYS.filter((d) => Array.isArray(ds[d]) && ds[d].length)
    .map((d) => `${d.slice(0, 3)} ${ds[d].map((s: Row) => `${s.start}–${s.end}`).join(", ")}`);
  return parts.length ? parts.join(" · ") : null;
}

export default function Applications() {
  const [status, setStatus] = useState<string>("review");
  const { data, error, loading, reload } = useApi<Row[]>("applications", { status }, 60_000);
  return (
    <>
      <h1>Cleaner applications</h1>
      <Card>
        <div className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={status === k ? "on" : ""} onClick={() => setStatus(k)}>
              {label}{k === status && data ? <span className="n">{data.length}</span> : null}
            </button>
          ))}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && !data.length && <div className="muted">No applications.</div>}
      </Card>
      {data?.map((a) => <Application key={a.id} a={a} onDone={reload} />)}
    </>
  );
}

function Application({ a, onDone }: { a: Row; onDone: () => void }) {
  const p: Row = a.agent_profile ?? {};
  const v: Row | null = a.idv;
  const t: Row | null = a.tax;
  const [note, setNote] = useState(a.agent_review_note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const decide = async (decision: "approve" | "changes") => {
    setBusy(true); setErr(null);
    try { await call("decideApplication", { id: a.id, decision, note }); onDone(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Card
      title={<span className="row">{p.photoUrl && <img src={p.photoUrl} alt="" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }} />}<UserLink u={a} /></span>}
      right={<span className="row">{a.agent_approved_at && <span className="pill green">was live</span>}<Pill s={a.agent_status === "review" ? "pending" : "modified"} /></span>}
    >
      <div className="grid two">
        <div>
          <div className="section-title">Profile</div>
          <KV items={[
            ["Account", a.account_no ? `#${a.account_no}` : null],
            ["Email", a.email],
            ["Phone", a.phone],
            ["Joined", fmtTime(a.created_at)],
            ["Photo", p.photoUrl ? "added" : <span className="err">missing</span>],
            ["Bio", p.bio || null],
            ["Cities", (p.serviceCities ?? []).join(", ") || null],
            ["Rates", p.rateWeekday ? `${money(p.rateWeekday)}/h weekday · ${money(p.rateWeekend)}/h weekend` : null],
            ["Schedule", schedule(p.daySchedule)],
            ["Payout", p.payoutType ? `${p.payoutType} · ${p.payoutName || "—"} · ${mask(p.payoutNumber) ?? "—"}` : null],
          ]} />
        </div>
        <div>
          <div className="section-title">ID {v && <Pill s={v.status} />}</div>
          {!v ? <div className="err small mb">Not submitted.</div> : (
            <>
              <KV items={[
                ["Document", [v.doc_type, v.doc_number].filter(Boolean).join(" · ") || null],
                ["Expiry", v.expiry],
                ["Submitted", fmtTime(v.submitted_at)],
              ]} />
              {Array.isArray(v.photos) && v.photos.length > 0 && (
                <div className="thumbs">
                  {v.photos.map((url: string, i: number) => (
                    <a key={i} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`ID photo ${i + 1}`} /></a>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="section-title" style={{ marginTop: 12 }}>Tax details</div>
          {!t ? <div className="err small">Missing.</div> : (
            <KV items={[
              ["Legal name", t.legal_name],
              ["Birth date", t.birth_date],
              ["TIN", t.tin ? `${t.tin}${t.tin_country ? ` (${t.tin_country})` : ""}` : null],
              ["Address", [t.address, t.city, t.postcode, t.country].filter(Boolean).join(", ") || null],
              ["VAT", t.vat_number || null],
            ]} />
          )}
        </div>
      </div>
      <div className="section-title">Note to cleaner</div>
      <textarea className="mb" rows={2} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Required when requesting changes" style={{ width: "100%" }} />
      {err && <div className="err mb">{err}</div>}
      <div className="row">
        <button className="btn primary" disabled={busy || !v || !t} onClick={() => decide("approve")}>Approve</button>
        <button className="btn" disabled={busy || !note.trim()} onClick={() => decide("changes")}>Request changes</button>
      </div>
    </Card>
  );
}
