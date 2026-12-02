import { Fragment } from "react";
import type { Row } from "./api";
import { UserLink, fmtTime, money } from "./ui";

export type Event = { title: string; detail?: string; minor?: boolean };

const hm = (t: unknown) => (t ? String(t).slice(0, 5) : "");
const when = (d: Row) => [d.date, hm(d.time)].filter(Boolean).join(" ");
const stars = (n: unknown) => `${Number(n)}★`;

function bookingChange(o: Row, n: Row, ch: string[]): Event {
  const has = (k: string) => ch.includes(k);
  if (has("status")) {
    switch (n.status) {
      case "confirmed": return { title: "Order accepted by cleaner", detail: when(n) };
      case "cancelled": return { title: `Order cancelled${n.cancelled_by ? ` by ${n.cancelled_by}` : ""}`, detail: when(n) };
      case "completed": return { title: "Cleaning completed", detail: `${when(n)} · ${money(n.total)}` };
      case "declined": return { title: "Order declined by cleaner", detail: when(n) };
      default: return { title: `Order status ${o.status ?? "?"} → ${n.status}` };
    }
  }
  const mods: string[] = [];
  if (has("date")) mods.push(`date ${o.date} → ${n.date}`);
  if (has("time")) mods.push(`time ${hm(o.time)} → ${hm(n.time)}`);
  if (has("duration_hours")) mods.push(`hours ${o.duration_hours} → ${n.duration_hours}`);
  if (has("total")) mods.push(`total ${money(o.total)} → ${money(n.total)}`);
  if (mods.length) return { title: "Order modified", detail: mods.join(" · ") };
  if (has("refund")) {
    const r: Row = n.refund ?? {};
    const t = r.status === "pending" ? "Refund requested" : r.status === "approved" ? "Refund approved" : r.status === "declined" ? "Refund declined" : "Refund updated";
    return { title: t, detail: [r.reason, r.note, r.agentResponse].filter(Boolean).join(" · ") };
  }
  if (has("rating") || has("review_text")) return { title: n.rating ? `Rated cleaner ${stars(n.rating)}` : "Review updated", detail: n.review_text || undefined };
  if (has("tip")) return { title: `Tip ${money(n.tip)}` };
  if (has("dismissed_by_customer")) return { title: "Hid order from list", minor: true };
  return { title: "Order updated", detail: ch.join(", "), minor: true };
}

function jobChange(o: Row, n: Row, ch: string[]): Event {
  const has = (k: string) => ch.includes(k);
  if (has("status")) {
    switch (n.status) {
      case "approved": return { title: "Cleaner accepted the job", detail: when(n) };
      case "declined": return { title: "Cleaner declined the job", detail: n.response || when(n) };
      case "cancelled": return { title: n.cleaner_cancelled_at ? "Cleaner cancelled the job" : "Job cancelled", detail: when(n) };
      case "completed": return { title: "Cleaner marked job done", detail: when(n) };
      default: return { title: `Job status ${o.status ?? "?"} → ${n.status}` };
    }
  }
  if (has("date") || has("time")) return { title: "Job rescheduled", detail: `${when(o)} → ${when(n)}${n.modified_note ? ` · "${n.modified_note}"` : ""}` };
  if (has("agent_rating_of_customer")) return { title: `Cleaner rated customer ${stars(n.agent_rating_of_customer)}`, detail: n.agent_rating_note || undefined };
  if (has("seen_by_agent")) return { title: "Cleaner opened the request", minor: true };
  if (has("before_photos") || has("after_photos")) return { title: "Cleaner uploaded photos" };
  return { title: "Job updated", detail: ch.join(", "), minor: true };
}

function userChange(o: Row, n: Row, ch: string[]): Event {
  const has = (k: string) => ch.includes(k);
  if (has("email_verified") && n.email_verified) return { title: "Verified email" };
  if (has("email_verify_sent_at")) return { title: "Verification email sent", minor: true };
  if (has("is_agent")) return { title: n.is_agent ? "Turned on cleaner mode" : "Turned off cleaner mode" };
  if (has("customer_rating")) return { title: `New rating received · now ${stars(n.customer_rating)} (${n.customer_reviews_count})` };
  if (has("subscription_status") || has("pro")) return { title: "Subscription changed", detail: [n.subscription_status, n.pro != null && (n.pro ? "Pro on" : "Pro off")].filter(Boolean).join(" · ") };
  if (has("agent_profile")) return { title: "Edited cleaner profile", minor: true };
  if (has("favourites")) return { title: "Updated favourite cleaners", minor: true };
  if (has("phone")) return { title: "Changed phone", detail: `${o.phone ?? "—"} → ${n.phone ?? "—"}` };
  if (has("email")) return { title: "Changed email", detail: `${o.email ?? "—"} → ${n.email ?? "—"}` };
  if (has("name")) return { title: "Changed name", detail: `${o.name ?? "—"} → ${n.name ?? "—"}` };
  const visible = ch.filter((c) => !["updated_at", "email_verify_token", "supply_warning_ack_version", "stripe_customer_id", "stripe_subscription_id"].includes(c));
  return { title: "Profile updated", detail: visible.join(", ") || undefined, minor: true };
}

