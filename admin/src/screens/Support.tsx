import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, Loading, UserLink, fmtTime } from "../ui";

const TABS = [["awaiting", "Awaiting reply"], ["resolved", "Resolved"], ["", "All"]] as const;

function StatusPill({ r }: { r: Row }) {
  if (r.resolved_at) return <span className="pill green">resolved</span>;
  if (r.awaiting) return <span className="pill amber">awaiting</span>;
  return <span className="pill teal">replied</span>;
}

const snip = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 3) + "…" : s);

export default function Support() {
  const [sp, setSp] = useSearchParams();
  const [status, setStatus] = useState("awaiting");
  const openUser = sp.get("u");
  const { data, error, loading, reload } = useApi<Row>("support", { status: status || undefined }, 20_000);
  const rows: Row[] = data?.rows ?? [];

  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(sp);
    if (id) next.set("u", id); else next.delete("u");
    setSp(next, { replace: true });
  };

  return (
    <>
      <h1>Support</h1>
      <Card>
        <div className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={status === k ? "on" : ""} onClick={() => setStatus(k)}>
              {label}{k === "awaiting" && data ? <span className="n">{data.awaiting}</span> : null}
            </button>
          ))}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr><th>User</th><th>Last message</th><th className="num">Unread</th><th className="num">Messages</th><th>When</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((r: Row) => (
                  <tr key={r.user_id} className="click" onClick={() => setOpen(r.user_id)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <UserLink u={r.user} id={r.user_id} />
                      {r.priority && <span className="pill amber" style={{ marginLeft: 6 }}>priority</span>}
                    </td>
                    <td className="small" style={{ maxWidth: 380 }}>
                      {r.last?.from_admin && <span className="muted">You: </span>}{snip(r.last?.body ?? "")}
                    </td>
                    <td className="num">{r.unread > 0 ? <span className="pill red">{r.unread}</span> : <span className="muted">0</span>}</td>
                    <td className="num">{r.total}</td>
                    <td className="nowrap muted small">{fmtTime(r.last?.created_at)}</td>
                    <td><StatusPill r={r} /></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={6} className="muted">No conversations.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {openUser && <ThreadModal userId={openUser} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}

function ThreadModal({ userId, onClose, onChanged }: { userId: string; onClose: () => void; onChanged: () => void }) {
  const { data, error, loading, reload } = useApi<Row>("supportThread", { userId }, 15_000);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const msgs: Row[] = data?.messages ?? [];
  const thread: Row | null = data?.thread ?? null;
  const users: Row = data?.users ?? {};
  const user: Row | null = data?.user ?? null;
  const nameOf = (uid?: string | null) => (uid && (users[uid]?.name || users[uid]?.email)) || "Admin";

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  // Opening the thread marks the user's messages read server-side; refresh counts.
  useEffect(() => { if (data) onChanged(); }, [data?.messages?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs.length]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); reload(); onChanged(); return true; }
    catch (e) { setErr((e as Error).message); return false; }
    finally { setBusy(false); }
  };

  const send = async () => {
    const t = body.trim();
    if (!t || busy) return;
    if (await run(() => call("supportReply", { userId, body: t }))) setBody("");
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="between mb">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Support conversation</div>
            <div className="small"><UserLink u={user} id={userId} /></div>
          </div>
          <div className="row">
            {thread?.resolved_at ? <span className="pill green">resolved</span> : null}
            <button className="btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
          </div>
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && (
          <>
            {!msgs.length && <div className="muted mb">No messages yet.</div>}
            {msgs.length > 0 && (
              <ul className="tx tall mb" ref={listRef}>
                {msgs.map((m: Row) => (
                  <li key={m.id} className={m.from_admin ? "is-admin" : ""}>
                    <div className="tx__meta">
                      <b>{m.from_admin ? `Support (${nameOf(m.author_id)})` : user?.name || user?.email || "User"}</b> · {fmtTime(m.created_at)}
                      {m.from_admin && <span> · {m.read ? "seen" : "not seen yet"}</span>}
                    </div>
                    <div className="tx__body">{m.body}</div>
                  </li>
                ))}
              </ul>
            )}
            <textarea className="mb" rows={3} maxLength={2000} value={body} autoFocus
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }}
              placeholder="Write a reply… (Ctrl+Enter to send). The user gets a push notification." style={{ width: "100%" }} />
            {thread?.resolved_at && (
              <div className="muted small mb">Resolved {fmtTime(thread.resolved_at)} by {nameOf(thread.resolved_by)}</div>
            )}
            {err && <div className="err mb">{err}</div>}
            <div className="row">
              <button className="btn primary" disabled={busy || !body.trim()} onClick={send}>Send reply</button>
              {thread?.resolved_at ? (
                <button className="btn" disabled={busy} onClick={() => run(() => call("supportResolve", { userId, resolved: false }))}>Reopen</button>
              ) : (
                <button className="btn" disabled={busy || !msgs.length} onClick={() => run(() => call("supportResolve", { userId, resolved: true }))}>Mark resolved</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
