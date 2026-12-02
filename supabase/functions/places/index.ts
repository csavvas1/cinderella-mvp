// ============================================================================
// places Edge Function: Google Places autocomplete / place details / reverse
// geocode for the property address sheet. Keeps the Google key server-side.
// Returns { disabled: true } when GOOGLE_MAPS_KEY isn't set so the client can
// fall back to OpenStreetMap search.
//
// POST { action: "autocomplete", input, session, bias?: {lat,lng} }
//   -> { results: [{ placeId, main, secondary }] }
// POST { action: "details", placeId, session }
//   -> { label, lat, lng, locality }
// POST { action: "reverse", lat, lng }
//   -> { label, locality }
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { overLimit, serve } from "../_shared/http.ts";

const KEY = Deno.env.get("GOOGLE_MAPS_KEY") ?? "";
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

type Component = { longText?: string; long_name?: string; types: string[] };
function locality(components: Component[] = []): string {
  const pick = (t: string) => components.find((c) => c.types.includes(t));
  const c = pick("locality") ?? pick("postal_town") ?? pick("administrative_area_level_2") ?? pick("administrative_area_level_1");
  return c?.longText ?? c?.long_name ?? "";
}
const stripCountry = (s: string) => s.replace(/,\s*Cyprus$/i, "").trim();

serve("places", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!KEY) return json({ disabled: true });

  // signed-in users only, so the billed key can't be farmed anonymously
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "not authenticated" }, 401);
  const { data: u, error: authErr } = await admin.auth.getUser(auth.slice(7));
  if (authErr || !u.user) return json({ error: "not authenticated" }, 401);
  if (await overLimit(admin, [[`places:min:${u.user.id}`, 60, 120], [`places:day:${u.user.id}`, 86400, 2000]])) {
    return json({ error: "rate limited" }, 429);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  try {
    if (body.action === "autocomplete") {
      const input = String(body.input ?? "").trim().slice(0, 200);
      if (input.length < 2) return json({ results: [] });
      const bias = body.bias as { lat: number; lng: number } | undefined;
      const r = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Goog-Api-Key": KEY },
        body: JSON.stringify({
          input,
          includedRegionCodes: ["cy"],
          languageCode: "en",
          sessionToken: String(body.session ?? ""),
          ...(bias ? { locationBias: { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 30000 } } } : {}),
        }),
      });
      const d = await r.json();
      if (!r.ok) return json({ error: d.error?.message ?? "autocomplete failed" }, 502);
      type Pred = { placePrediction?: { placeId: string; text?: { text: string }; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } };
      const results = ((d.suggestions ?? []) as Pred[])
        .map((s) => s.placePrediction)
        .filter((p): p is NonNullable<Pred["placePrediction"]> => !!p)
        .map((p) => ({
          placeId: p.placeId,
          main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
          secondary: stripCountry(p.structuredFormat?.secondaryText?.text ?? ""),
        }));
      return json({ results });
    }

    if (body.action === "details") {
      const id = String(body.placeId ?? "");
      if (!/^[\w-]+$/.test(id)) return json({ error: "bad placeId" }, 400);
      const session = encodeURIComponent(String(body.session ?? ""));
      const r = await fetch(`https://places.googleapis.com/v1/places/${id}?languageCode=en&sessionToken=${session}`, {
        headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": "location,formattedAddress,addressComponents,displayName,types" },
      });
      const d = await r.json();
      if (!r.ok) return json({ error: d.error?.message ?? "details failed" }, 502);
      const addr = stripCountry(d.formattedAddress ?? "");
      const name = d.displayName?.text ?? "";
      // named buildings (complexes, villas) keep their name in front of the street
      const label = name && !addr.toLowerCase().startsWith(name.toLowerCase()) && !(d.types ?? []).includes("street_address") && !(d.types ?? []).includes("premise")
        ? `${name}, ${addr}` : addr;
      return json({ label, lat: d.location?.latitude, lng: d.location?.longitude, locality: locality(d.addressComponents) });
    }

    if (body.action === "reverse") {
      const lat = Number(body.lat), lng = Number(body.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return json({ error: "bad coords" }, 400);
      const r = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=en&key=${KEY}`);
      const d = await r.json();
      if (d.status !== "OK" && d.status !== "ZERO_RESULTS") return json({ error: d.error_message ?? d.status }, 502);
      const top = (d.results ?? [])[0];
      return json({ label: top ? stripCountry(top.formatted_address) : "", locality: top ? locality(top.address_components) : "" });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
