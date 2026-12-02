import { CY_CITIES } from "../data/addressPresets";
import { supabase } from "./supabase";

// Google hits carry a placeId and get coordinates on pick; OSM hits carry lat/lng directly.
export type GeoHit = { label: string; sub?: string; lat?: number; lng?: number; placeId?: string };
export type LatLng = { lat: number; lng: number };

const CITY_COORDS: Record<(typeof CY_CITIES)[number], LatLng> = {
  Limassol: { lat: 34.6786, lng: 33.0413 },
  Nicosia: { lat: 35.1856, lng: 33.3823 },
  Larnaca: { lat: 34.9229, lng: 33.6233 },
  Paphos: { lat: 34.772, lng: 32.4297 },
  Paralimni: { lat: 35.0379, lng: 33.9832 },
  "Ayia Napa": { lat: 34.9886, lng: 34.0006 },
};

export function cityCoords(text: string): LatLng | undefined {
  const t = text.toLowerCase();
  const c = CY_CITIES.find((x) => t.includes(x.toLowerCase()));
  return c ? CITY_COORDS[c] : undefined;
}

// Suburbs (Germasogeia, Strovolos…) aren't service cities, so fall back to the closest one.
export function nearestCity(p: LatLng): string {
  let best: string = CY_CITIES[0];
  let bestD = Infinity;
  for (const c of CY_CITIES) {
    const k = CITY_COORDS[c];
    const d = (k.lat - p.lat) ** 2 + ((k.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180)) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

type NomAddr = {
  road?: string; house_number?: string; neighbourhood?: string; suburb?: string; village?: string;
  town?: string; city?: string; municipality?: string; house_name?: string; building?: string;
};

function nomLabel(a: NomAddr, full: string) {
  const street = [a.road, a.house_number].filter(Boolean).join(" ");
  const parts = [a.house_name || a.building, street, a.neighbourhood || a.suburb || a.village, a.town || a.city || a.municipality];
  const out = parts.filter(Boolean);
  return out.length ? out.join(", ") : full.split(",").slice(0, 2).join(",").trim();
}

async function nominatim(q: string): Promise<GeoHit[]> {
  const r = await fetch(
    `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=8&countrycodes=cy&q=${encodeURIComponent(q)}`,
    { headers: { "Accept-Language": "en" } },
  );
  const data = (await r.json()) as { display_name: string; lat: string; lon: string; address: NomAddr }[];
  return data.map((d) => ({ label: nomLabel(d.address, d.display_name), lat: +d.lat, lng: +d.lon }));
}

type PhotonProps = {
  name?: string; street?: string; housenumber?: string; district?: string; locality?: string;
  city?: string; county?: string; countrycode?: string; osm_key?: string; osm_value?: string;
};

// Photon (komoot) does prefix/fuzzy matching, so it finds partially typed streets Nominatim misses.
async function photon(q: string): Promise<GeoHit[]> {
  const r = await fetch(
    `https://photon.komoot.io/api/?limit=8&lang=en&bbox=32.2,34.5,34.65,35.75&q=${encodeURIComponent(q)}`,
  );
  const data = (await r.json()) as { features: { geometry: { coordinates: [number, number] }; properties: PhotonProps }[] };
  return data.features
    .filter((f) => !f.properties.countrycode || f.properties.countrycode === "CY")
    .filter(({ properties: p }) => p.housenumber || p.osm_key === "building" || p.osm_key === "place"
      || (p.osm_key === "highway" && !["bus_stop", "platform", "crossing", "traffic_signals"].includes(p.osm_value ?? "")))
    .map((f) => {
      const p = f.properties;
      const street = [p.street, p.housenumber].filter(Boolean).join(" ");
      const name = p.name && p.name !== p.street ? p.name : "";
      const parts = [name, street, p.district || p.locality, p.city || p.county].filter(Boolean);
      return { label: [...new Set(parts)].join(", "), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    })
    .filter((h) => h.label);
}

// null = Google unavailable (no key / not signed in / error): use the OSM path
async function places<T>(body: Record<string, unknown>): Promise<T | null> {
  if (googleOff) return null;
  try {
    const { data, error } = await supabase.functions.invoke("places", { body });
    if (error || !data || data.error) return null;
    if (data.disabled) { googleOff = true; return null; }
    return data as T;
  } catch { return null; }
}
let googleOff = false;

export function newPlacesSession() {
  return crypto.randomUUID();
}

export async function searchAddresses(q: string, session: string, bias?: LatLng): Promise<GeoHit[]> {
  const g = await places<{ results: { placeId: string; main: string; secondary: string }[] }>(
    { action: "autocomplete", input: q, session, bias },
  );
  if (g && g.results.length) return g.results.map((r) => ({ label: r.main, sub: r.secondary, placeId: r.placeId }));
  return searchOsm(q);
}

export async function placeDetails(placeId: string, session: string): Promise<{ label: string; lat: number; lng: number } | null> {
  const d = await places<{ label: string; lat: number; lng: number }>({ action: "details", placeId, session });
  return d && Number.isFinite(d.lat) ? d : null;
}

async function searchOsm(q: string): Promise<GeoHit[]> {
  const run = async (query: string) => {
    const [a, b] = await Promise.allSettled([photon(query), nominatim(query)]);
    const all = [...(a.status === "fulfilled" ? a.value : []), ...(b.status === "fulfilled" ? b.value : [])];
    const seen = new Set<string>();
    return all.filter((h) => {
      const k = h.label.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 8);
  };
  const hits = await run(q);
  // House numbers are patchy in Cyprus OSM data; retry on the street alone.
  const stripped = q.replace(/\d+[a-zA-Z]?/g, " ").replace(/\s+/g, " ").trim();
  if (hits.length === 0 && stripped.length >= 3 && stripped !== q) return run(stripped);
  return hits;
}

const serviceCity = (s: string) => CY_CITIES.find((c) => s.toLowerCase().includes(c.toLowerCase()));

export async function reverseGeocode(p: LatLng): Promise<{ label: string; city: string }> {
  const g = await places<{ label: string; locality: string }>({ action: "reverse", lat: p.lat, lng: p.lng });
  if (g && g.label) return { label: g.label, city: serviceCity(g.locality) ?? nearestCity(p) };
  const r = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&addressdetails=1&lat=${p.lat}&lon=${p.lng}`,
    { headers: { "Accept-Language": "en" } },
  );
  const d = (await r.json()) as { display_name?: string; address?: NomAddr };
  const a = d.address ?? {};
  const named = [a.city, a.town, a.municipality, a.village].find((x) => x && CY_CITIES.some((c) => c === x));
  return { label: d.display_name ? nomLabel(a, d.display_name) : "", city: named ?? nearestCity(p) };
}
