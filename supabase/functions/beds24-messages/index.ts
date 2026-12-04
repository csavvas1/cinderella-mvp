// ============================================================================
// beds24-messages — guest <-> host message relay via Beds24.
//
// POST { externalBookingId, message }  (user JWT)  -> { message }
//   Owner or property member sends a message to the booking's guest.
//
// POST {}  (service-role bearer, from cron)  -> { ok, inserted }
//   Pull recent booking messages (Beds24 has no message webhook) into
//   guest_messages and notify on new guest messages. Unknown bookings on
//   managed properties are pulled into external_bookings first.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { Beds24, type Beds24Message } from "../_beds24/client.ts";
import { type ManagedListing, managedListings, upsertBooking } from "../_beds24/sync.ts";
import { json, overLimit, preflight, requireUser, serve } from "../_shared/http.ts";
import webpush from "npm:web-push@3.6.7";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const MAX_AGE_DAYS = 2;
const MAX_LEN = 2000;

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE") ?? "";
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@cinderella.cy", VAPID_PUBLIC, VAPID_PRIVATE);
}

async function pushToUser(userId: string, title: string, body: string) {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return;
  const { data: pref } = await admin.from("users").select("push_notifications").eq("id", userId).maybeSingle();
  if (pref && (pref as { push_notifications?: boolean }).push_notifications === false) return;
  const { data: subs } = await admin.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", userId);
  if (!subs?.length) return;
  const payload = JSON.stringify({ title, body, url: "/messages", tag: `${userId}-${Date.now()}` });
  const stale: string[] = [];
  await Promise.all(subs.map(async (s: { endpoint: string; p256dh: string; auth: string }) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) stale.push(s.endpoint); }
  }));
  if (stale.length) await admin.from("push_subscriptions").delete().in("endpoint", stale);
}

// The gateway verifies the JWT signature (verify_jwt), so the role claim is trusted.
function isServiceRole(req: Request): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (tok && tok === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return true;
  try {
    const p = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p)).role === "service_role";
  } catch { return false; }
}

serve("beds24-messages", async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (isServiceRole(req)) return await sync();
  return await send(req);
});

async function send(req: Request): Promise<Response> {
  const userId = await requireUser(req, admin);
  if (!userId) return json({ error: "not authenticated" }, 401);

  let externalBookingId = "", message = "";
  try {
    const b = await req.json();
    externalBookingId = String(b.externalBookingId ?? "").trim();
    message = String(b.message ?? "").trim();
  } catch { return json({ error: "bad json" }, 400); }
  if (!externalBookingId || !message) return json({ error: "externalBookingId and message required" }, 400);
  if (message.length > MAX_LEN) return json({ error: "message too long" }, 400);

  if (await overLimit(admin, [[`guestmsg:${userId}`, 60, 20], [`guestmsg:${userId}`, 86400, 300]])) {
    return json({ error: "rate limited" }, 429);
  }

  const { data: eb } = await admin.from("external_bookings")
    .select("id, user_id, address_id, beds24_booking_id").eq("id", externalBookingId).maybeSingle();
  if (!eb?.beds24_booking_id) return json({ error: "booking not found" }, 404);

  if (eb.user_id !== userId) {
    const { data: m } = eb.address_id
      ? await admin.from("property_members").select("id").eq("address_id", eb.address_id).eq("user_id", userId).maybeSingle()
      : { data: null };
    if (!m) return json({ error: "booking not found" }, 404);
  }

  let beds24MessageId: number | null;
  try {
    const beds24 = await Beds24.create();
    beds24MessageId = await beds24.sendMessage(Number(eb.beds24_booking_id), message);
  } catch (e) {
    return json({ error: `beds24 send failed: ${(e as Error).message}` }, 502);
  }

  const { data: row, error } = await admin.from("guest_messages").insert({
    beds24_message_id: beds24MessageId,
    external_booking_id: eb.id,
    user_id: eb.user_id,
    address_id: eb.address_id,
    source: "host",
    body: message,
    read: true,
    sent_by: userId,
  }).select().single();
  if (error) return json({ error: `db insert failed: ${error.message}` }, 500);
  return json({ message: row });
}

