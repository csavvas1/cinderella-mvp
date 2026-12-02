// ============================================================================
// iCal sync Edge Function — fetch + parse an Airbnb / Booking.com .ics calendar
// feed server-side (browsers can't fetch it directly: CORS) and return the
// booked/blocked date ranges as guest "stays".
//
// POST { url: string }  ->  { stays: [{ checkIn, checkOut, guest, uid }] }
//
// The .ics feed only exposes availability (DTSTART/DTEND + a generic SUMMARY
// like "Reserved" / "CLOSED - Not available"). No address, no guest identity —
// those aren't in the feed. We surface the SUMMARY as the "guest" label.
// ============================================================================
import { serve } from "../_shared/http.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

// Unfold RFC-5545 folded lines (a leading space/tab continues the previous line).
function unfold(text: string): string[] {
  const raw = text.split(/\r?\n/);
  const out: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

// "20260714" or "20260714T110000Z" -> "2026-07-14"
function toISODate(v: string): string | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// pull the value part of a line like "DTSTART;VALUE=DATE:20260714"
function value(line: string): string {
  const i = line.indexOf(":");
  return i === -1 ? "" : line.slice(i + 1).trim();
}

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

function privateIp(ip: string): boolean {
  const v4 = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const s = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (s.startsWith("::ffff:")) return privateIp(s.slice(7));
  return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe8") ||
    s.startsWith("fe9") || s.startsWith("fea") || s.startsWith("feb");
}

// Only public https hosts: blocks loopback, LAN, link-local and cloud metadata.
async function safeUrl(raw: string): Promise<URL | null> {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (/^[\d.]+$/.test(host) || host.includes(":")) return privateIp(host) ? null : u;
  try {
    const ips = [
      ...(await Deno.resolveDns(host, "A").catch(() => [] as string[])),
      ...(await Deno.resolveDns(host, "AAAA").catch(() => [] as string[])),
    ];
    if (!ips.length || ips.some(privateIp)) return null;
  } catch { /* resolver unavailable: hostname checks above still apply */ }
  return u;
}

async function fetchFeed(start: string): Promise<{ text?: string; error?: string; status?: number }> {
  let next = start;
  for (let hop = 0; hop < 4; hop++) {
    const u = await safeUrl(next);
    if (!u) return { error: "url not allowed", status: 400 };
    const res = await fetch(u, {
      headers: { "user-agent": "Cinderella-iCal/1.0" },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return { error: "bad redirect", status: 502 };
      next = new URL(loc, u).toString();
      continue;
    }
    if (!res.ok || !res.body) return { error: `feed fetch failed (${res.status})`, status: 502 };
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.byteLength;
      if (size > MAX_BYTES) { reader.cancel(); return { error: "feed too large", status: 413 }; }
      chunks.push(chunk);
    }
    const all = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) { all.set(c, off); off += c.byteLength; }
    return { text: new TextDecoder().decode(all) };
  }
  return { error: "too many redirects", status: 502 };
}

serve("ical-sync", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let url = "";
  try { url = String((await req.json()).url ?? "").trim(); } catch { return json({ error: "bad json" }, 400); }
  if (!/^https:\/\//i.test(url)) return json({ error: "invalid url (https only)" }, 400);

  let text: string;
  try {
    const r = await fetchFeed(url);
    if (r.error || r.text === undefined) return json({ error: r.error ?? "feed fetch failed" }, r.status ?? 502);
    text = r.text;
  } catch (e) {
    return json({ error: `feed unreachable: ${(e as Error).message}` }, 502);
  }

  if (!text.includes("BEGIN:VCALENDAR")) return json({ error: "not an iCal feed" }, 422);

  const lines = unfold(text);
  const stays: { checkIn: string; checkOut: string; guest: string; uid: string }[] = [];
  let cur: { start?: string; end?: string; summary?: string; uid?: string } | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; continue; }
    if (line === "END:VEVENT") {
      if (cur?.start && cur.end) {
        stays.push({
          checkIn: cur.start,
          checkOut: cur.end,
          guest: cur.summary || "Reserved",
          uid: cur.uid || crypto.randomUUID(),
        });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    if (line.startsWith("DTSTART")) { const d = toISODate(value(line)); if (d) cur.start = d; }
    else if (line.startsWith("DTEND")) { const d = toISODate(value(line)); if (d) cur.end = d; }
    else if (line.startsWith("SUMMARY")) { cur.summary = value(line); }
    else if (line.startsWith("UID")) { cur.uid = value(line); }
  }

  // Keep only real guest reservations (need a clean). Airbnb also exports
  // owner-blocked / gap days as "Not available" / "CLOSED" / "Blocked" — those
  // are not bookings, so drop them.
  const isReservation = (g: string) => {
    const s = g.toLowerCase();
    if (s.includes("not available") || s.includes("blocked") || s.includes("closed") || s.includes("unavailable")) return false;
    return true;
  };
  const todayISO = new Date().toISOString().slice(0, 10);
  const upcoming = stays
    .filter((s) => s.checkOut >= todayISO && isReservation(s.guest))
    .sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1));

  return json({ stays: upcoming });
});
