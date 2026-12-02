// Frontend client for the Beds24 channel-manager + billing Edge Functions.
// Mirrors src/data/ical.ts (same gateway auth: user JWT, falling back to anon).
// The functions derive the user from the JWT; no user id is sent in the body.
import { supabase } from "../lib/supabase";
import { t } from "../lib/i18n";

const BASE = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

async function callFn<T>(name: string, body: unknown): Promise<T> {
  const { data: sess } = await supabase.auth.getSession();
  const bearer = sess.session?.access_token || ANON;
  const res = await fetch(`${BASE}/functions/v1/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, authorization: `Bearer ${bearer}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || t("{name} failed ({status})", { name, status: res.status }));
  return data as T;
}

export interface ConnectedListingRow {
  id: string;
  beds24_property_id: number | null;
  billing_active: boolean;
  address_id: string | null;
  name: string;
}

/** Push a saved property to Beds24 + start per-property billing. */
export function connectProperty(addressId: string) {
  return callFn<{ listing: ConnectedListingRow }>("connect-property", { addressId });
}

/** Set the Beds24 property dormant + stop billing. */
export function disconnectProperty(listingId: string) {
  return callFn<{ ok: true }>("disconnect-property", { listingId });
}

/** Start (or resume) the subscription; returns a Stripe client secret to pay. */
export function startCheckout(withPro = false) {
  return callFn<{ clientSecret: string | null; subscriptionId: string }>(
    "stripe-checkout", { withPro },
  );
}
