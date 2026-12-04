import type { Beds24Booking } from "./client.ts";

export interface ManagedListing {
  id: string;
  user_id: string;
  name: string;
  address_id: string | null;
  beds24_property_id: number | string;
}

function platformOf(apiSource?: string): string {
  const s = (apiSource ?? "").toLowerCase();
  if (s.includes("airbnb")) return "airbnb";
  if (s.includes("booking")) return "booking";
  if (s.includes("vrbo") || s.includes("homeaway")) return "vrbo";
  if (s.includes("expedia")) return "expedia";
  if (s.includes("agoda")) return "agoda";
  if (s.includes("google")) return "google";
  if (s.includes("tripadvisor")) return "tripadvisor";
  if (s.includes("hostelworld")) return "hostelworld";
  return "other";
}

// deno-lint-ignore no-explicit-any
export async function managedListings(admin: any): Promise<ManagedListing[]> {
  const { data, error } = await admin
    .from("connected_listings")
    .select("id, user_id, name, address_id, beds24_property_id")
    .eq("billing_active", true)
    .not("beds24_property_id", "is", null);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/**
 * Upsert a Beds24 booking into external_bookings (idempotent by beds24_booking_id).
 * New bookings notify the owner. Returns the row id, or null on failure.
 */
// deno-lint-ignore no-explicit-any
export async function upsertBooking(admin: any, listing: ManagedListing, b: Beds24Booking): Promise<{ id: string; isNew: boolean } | null> {
  const { data: prior } = await admin.from("external_bookings")
    .select("id").eq("beds24_booking_id", b.id).maybeSingle();

  const row = {
    user_id: listing.user_id,
    listing_id: listing.id,
    platform: platformOf(b.apiSource),
    guest: `${b.firstName ?? ""} ${b.lastName ?? ""}`.trim() || "Guest",
    check_in: b.arrival,
    check_out: b.departure,
    address_id: listing.address_id,
    beds24_booking_id: b.id,
  };
  const { data, error } = await admin
    .from("external_bookings")
    .upsert(row, { onConflict: "beds24_booking_id" })
    .select("id").single();
  if (error) { console.error("upsert failed", b.id, error.message); return null; }

  if (!prior) {
    await admin.from("notifications").insert({
      user_id: listing.user_id, audience: "customer", kind: "checkout_upcoming",
      title: "Guest checkout scheduled",
      body: `${row.guest} checks out ${b.departure} at ${listing.name}. Arrange a cleaning.`,
    });
  }
  return { id: data.id as string, isNew: !prior };
}
