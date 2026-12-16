import { FormEvent, useEffect, useState } from "react";
import { FileText, Pencil, Save, Send, Trash2, X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, DateRange, Loading, UserLink, fmtTime, inRange } from "../ui";
import { AnnouncementPreview } from "../previews";

type Type = "notice" | "promo";
type Audience = string;

const TYPE_LABEL: Record<string, string> = { notice: "Service notice", promo: "Promotion" };
const AUDIENCE_LABEL: Record<string, string> = {
  all: "Everyone", customers: "Customers", cleaners: "Independent cleaners", owners: "Company owners", staff: "Company staff",
};
const GROUPS = ["all", "customers", "cleaners", "owners", "staff"];
const coName = (c?: Row) => c?.display_name || c?.legal_name || "a company";
const audLabel = (a: string, cos: Row[]) => AUDIENCE_LABEL[a] ?? (a.startsWith("company:") ? coName(cos.find((c) => c.id === a.slice(8))) : a);
function useCompanies() {
  const { data } = useApi<Row[]>("companies", { status: "all" });
  return (data ?? []).filter((c) => !c.signup && c.status !== "rejected");
}

export default function Announcements() {
  const history = useApi<Row[]>("announcements", {}, 60_000);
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
  const cos = useCompanies();
  const [inapp, setInapp] = useState(true);
  const [push, setPush] = useState(true);
  const [email, setEmail] = useState(draft?.type === "promo");
  const [title, setTitle] = useState<string>(draft?.title ?? "");
  const [body, setBody] = useState<string>(draft?.body ?? "");
  const [emailSubject, setEmailSubject] = useState<string>(draft?.email_subject ?? "");
  const [emailBody, setEmailBody] = useState<string>(draft?.email_body ?? "");
  const [preview, setPreview] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = !draft || title !== draft.title || body !== draft.body || type !== draft.type || audience !== draft.audience
    || emailSubject !== (draft.email_subject ?? "") || emailBody !== (draft.email_body ?? "");
  const mail = email ? { emailSubject: emailSubject.trim(), emailBody: emailBody.trim() } : {};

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
    if (!confirm(`Send "${title.trim()}" as ${TYPE_LABEL[type]} to ${audLabel(audience, cos)}?\n\n${parts}`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await call<Row>("broadcast", { type, audience, inapp, push, email, title: title.trim(), body: body.trim(), ...mail, draftId: draft?.id });
      const out = [inapp && `in-app ${r.inapp}`, push && `push ${r.pushed}`, email && `email ${r.emailed}`].filter(Boolean).join(" · ");
      if (!draft) { setTitle(""); setBody(""); setEmailSubject(""); setEmailBody(""); setMsg({ ok: true, text: `Sent: ${out}.` }); }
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
      const r = await call<Row>("broadcastTest", { type, audience, inapp, push, email, title: title.trim(), body: body.trim(), ...mail });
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
      const d = await call<Row>("saveDraft", { id: draft?.id, type, audience, title, body, emailSubject, emailBody });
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
          <select value={audience.startsWith("company:") ? "company" : audience} aria-label="Audience"
            onChange={(e) => setAudience(e.target.value === "company" ? (cos[0] ? `company:${cos[0].id}` : "owners") : e.target.value)}>
            {GROUPS.map((g) => <option key={g} value={g}>{AUDIENCE_LABEL[g]}</option>)}
            <option value="company" disabled={!cos.length}>One company</option>
          </select>
          {audience.startsWith("company:") && (
            <select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Company">
              {cos.map((c) => <option key={c.id} value={`company:${c.id}`}>{coName(c)}</option>)}
            </select>
          )}
        </div>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={120} required aria-label="Title" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" maxLength={2000} rows={5} required aria-label="Message" />
        <div className="row" style={{ gap: 14 }}>
          <label className="row small"><input type="checkbox" checked={inapp} onChange={(e) => setInapp(e.target.checked)} /> In-app {preview && `(${preview.inapp})`}</label>
          <label className="row small"><input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> Push {preview && `(${preview.push})`}</label>
          <label className="row small"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Email {preview && `(${preview.email})`}</label>
        </div>
        {email && (
          <div style={{ display: "grid", gap: 8, padding: 12, border: "1px solid var(--border)", borderRadius: 10, background: "#fbfaf7" }}>
            <div className="small muted" style={{ fontWeight: 600 }}>Email · leave empty to reuse the title and message</div>
            <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} placeholder={title.trim() || "Email subject"} maxLength={150} aria-label="Email subject" />
            <textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} placeholder={body.trim() || "Email body"} maxLength={4000} rows={6} aria-label="Email body" />
          </div>
        )}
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
      {(inapp || push || email) && <div className="section-title" style={{ marginTop: 18, marginBottom: 0 }}>Preview</div>}
      <AnnouncementPreview type={type} audience={audience} inapp={inapp} push={push} email={email}
        title={title} body={body} emailSubject={emailSubject} emailBody={emailBody} />
    </Card>
  );
}

