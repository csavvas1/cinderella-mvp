// ============================================================================
// send-push Edge Function — deliver a Web Push notification to all of a user's
// saved subscriptions. Called server-to-server (from notify-user /
// agent-job-update) and directly from the client for own-user notifications.
//
// POST { userId, title, body, url? }
//   -> { sent, failed }  |  { error }
//
// Auth: a signed-in user may only push to themselves; the service role key may
// push to anyone. Cross-user alerts go through notify-user / agent-job-update.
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
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@cinderella.cy";
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

serve("send-push", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return json({ error: "VAPID keys not configured" }, 500);

  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "not authenticated" }, 401);
  const token = auth.slice(7);
  const isService = token === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let callerId = "";
  if (!isService) {
    const { data: userData, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !userData.user) return json({ error: "not authenticated" }, 401);
    callerId = userData.user.id;
    if (await overLimit(admin, [[`push:min:${callerId}`, 60, 10]])) return json({ error: "rate limited" }, 429);
  }

  let userId = "", title = "", body = "", url = "/";
  try {
    const b = await req.json();
    userId = String(b.userId ?? "");
    title = String(b.title ?? "Σιντερέλλα").slice(0, 120);
    body = String(b.body ?? "").slice(0, 500);
    url = String(b.url ?? "/");
  } catch { return json({ error: "bad json" }, 400); }
  if (!userId) return json({ error: "userId required" }, 400);
  if (!isService && userId !== callerId) return json({ error: "can only push to yourself" }, 403);
  if (!url.startsWith("/")) url = "/";

  const { data: subs } = await admin.from("push_subscriptions")
    .select("endpoint, p256dh, auth").eq("user_id", userId);
  if (!subs || subs.length === 0) return json({ sent: 0, failed: 0 });

  const payload = JSON.stringify({ title, body, url, tag: `${userId}-${Date.now()}` });
  let sent = 0, failed = 0;
  const stale: string[] = [];

  await Promise.all(subs.map(async (s) => {
    const subscription = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
    try {
      await webpush.sendNotification(subscription, payload);
      sent++;
    } catch (e) {
      failed++;
      // 404/410 = subscription gone; prune it
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) stale.push(s.endpoint);
    }
  }));

  if (stale.length) {
    await admin.from("push_subscriptions").delete().in("endpoint", stale);
  }

  return json({ sent, failed });
});
