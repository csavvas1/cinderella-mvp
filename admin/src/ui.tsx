import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import type { Row } from "./api";

const TZ = "Europe/Nicosia";

export function fmtTime(s?: string | null): string {
  if (!s) return "—";
  return new Date(s).toLocaleString("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function fmtDay(d?: string | null, t?: string | null): string {
  if (!d) return "—";
  const day = new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  return t ? `${day} · ${t}` : day;
}

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
export function dayOf(s?: string | null): string {
  if (!s) return "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : dayFmt.format(new Date(s));
}
export const inRange = (s: string | null | undefined, from: string, to: string) => {
  if (!from && !to) return true;
  const d = dayOf(s);
  return !!d && (!from || d >= from) && (!to || d <= to);
};

export function DateRange({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  return (
    <>
      <label className="row small muted">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="row small muted">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
    </>
  );
}

export const uniq = (vals: unknown[]): string[] => [...new Set(vals.filter((v): v is string => typeof v === "string" && v !== ""))].sort();

export function money(n: unknown): string {
  if (n == null || n === "") return "—";
  return `€${Number(n).toFixed(2)}`;
}

const TONE: Record<string, string> = {
  confirmed: "green", approved: "green", verified: "green", upcoming: "green",
  awaiting: "amber", pending: "amber", submitted: "amber", review: "amber",
  completed: "teal",
  cancelled: "red", declined: "red", rejected: "red", suspended: "red",
  modified: "purple", changes_requested: "purple",
};

export function Pill({ s }: { s?: string | null }) {
  if (!s) return <span className="muted">—</span>;
  return <span className={`pill ${TONE[s] ?? ""}`}>{s}</span>;
}

export function Card({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {(title || right) && <div className="between mb"><h2 style={{ margin: 0 }}>{title}</h2>{right}</div>}
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, to, hot }: { label: string; value: ReactNode; sub?: ReactNode; to?: string; hot?: boolean }) {
  const body = (
    <>
      <div className="label">{label}{to && <ChevronRight size={14} className="go" />}</div>
      <div className="value">{value}</div>
      {sub != null && <div className="sub">{sub}</div>}
    </>
  );
  const cls = `card stat${hot ? " hot" : ""}`;
  return to ? <Link to={to} className={`${cls} click`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.filter(([, v]) => v !== undefined).map(([k, v]) => (
        <FragmentKV key={k} k={k} v={v} />
      ))}
    </dl>
  );
}
function FragmentKV({ k, v }: { k: string; v: ReactNode }) {
  return <><dt>{k}</dt><dd>{v === null || v === "" ? <span className="muted">—</span> : v}</dd></>;
}

export function UserLink({ u, id }: { u?: Row | null; id?: string | null }) {
  const uid = u?.id ?? id;
  if (!uid) return <span className="muted">—</span>;
  return <Link to={`/users/${uid}`} onClick={(e) => e.stopPropagation()}>{u?.name || u?.email || uid.slice(0, 8)}</Link>;
}

export function Loading({ error, loading }: { error: string | null; loading: boolean }) {
  if (error) return <div className="err">Error: {error}</div>;
  if (loading) return <div className="loading">Loading…</div>;
  return null;
}

export function Json({ value, label = "Raw JSON" }: { value: unknown; label?: string }) {
  return (
    <details>
      <summary>{label}</summary>
      <pre className="json">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

// ---------------------------------------------------------------- audit
const ENTITY: Record<string, string> = {
  booking: "Booking", job: "Job", notification: "Notification", user: "User", address: "Property",
  property_member: "Property member", review: "Review", external_booking: "External booking",
  webauthn_credential: "Passkey", identity_verification: "ID verification", message: "Message", message_thread: "Chat",
};

function short(v: unknown): string {
  if (v === null || v === undefined) return "∅";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 60 ? s.slice(0, 57) + "…" : s;
}

function summary(r: Row): string {
  const d: Row = r.new_data ?? r.old_data ?? {};
  switch (r.entity_type) {
    case "booking": return [d.address_nickname || d.address, d.date && `${d.date} ${d.time ?? ""}`, d.total != null && money(d.total), d.status].filter(Boolean).join(" · ");
    case "job": return [d.customer_name, d.date && `${d.date} ${d.time ?? ""}`, d.status].filter(Boolean).join(" · ");
    case "notification": return [d.audience && `to ${d.audience}`, d.title, d.body].filter(Boolean).join(" · ");
    case "user": return d.email ?? "";
    case "address": return d.nickname || d.address || "";
    case "review": return `${d.rating ?? ""}★ ${d.text ?? ""}`;
    case "external_booking": return [d.platform, d.guest, d.check_in && `${d.check_in} → ${d.check_out}`].filter(Boolean).join(" · ");
    case "property_member": return d.role ?? "";
    default: return "";
  }
}

export function entityLink(r: Row): string | null {
  const d: Row = r.new_data ?? r.old_data ?? {};
  switch (r.entity_type) {
    case "booking": return `/bookings/${r.entity_id}`;
    case "job": return d.booking_id ? `/bookings/${d.booking_id}` : null;
    case "notification": return d.booking_id ? `/bookings/${d.booking_id}` : d.user_id ? `/users/${d.user_id}` : null;
    case "user": return `/users/${r.entity_id}`;
    case "address": case "external_booking": case "property_member": case "webauthn_credential": case "identity_verification":
      return d.user_id ? `/users/${d.user_id}` : null;
    case "review": return d.author_id ? `/users/${d.author_id}` : null;
    default: return null;
  }
}

export function AuditList({ rows, compact = false }: { rows: Row[]; compact?: boolean }) {
  if (!rows.length) return <div className="muted">No activity.</div>;
  return (
    <ul className="audit">
      {rows.map((r) => {
        const link = entityLink(r);
        const label = `${ENTITY[r.entity_type] ?? r.entity_type} ${r.action}`;
        const changed: string[] = (r.changed ?? []).filter((c: string) => c !== "updated_at");
        const sum = summary(r);
        return (
          <li key={r.id}>
            <div className="head">
              <span className="when">{fmtTime(r.at)}</span>
              <span className="what">{link ? <Link to={link}>{label}</Link> : label}</span>
              <span className="muted small">by {r.actor ? <UserLink u={r.actor} /> : r.actor_uid ? r.actor_uid.slice(0, 8) : "system"}</span>
            </div>
            {r.action === "created" && sum && <div className="changes">{sum}</div>}
            {r.action === "updated" && changed.length > 0 && (
              <div className="changes">
                {changed.slice(0, compact ? 3 : 20).map((c) => (
                  <div key={c}><b>{c}</b>: {short(r.old_data?.[c])} → {short(r.new_data?.[c])}</div>
                ))}
                {compact && changed.length > 3 && <div>+{changed.length - 3} more</div>}
                {compact && sum && <div>{sum}</div>}
              </div>
            )}
            {!compact && (
              <details>
                <summary>Raw</summary>
                <pre className="json">{JSON.stringify(r.action === "updated"
                  ? Object.fromEntries(changed.map((c) => [c, { old: r.old_data?.[c], new: r.new_data?.[c] }]))
                  : r.new_data, null, 2)}</pre>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(0, Math.ceil(total / pageSize) - 1);
  return (
    <div className="pager">
      <span className="muted small">{total ? `${page * pageSize + 1}–${Math.min(total, (page + 1) * pageSize)} of ${total}` : "0 results"}</span>
      <button className="btn" disabled={page <= 0} onClick={() => onPage(page - 1)}>Prev</button>
      <button className="btn" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}
