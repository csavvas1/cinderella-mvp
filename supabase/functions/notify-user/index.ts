// ============================================================================
// notify-user Edge Function — deliver a notification into ANOTHER user's row.
//
// RLS on public.notifications is own-row-only (auth.uid() = user_id), so a
// customer's browser can't write a "you got booked" alert into the agent's row.
// This function does it server-side with the service role.
//
// The caller MUST be signed in (valid Supabase JWT). Allowed targets: the other
// party of a job (customer <-> cleaner) or of a chat thread. Audience is derived
// server-side, never taken from the body.
//
// POST { target_uid, notification: { id, audience, kind, title, body, read,
//        bookingId?, jobId?, createdAt } }
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { overLimit, serve } from "../_shared/http.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE") ?? "";
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@cinderella.cy", VAPID_PUBLIC, VAPID_PRIVATE);
}

// Fire a Web Push to every saved subscription of a user (best-effort).
async function pushToUser(userId: string, title: string, body: string, url = "/") {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return;
  // respect the user's push preference
  const { data: pref } = await admin.from("users").select("push_notifications").eq("id", userId).maybeSingle();
  if (pref && (pref as { push_notifications?: boolean }).push_notifications === false) return;
  const { data: subs } = await admin.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", userId);
  if (!subs?.length) return;
  const payload = JSON.stringify({ title, body, url, tag: `${userId}-${Date.now()}` });
  const stale: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) stale.push(s.endpoint); }
  }));
  if (stale.length) await admin.from("push_subscriptions").delete().in("endpoint", stale);
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

serve("notify-user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // require a signed-in caller
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "not authenticated" }, 401);
  const { data: userData, error: authErr } = await admin.auth.getUser(auth.slice(7));
  if (authErr || !userData.user) return json({ error: "not authenticated" }, 401);
  const callerId = userData.user.id;
  if (await overLimit(admin, [[`notify:min:${callerId}`, 60, 30], [`notify:hr:${callerId}`, 3600, 300]])) {
    return json({ error: "rate limited" }, 429);
  }

  let body: { target_uid?: string; notification?: Record<string, unknown> };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const targetUid = String(body.target_uid ?? "");
  const n = body.notification;
  if (!targetUid || !n) return json({ error: "target_uid + notification required" }, 400);

  if (!/^[0-9a-f-]{36}$/i.test(targetUid)) return json({ error: "bad target_uid" }, 400);
  if (targetUid === callerId) return json({ error: "cannot notify yourself" }, 400);
  let audience: "agent" | "customer";
  if (n.kind === "message") {
    // chat: caller and target must be the two parties of one thread
    const { data: thread } = await admin.from("message_threads").select("customer_id, cleaner_id")
      .or(`and(customer_id.eq.${callerId},cleaner_id.eq.${targetUid}),and(customer_id.eq.${targetUid},cleaner_id.eq.${callerId})`)
      .limit(1).maybeSingle();
    if (!thread) return json({ error: "no thread between caller and target" }, 403);
    audience = thread.cleaner_id === targetUid ? "agent" : "customer";
  } else {
    // job alert: caller and target must be the customer + cleaner of that job
    if (!n.job_id) return json({ error: "job_id required" }, 400);
    const { data: job } = await admin.from("jobs").select("customer_uid, cleaner_uid")
      .eq("id", n.job_id).maybeSingle();
    if (job && job.customer_uid === callerId && job.cleaner_uid === targetUid) audience = "agent";
    else if (job && job.cleaner_uid === callerId && job.customer_uid === targetUid) audience = "customer";
    else return json({ error: "not your job / target mismatch" }, 403);
  }

  const clip = (v: unknown, max: number) => String(v ?? "").slice(0, max);
  const { error } = await admin.from("notifications").insert({
    id: n.id,
    user_id: targetUid,
    audience,
    kind: n.kind,
    title: clip(n.title, 120),
    body: clip(n.body, 500),
    read: false,
    booking_id: n.booking_id ?? null,
    job_id: n.job_id ?? null,
    created_at: new Date().toISOString(),
  });
  if (error) return json({ error: error.message }, 500);

  const url = n.kind === "message" ? "/messages" : audience === "agent" ? "/agent/jobs" : "/bookings";
  await pushToUser(targetUid, clip(n.title, 120) || "Σιντερέλλα", clip(n.body, 500), url);

  return json({ ok: true });
});
