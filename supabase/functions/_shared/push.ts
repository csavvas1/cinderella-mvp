// Shared Web Push + service-alert delivery.
//
// "Locked" kinds are service messages needed to perform the contract (job
// requests, booking changes, company decisions). They ignore the user's
// push_notifications toggle, and fall back to email when no push got through.
// Promos/chat stay preference-based.
import webpush from "npm:web-push@3.6.7";
import type { createClient } from "jsr:@supabase/supabase-js@2";
import { sendEmail, SITE_URL, type EmailPayload } from "./email.ts";

type Admin = ReturnType<typeof createClient>;
export type Audience = "agent" | "customer" | "business";

const AGENT_LOCKED = new Set(["booking_new", "booking_modified", "booking_cancelled", "booking_reminder", "request_expired"]);
const CUSTOMER_LOCKED = new Set([
  "booking_new", "booking_accepted", "booking_declined", "booking_cancelled", "booking_modified",
  "booking_expired", "booking_reminder", "job_completed", "refund_resolved",
]);
const COMPANY_LOCKED = new Set(["company_approved", "company_changes", "company_suspended", "company_unsuspended"]);
// Always emailed, even when the push went through.
const ALWAYS_EMAIL = new Set(["company_approved", "company_changes", "company_suspended"]);

export function isLockedKind(audience: Audience, kind: string): boolean {
  if (COMPANY_LOCKED.has(kind)) return true;
  if (audience === "business") return AGENT_LOCKED.has(kind);
  return audience === "agent" ? AGENT_LOCKED.has(kind) : CUSTOMER_LOCKED.has(kind);
}

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE") ?? "";
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@cinderella.cy", VAPID_PUBLIC, VAPID_PRIVATE);
}

// Push to every saved subscription; returns how many endpoints accepted it.
export async function pushToUser(admin: Admin, userId: string, title: string, body: string, url = "/", checkPref = true): Promise<number> {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return 0;
  if (checkPref) {
    const { data: pref } = await admin.from("users").select("push_notifications").eq("id", userId).maybeSingle();
    if (pref && (pref as { push_notifications?: boolean }).push_notifications === false) return 0;
  }
  const { data: subs } = await admin.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", userId);
  if (!subs?.length) return 0;
  const payload = JSON.stringify({ title, body, url, tag: `${userId}-${Date.now()}` });
  const stale: string[] = [];
  let sent = 0;
  await Promise.all((subs as { endpoint: string; p256dh: string; auth: string }[]).map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) stale.push(s.endpoint); }
  }));
  if (stale.length) await admin.from("push_subscriptions").delete().in("endpoint", stale);
  return sent;
}

// Service email. Test accounts (users.is_test) and EMAIL_DRY_RUN=1 only log.
export async function serviceEmail(admin: Admin, userId: string, subject: string, p: EmailPayload): Promise<"sent" | "dry_run" | "no_email" | "failed"> {
  const { data: u } = await admin.from("users").select("email, name, is_test").eq("id", userId).maybeSingle();
  const row = u as { email?: string; name?: string; is_test?: boolean } | null;
  let to = row?.email ?? "";
  if (!to) {
    const { data } = await admin.auth.admin.getUserById(userId);
    to = data.user?.email ?? "";
  }
  if (!to) return "no_email";
  const payload: EmailPayload = { greeting: row?.name ? `Hi ${row.name},` : undefined, ...p };
  if (row?.is_test || Deno.env.get("EMAIL_DRY_RUN") === "1") {
    console.log("[service-email dry-run]", JSON.stringify({ to, subject, payload }));
    return "dry_run";
  }
  const r = await sendEmail(to, subject, payload);
  return r.ok ? "sent" : "failed";
}

export interface Alert {
  audience: Audience;
  kind: string;
  title: string;
  body: string;
  url: string;
  // false = in-app row only (no push), email rules still apply
  push?: boolean;
  // the caller already emailed this alert (e.g. client-side booking email)
  emailed?: boolean;
}

// Push (locked kinds ignore the toggle) + email fallback for locked kinds.
export async function deliverAlert(admin: Admin, userId: string, a: Alert): Promise<{ sent: number; email: string | null }> {
  const locked = isLockedKind(a.audience, a.kind);
  let sent = 0;
  if (a.push !== false) {
    try { sent = await pushToUser(admin, userId, a.title, a.body, a.url, !locked); } catch { /* best-effort */ }
  }
  if (!locked || a.emailed) return { sent, email: null };
  if (sent > 0 && !ALWAYS_EMAIL.has(a.kind)) return { sent, email: null };
  const email = await serviceEmail(admin, userId, a.title, {
    heading: a.title,
    intro: a.body,
    cta: { label: "Open Cinderella", url: `${SITE_URL}${a.url}` },
    note: ALWAYS_EMAIL.has(a.kind) ? undefined : "You're getting this by email because we couldn't reach you with a push notification. Turn on notifications in the app so you don't miss updates.",
  });
  return { sent, email };
}