export function describe(r: Row): Event | null {
  const n: Row = r.new_data ?? {}, o: Row = r.old_data ?? {};
  const ch: string[] = (r.changed ?? []).filter((c: string) => c !== "updated_at");
  const created = r.action === "created";
  switch (r.entity_type) {
    case "session": return { title: "Signed in" };
    case "booking":
      return created
        ? { title: "Placed order", detail: [n.address_nickname || n.address, when(n), n.duration_hours && `${n.duration_hours} h`, money(n.total)].filter(Boolean).join(" · ") }
        : bookingChange(o, n, ch);
    case "job":
      return created ? { title: "Job sent to cleaner", detail: [n.customer_name, when(n)].filter(Boolean).join(" · ") } : jobChange(o, n, ch);
    case "user": return created ? { title: "Account created" } : userChange(o, n, ch);
    case "notification":
      if (!created) return null;
      return { title: `Notification to ${n.audience ?? "user"}`, detail: [n.title, n.body].filter(Boolean).join(" — "), minor: true };
    case "address": return created ? { title: "Added property", detail: n.nickname || n.address } : { title: "Edited property", detail: n.nickname || n.address, minor: true };
    case "property_member": return { title: created ? "Joined shared property" : "Shared property access changed", detail: n.role };
    case "external_booking": return { title: `Imported ${n.platform ?? "channel"} booking`, detail: [n.guest, n.check_in && `${n.check_in} → ${n.check_out}`].filter(Boolean).join(" · "), minor: true };
    case "review": return { title: `Wrote review ${stars(n.rating)}`, detail: n.text || undefined };
    case "webauthn_credential": return created ? { title: "Set up Face ID / passkey", detail: n.device_label } : null;
    case "identity_verification": return created ? { title: "Submitted ID", detail: n.doc_type } : { title: `ID ${n.status ?? "updated"}` };
    default: return { title: `${r.entity_type} ${r.action}`, minor: true };
  }
}

export function parseUA(ua?: string | null): string {
  if (!ua) return "";
  if (/^(node|deno|curl|python|supabase)/i.test(ua)) return "Script / API";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Windows/.test(ua) ? "Windows" : /Macintosh|Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const br = /EdgiOS|Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari" : /AppleWebKit/.test(ua) ? "App" : "";
  return [os, br].filter(Boolean).join(" · ") || ua.slice(0, 40);
}

export function place(geo: Record<string, Row> | undefined, ip: unknown): string {
  const g = ip ? geo?.[String(ip)] : null;
  return g ? [g.city, g.country].filter(Boolean).join(", ") : "";
}

type Item = { at: string; ev: Event; actor?: Row | null; actorUid?: string | null; ip?: string | null; ua?: string | null };

// Order life trail: audit rows of the booking + its job, plus notifications sent about it.
export function Trail({ audit, notifications = [], geo, roles, showMinor = false }: {
  audit: Row[]; notifications?: Row[]; geo?: Record<string, Row>; roles?: Record<string, string>; showMinor?: boolean;
}) {
  const items: Item[] = [];
  for (const r of audit) {
    const ev = describe(r);
    if (ev && (showMinor || !ev.minor)) items.push({ at: r.at, ev, actor: r.actor, actorUid: r.actor_uid, ip: r.ip, ua: r.user_agent });
  }
  if (showMinor) {
    for (const n of notifications) items.push({ at: n.created_at, ev: { title: `Notification to ${n.audience ?? "user"}`, detail: n.title } });
  }
  items.sort((a, b) => a.at.localeCompare(b.at));
  if (!items.length) return <div className="muted small">No recorded events.</div>;
  return (
    <ol className="trail">
      {items.map((it, i) => {
        const role = it.actorUid ? roles?.[it.actorUid] : undefined;
        const device = parseUA(it.ua), loc = place(geo, it.ip);
        return (
          <li key={i}>
            <span className="when">{fmtTime(it.at)}</span>
            <div>
              <b>{it.ev.title}</b>
              {it.ev.detail && <span className="muted"> · {it.ev.detail}</span>}
              <div className="muted small">
                {it.actorUid ? <>by <UserLink u={it.actor} id={it.actorUid} />{role && ` (${role})`}</> : "system"}
                {[device, loc].filter(Boolean).map((s) => <Fragment key={s}> · {s}</Fragment>)}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