async function sync(): Promise<Response> {
  let listings: ManagedListing[];
  try { listings = await managedListings(admin); }
  catch (e) { return json({ error: (e as Error).message }, 500); }
  if (!listings.length) return json({ ok: true, listings: 0, inserted: 0 });

  const byProp = new Map<number, ManagedListing>();
  for (const l of listings) byProp.set(Number(l.beds24_property_id), l);

  let beds24: Beds24;
  try { beds24 = await Beds24.create(); }
  catch (e) { return json({ error: `beds24 auth: ${(e as Error).message}` }, 502); }

  let msgs: Beds24Message[];
  try { msgs = await beds24.messages(MAX_AGE_DAYS); }
  catch (e) { return json({ error: `beds24 messages: ${(e as Error).message}` }, 502); }

  msgs = msgs.filter((m) => m.source !== "internalNote" && (m.propertyId == null || byProp.has(m.propertyId)));
  if (!msgs.length) return json({ ok: true, listings: listings.length, inserted: 0 });

  const { data: known } = await admin.from("guest_messages")
    .select("beds24_message_id").in("beds24_message_id", msgs.map((m) => m.id));
  const knownIds = new Set((known ?? []).map((r: { beds24_message_id: number }) => Number(r.beds24_message_id)));
  const fresh = msgs.filter((m) => !knownIds.has(m.id)).sort((a, b) => a.time.localeCompare(b.time));
  if (!fresh.length) return json({ ok: true, listings: listings.length, inserted: 0 });

  // beds24 booking id -> external booking
  const bookingIds = [...new Set(fresh.map((m) => m.bookingId))];
  type Eb = { id: string; user_id: string; address_id: string | null; guest: string; beds24_booking_id: number };
  const ebs = new Map<number, Eb>();
  const { data: rows } = await admin.from("external_bookings")
    .select("id, user_id, address_id, guest, beds24_booking_id").in("beds24_booking_id", bookingIds);
  for (const r of (rows ?? []) as Eb[]) ebs.set(Number(r.beds24_booking_id), r);

  const missing = bookingIds.filter((id) => !ebs.has(id));
  if (missing.length) {
    try {
      for (const b of await beds24.bookingsByIds(missing)) {
        const listing = byProp.get(b.propertyId);
        if (!listing) continue;
        const res = await upsertBooking(admin, listing, b);
        if (!res) continue;
        ebs.set(b.id, {
          id: res.id, user_id: listing.user_id, address_id: listing.address_id,
          guest: `${b.firstName ?? ""} ${b.lastName ?? ""}`.trim() || "Guest", beds24_booking_id: b.id,
        });
      }
    } catch (e) { console.error("bookingsByIds failed", (e as Error).message); }
  }

  let inserted = 0;
  const notifyFor = new Map<string, { eb: Eb; last: string }>();
  for (const m of fresh) {
    const eb = ebs.get(m.bookingId);
    if (!eb) continue;
    const source = m.source === "host" ? "host" : m.source === "guest" ? "guest" : "system";

    // a message sent from the app before Beds24 reported its id
    if (source === "host") {
      const { data: pending } = await admin.from("guest_messages").select("id")
        .eq("external_booking_id", eb.id).eq("source", "host").eq("body", m.message ?? "")
        .is("beds24_message_id", null).limit(1).maybeSingle();
      if (pending) {
        await admin.from("guest_messages").update({ beds24_message_id: m.id }).eq("id", pending.id);
        continue;
      }
    }

    const { error } = await admin.from("guest_messages").insert({
      beds24_message_id: m.id,
      external_booking_id: eb.id,
      user_id: eb.user_id,
      address_id: eb.address_id,
      source,
      body: m.message ?? "",
      read: source !== "guest",
      sent_at: m.time,
    });
    if (error) {
      if (error.code !== "23505") console.error("insert failed", m.id, error.message);
      continue;
    }
    inserted++;
    if (source === "guest") notifyFor.set(eb.id, { eb, last: m.message ?? "" });
  }

  for (const { eb, last } of notifyFor.values()) {
    const recipients = new Set([eb.user_id]);
    if (eb.address_id) {
      const { data: members } = await admin.from("property_members").select("user_id").eq("address_id", eb.address_id);
      for (const r of members ?? []) recipients.add(r.user_id);
    }
    const title = `Message from ${eb.guest}`;
    const body = last.length > 140 ? `${last.slice(0, 137)}...` : last;
    await admin.from("notifications").insert([...recipients].map((uid) => ({
      user_id: uid, audience: "customer", kind: "message", title, body,
    })));
    await Promise.all([...recipients].map((uid) => pushToUser(uid, title, body)));
  }

  return json({ ok: true, listings: listings.length, inserted });
}
