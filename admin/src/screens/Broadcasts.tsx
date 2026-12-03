import { FormEvent, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, UserLink, fmtTime } from "../ui";

const TYPE_LABEL: Record<string, string> = { notice: "Service notice", promo: "Promotion" };
const AUDIENCE_LABEL: Record<string, string> = { all: "Everyone", customers: "Customers", cleaners: "Cleaners" };

export default function Broadcasts() {
  const history = useApi<Row>("adminLog", { action: "broadcast" }, 60_000);
  return (
    <>
      <h1>Broadcasts</h1>
      <Composer onSent={history.reload} />
      <History {...history} />
    </>
  );
}

function Composer({ onSent }: { onSent: () => void }) {
  const [type, setType] = useState<"notice" | "promo">("notice");
  const [audience, setAudience] = useState<"all" | "customers" | "cleaners">("all");
  const [inapp, setInapp] = useState(true);
  const [push, setPush] = useState(true);
  const [email, setEmail] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    setPreview(null);
    call<Row>("broadcastPreview", { type, audience, inapp, push, email })
      .then((r) => { if (live) setPreview(r); })
      .catch((e) => { if (live) setMsg({ ok: false, text: (e as Error).message }); });
    return () => { live = false; };
  }, [type, audience, inapp, push, email]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!preview) return;
    const parts = [inapp && `${preview.inapp} in-app`, push && `${preview.push} push`, email && `${preview.email} email`].filter(Boolean).join(", ");
    if (!confirm(`Send "${title.trim()}" as ${TYPE_LABEL[type]} to ${AUDIENCE_LABEL[audience]}?\n\n${parts}`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await call<Row>("broadcast", { type, audience, inapp, push, email, title: title.trim(), body: body.trim() });
      const out = [inapp && `in-app ${r.inapp}`, push && `push ${r.pushed}`, email && `email ${r.emailed}`].filter(Boolean).join(" · ");
      setMsg({ ok: true, text: `Sent: ${out}.` });
      setTitle(""); setBody("");
      onSent();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    if (!title.trim() || !body.trim()) { setMsg({ ok: false, text: "Title and message are required." }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await call<Row>("broadcastTest", { type, audience, inapp, push, email, title: title.trim(), body: body.trim() });
      const out = [inapp && `in-app ${r.inapp}`, push && `push ${r.pushed}`, email && `email ${r.emailed}`].filter(Boolean).join(" · ");
      setMsg({ ok: true, text: `Test sent to you: ${out}.` });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="New broadcast">
      <form onSubmit={send} style={{ display: "grid", gap: 10, maxWidth: 640 }}>
        <div className="row" style={{ gap: 10 }}>
          <select value={type} onChange={(e) => setType(e.target.value as "notice" | "promo")} aria-label="Type">
            <option value="notice">Service notice</option>
            <option value="promo">Promotion</option>
          </select>
          <select value={audience} onChange={(e) => setAudience(e.target.value as "all" | "customers" | "cleaners")} aria-label="Audience">
            <option value="all">Everyone</option>
            <option value="customers">Customers</option>
            <option value="cleaners">Cleaners</option>
          </select>
        </div>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={120} required aria-label="Title" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" maxLength={2000} rows={5} required aria-label="Message" />
        <div className="row" style={{ gap: 14 }}>
          <label className="row small"><input type="checkbox" checked={inapp} onChange={(e) => setInapp(e.target.checked)} /> In-app {preview && `(${preview.inapp})`}</label>
          <label className="row small"><input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> Push {preview && `(${preview.push})`}</label>
          <label className="row small"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Email {preview && `(${preview.email})`}</label>
          <button className="btn" disabled={busy || (!inapp && !push && !email)} type="button" onClick={sendTest} style={{ marginLeft: "auto" }}>Send test to me</button>
          <button className="btn primary" disabled={busy || !preview || (!inapp && !push && !email)} type="submit">
            <Send size={15} /> Send
          </button>
        </div>
      </form>
      {msg && <div className={`small ${msg.ok ? "okmsg" : "err"}`} style={{ marginTop: 8 }}>{msg.text}</div>}
    </Card>
  );
}

function History({ data, error, loading }: { data: Row | null; error: string | null; loading: boolean }) {
  const rows: Row[] = (data?.rows ?? []).filter((r: Row) => r.action === "broadcast");
  return (
    <Card title="Sent">
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>When</th><th>Admin</th><th>Type</th><th>Audience</th><th>Title</th><th className="num">In-app</th><th className="num">Push</th><th className="num">Email</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const d = r.detail ?? {};
                return (
                  <tr key={r.id}>
                    <td className="nowrap muted small">{fmtTime(r.at)}</td>
                    <td><UserLink u={r.admin} id={r.admin_uid} /></td>
                    <td className="nowrap">{TYPE_LABEL[d.type] ?? d.type}</td>
                    <td className="nowrap">{AUDIENCE_LABEL[d.audience] ?? d.audience}</td>
                    <td className="small" style={{ maxWidth: 360 }} title={d.body}>{d.title}</td>
                    <td className="num">{d.channels?.inapp ? d.recipients : "—"}</td>
                    <td className="num">{d.channels?.push ? d.pushed : "—"}</td>
                    <td className="num">{d.channels?.email ? d.emailed : "—"}</td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td colSpan={8} className="muted">No broadcasts yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