function Drafts({ data, error, loading, openId, onOpen, onDeleted }: {
  data: Row[] | null; error: string | null; loading: boolean;
  openId?: string; onOpen: (d: Row) => void; onDeleted: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const cos = useCompanies();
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
                  <td className="nowrap">{audLabel(d.audience, cos)}</td>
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

const TZ = "Europe/Nicosia";
const fmtDate = (s: string) => new Date(s).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "2-digit", month: "short", year: "numeric" });
const fmtClock = (s: string) => new Date(s).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

const STATUS: Record<string, [string, string]> = {
  sent: ["Sent", "green"], failed: ["Failed", "red"], opted_out: ["Opted out", ""], no_device: ["No device", ""], no_email: ["No email", ""],
};
function Status({ s }: { s?: string | null }) {
  if (!s) return <span className="muted">—</span>;
  const [label, tone] = STATUS[s] ?? [s, ""];
  return <span className={`pill ${tone}`}>{label}</span>;
}

function History({ data, error, loading }: { data: Row[] | null; error: string | null; loading: boolean }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [audience, setAudience] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<Row | null>(null);
  const cos = useCompanies();
  const all = data ?? [];
  const needle = q.trim().toLowerCase();
  const rows = all.filter((r) => (!type || r.type === type) && (!audience || r.audience === audience || (audience === "company" && String(r.audience).startsWith("company:"))) && inRange(r.at, from, to)
    && (!needle || `${r.title} ${r.body}`.toLowerCase().includes(needle)));
  const filtered = !!(q || type || audience || from || to);

  return (
    <Card title={`History (${all.length})`}>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <>
          <div className="row mb">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or message" aria-label="Search" style={{ minWidth: 220 }} />
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
              <option value="">All types</option>
              <option value="notice">Service notice</option>
              <option value="promo">Promotion</option>
            </select>
            <select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Audience">
              <option value="">All audiences</option>
              {GROUPS.map((g) => <option key={g} value={g}>{AUDIENCE_LABEL[g]}</option>)}
              <option value="company">One company</option>
            </select>
            <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
            {filtered && <button className="btn" onClick={() => { setQ(""); setType(""); setAudience(""); setFrom(""); setTo(""); }}>Clear filters</button>}
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Time</th><th>Sent by</th><th>Type</th><th>Audience</th><th>Title</th>
                  <th className="num">Recipients</th><th className="num">Read</th><th className="num">Push</th><th className="num">Email</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="click" onClick={() => setOpen(r)}>
                    <td className="nowrap small">{fmtDate(r.at)}</td>
                    <td className="nowrap small">{fmtClock(r.at)}</td>
                    <td><UserLink u={r.admin} id={r.admin_uid} /></td>
                    <td className="nowrap">{TYPE_LABEL[r.type] ?? r.type}</td>
                    <td className="nowrap">{audLabel(r.audience, cos)}</td>
                    <td className="small" style={{ maxWidth: 320 }}>{r.title}</td>
                    <td className="num">{r.recipients ?? r.logged}</td>
                    <td className="num">{r.channels?.inapp && r.logged ? `${r.read} / ${r.logged}` : "—"}</td>
                    <td className="num">{r.channels?.push ? r.pushed : "—"}</td>
                    <td className="num">{r.channels?.email ? r.emailed : "—"}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={10} className="muted">{filtered ? "No announcements match." : "Nothing sent yet."}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {open && <AnnouncementModal a={open} cos={cos} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function AnnouncementModal({ a, cos, onClose }: { a: Row; cos: Row[]; onClose: () => void }) {
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let live = true;
    call<Row>("announcement", { id: a.id }).then((r) => { if (live) setData(r); }).catch((e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [a.id]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const ch = a.channels ?? {};
  const all: Row[] = data?.recipients ?? [];
  const needle = q.trim().toLowerCase();
  const list = all
    .filter((r) => (!role || (role === "cleaner") === !!r.user?.is_agent)
      && (!status || (status === "read" ? r.read === true : status === "unread" ? r.read === false : r.push === status || r.email === status))
      && (!needle || `${r.user?.name ?? ""} ${r.user?.email ?? ""} ${r.user?.account_no ?? ""}`.toLowerCase().includes(needle)))
    .sort((x, y) => String(x.user?.name ?? x.user?.email ?? "").localeCompare(String(y.user?.name ?? y.user?.email ?? "")));
  const unknownOutcome = all.length > 0 && all.every((r) => r.push == null && r.email == null) && (ch.push || ch.email);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="between mb">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{a.title}</div>
            <div className="muted small">
              {fmtDate(a.at)} · {fmtClock(a.at)} · {TYPE_LABEL[a.type] ?? a.type} · {audLabel(a.audience, cos)} · sent by <UserLink u={a.admin} id={a.admin_uid} />
            </div>
          </div>
          <button className="btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="small mb" style={{ whiteSpace: "pre-wrap", background: "var(--surface)", borderRadius: 8, padding: 12 }}>{a.body}</div>
        {(a.email_subject || a.email_body) && (
          <div className="small mb" style={{ background: "var(--surface)", borderRadius: 8, padding: 12 }}>
            <div className="muted" style={{ fontWeight: 600, marginBottom: 4 }}>Email · {a.email_subject ?? a.title}</div>
            <div style={{ whiteSpace: "pre-wrap" }}>{a.email_body ?? a.body}</div>
          </div>
        )}
        <div className="row small mb" style={{ gap: 16 }}>
          <span><b>{a.recipients ?? all.length}</b> recipients</span>
          {ch.inapp && <span>In-app <b>{a.read}</b> read of {a.logged}</span>}
          {ch.push && <span>Push <b>{a.pushed}</b> delivered</span>}
          {ch.email && <span>Email <b>{a.emailed}</b> sent</span>}
        </div>
        <Loading error={error} loading={!data && !error} />
        {data && (
          <>
            {unknownOutcome && <div className="muted small mb">Sent before per-recipient tracking: push and email outcome per person unknown.</div>}
            <div className="row mb">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or account no" aria-label="Search recipients" style={{ minWidth: 220 }} />
              <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
                <option value="">All roles</option>
                <option value="customer">Customers</option>
                <option value="cleaner">Cleaners</option>
              </select>
              <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
                <option value="">All statuses</option>
                {ch.inapp && <><option value="read">Read</option><option value="unread">Unread</option></>}
                {(ch.push || ch.email) && <><option value="sent">Sent</option><option value="failed">Failed</option><option value="opted_out">Opted out</option></>}
                {ch.push && <option value="no_device">No device</option>}
              </select>
              <span className="muted small">{list.length} of {all.length}</span>
            </div>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Recipient</th><th>Account</th><th>Role</th><th>In-app</th><th>Push</th><th>Email</th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.user_id}>
                      <td><UserLink u={r.user} id={r.user_id} />{r.user?.name && r.user?.email && <div className="muted small">{r.user.email}</div>}</td>
                      <td className="mono small">{r.user?.account_no ? `#${r.user.account_no}` : "—"}</td>
                      <td className="small">{r.user?.is_agent ? "Cleaner" : "Customer"}</td>
                      <td>{!r.inapp ? <span className="muted">—</span> : r.read == null ? <span className="muted">Deleted</span> : <span className={`pill ${r.read ? "green" : ""}`}>{r.read ? "Read" : "Unread"}</span>}</td>
                      <td><Status s={r.push} /></td>
                      <td><Status s={r.email} /></td>
                    </tr>
                  ))}
                  {!list.length && <tr><td colSpan={6} className="muted">{all.length ? "No recipients match." : "No recipient records."}</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
