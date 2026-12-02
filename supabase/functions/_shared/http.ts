// Shared HTTP helpers for Edge Functions (mirrors the inline helpers in
// ical-sync/index.ts so every function behaves the same).

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "content-type": "application/json" },
  });
}

// Caller's user id from their JWT; null for missing/anon/invalid bearer.
// Never trust a userId sent in the request body.
// deno-lint-ignore no-explicit-any
export async function requireUser(req: Request, admin: any): Promise<string | null> {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const { data, error } = await admin.auth.getUser(auth.slice(7));
  if (error || !data?.user) return null;
  return data.user.id as string;
}

// True when any [key, windowSecs, max] limit is exceeded (fixed window, see
// supabase/rate_limits.sql). Fails open if the counter RPC errors.
// deno-lint-ignore no-explicit-any
export async function overLimit(admin: any, limits: [string, number, number][]): Promise<boolean> {
  for (const [key, secs, max] of limits) {
    const { data, error } = await admin.rpc("rate_hit", { p_key: key, p_window_secs: secs, p_max: max });
    if (!error && data === false) return true;
  }
  return false;
}

export function preflight(req: Request): Response | null {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return null;
}
