import { FormEvent, useEffect, useState } from "react";
import { FileText, Pencil, Save, Send, Trash2, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, UserLink, fmtTime } from "../ui";

type Type = "notice" | "promo";
type Audience = "all" | "customers" | "cleaners";

const TYPE_LABEL: Record<string, string> = { notice: "Service notice", promo: "Promotion" };
const AUDIENCE_LABEL: Record<string, string> = { all: "Everyone", customers: "Customers", cleaners: "Cleaners" };

export default function Announcements() {
  const history = useApi<Row>("adminLog", { action: "broadcast" }, 60_000);
  const drafts = useApi<Row[]>("drafts", {}, 60_000);
  const [open, setOpen] = useState<Row | null>(null);

  const load = (d: Row) => { setOpen(d); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return (
    <>
      <h1>Announcements</h1>
      <Composer
        key={open?.id ?? "new"}
        draft={open}
        onClose={() => setOpen(null)}
        onSaved={(d) => { setOpen(d); drafts.reload(); }}
        onSent={() => { setOpen(null); history.reload(); drafts.reload(); }}
      />
      <Drafts {...drafts} openId={open?.id} onOpen={load} onDeleted={(id) => { if (open?.id === id) setOpen(null); drafts.reload(); }} />
      <History {...history} />
    </>
  );
}

function Composer({ draft, onClose, onSaved, onSent }: {
  draft: Row | null;
  onClose: () => void;
  onSaved: (d: Row) => void;
  onSent: () => void;
}) {
  const [type, setType] = useState<Type>(draft?.type ?? "notice");
  const [audience, setAudience] = useState<Audience>(draft?.audience ?? "all");
  const [inapp, setInapp] = useState(true);
  const [push, setPush] = useState(true);
  const [email, setEmail] = useState(draft?.type === "promo");
  const [title, setTitle] = useState<string>(draft?.title ?? "");
  const [body, setBody] = useState<string>(draft?.body ?? "");
  const [preview, setPreview] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = !draft || title !== draft.title || body !== draft.body || type !== draft.type || audience !== draft.audience;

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
      const r = await call<Row>("broadcast", { type, audience, inapp, push, email, title: title.trim(), body: body.trim(), draftId: draft?.id });
      const out = [inapp && `in-app ${r.inapp}`, push && `push ${r.pushed}`, email && `email ${r.emailed}`].filter(Boolean).join(" · ");
      if (!draft) { setTitle(""); setBody(""); setMsg({ ok: true, text: `Sent: ${out}.` }); }
      else alert(`Sent: ${out}.`);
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

  const saveDraft = async () => {
    setBusy(true); setMsg(null);
    try {
      const d = await call<Row>("saveDraft", { id: draft?.id, type, audience, title, body });
      onSaved(d);
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={draft ? "Draft" : "New announcement"}
      right={draft && <button className="btn" onClick={onClose} aria-label="Close draft"><X size={15} /></button>}
    >
      {draft?.promo && (
        <div className="muted small mb">From promo <b>{draft.promo.label}</b> · edit freely, nothing is sent until you press Send.</div>
      )}
      <form onSubmit={send} style={{ display: "grid", gap: 10, maxWidth: 640 }}>
        <div className="row" style={{ gap: 10 }}>
          <select value={type} onChange={(e) => setType(e.target.value as Type)} aria-label="Type">
            <option value="notice">Service notice</option>
            <option value="promo">Promotion</option>
          </select>
          <select value={audience} onChange={(e) => setAudience(e.target.value as Audience)} aria-label="Audience">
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
        </div>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn" disabled={busy || !dirty || (!title.trim() && !body.trim())} type="button" onClick={saveDraft}>
            <Save size={15} /> {draft ? "Save draft" : "Save as draft"}
          </button>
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

function Drafts({ data, error, loading, openId, onOpen, onDeleted }: {
  data: Row[] | null; error: string | null; loading: boolean;
  openId?: string; onOpen: (d: Row) => void; onDeleted: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const rows = data ?? [];
  if (data && !rows.length) return null;

  const remove = async (d: Row) => {
    if (!confirm(`Delete draft "${d.title || "Untitled"}"?`)) return;
    setBusy(true);
    try { await call("deleteDraft", { id: d.id }); onDeleted(d.id); }
    catch (e) { alert((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Card title={`Drafts (${rows.length})`}>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Created</th><th>Type</th><th>Audience</th><th>Title</th><th>Promo</th><th /></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="click" onClick={() => onOpen(d)} style={d.id === openId ? { background: "var(--surface)" } : undefined}>
                  <td className="nowrap muted small">{fmtTime(d.updated_at ?? d.created_at)}</td>
                  <td className="nowrap">{TYPE_LABEL[d.type] ?? d.type}</td>
                  <td className="nowrap">{AUDIENCE_LABEL[d.audience] ?? d.audience}</td>
                  <td className="small" style={{ maxWidth: 360 }}><FileText size={13} className="muted" style={{ verticalAlign: -2, marginRight: 6 }} />{d.title || <span className="muted">Untitled</span>}</td>
                  <td className="small muted nowrap">{d.promo?.label ?? "—"}</td>
                  <td className="num nowrap" onClick={(e) => e.stopPropagation()}>
                    <button className="iconbtn" title="Open" aria-label="Open" disabled={busy} onClick={() => onOpen(d)}><Pencil size={15} /></button>
                    <button className="iconbtn" title="Delete" aria-label="Delete" disabled={busy} onClick={() => remove(d)}><Trash2 size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
              {!rows.length && <tr><td colSpan={8} className="muted">Nothing sent yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
