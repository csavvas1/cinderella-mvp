// ============================================================================
// beds24-poll — scheduled sync of Beds24 reservations into external_bookings.
// Run on a Supabase cron (e.g. hourly). No request body needed.
//
// For every billing-active connected listing, pull bookings checking out in a
// forward window and upsert them into external_bookings (idempotent by
// beds24_booking_id). This is the dispatch feed the app reacts to. Owners get a
// push when a NEW checkout appears so a cleaning can be arranged.
//
// Scope note: this populates the reservation feed + notifies. Auto-creating the
// actual cleaning JOB (which cleaner, auto-assign vs owner-picks) is a separate
// decision (app spec's "hands-off vs choose cleaner") and is intentionally NOT
// done here yet.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { Beds24 } from "../_beds24/client.ts";
import { type ManagedListing, managedListings, upsertBooking } from "../_beds24/sync.ts";
import { json, serve } from "../_shared/http.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const WINDOW_DAYS = 14; // look ahead this many days for checkouts

function iso(d: Date) { return d.toISOString().slice(0, 10); }

// Deployed with verify_jwt on, so the gateway has checked the signature and the role claim is trusted.
function isServiceRole(req: Request): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  try {
    const p = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p)).role === "service_role";
  } catch { return false; }
}

serve("beds24-poll", async (req) => {
  if (!isServiceRole(req)) return json({ error: "forbidden" }, 403);
  let listings: ManagedListing[];
  try { listings = await managedListings(admin); }
  catch (e) { return json({ error: (e as Error).message }, 500); }
  if (!listings.length) return json({ ok: true, listings: 0, upserts: 0 });

  const from = iso(new Date());
  const to = iso(new Date(Date.now() + WINDOW_DAYS * 864e5));

  let beds24: Beds24;
  try { beds24 = await Beds24.create(); }
  catch (e) { return json({ error: `beds24 auth: ${(e as Error).message}` }, 502); }

  const byProp = new Map<number, ManagedListing>();
  for (const l of listings) byProp.set(Number(l.beds24_property_id), l);

  let checkouts;
  try { checkouts = await beds24.checkoutsBetween(from, to); }
  catch (e) { return json({ error: `beds24 bookings: ${(e as Error).message}` }, 502); }

  let upserts = 0, newOnes = 0;
  for (const b of checkouts) {
    const listing = byProp.get(b.propertyId);
    if (!listing) continue; // booking for a property we don't manage
    const res = await upsertBooking(admin, listing, b);
    if (!res) continue;
    upserts++;
    if (res.isNew) newOnes++;
  }

  return json({ ok: true, listings: listings.length, upserts, new: newOnes, window: [from, to] });
});
