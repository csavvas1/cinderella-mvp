// unsubscribe — PUBLIC endpoint behind the link in promo emails. The HMAC token
// in the URL is the credential. GET redirects into the app with a toast; POST is
// RFC 8058 one-click (List-Unsubscribe-Post) from mail clients.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { serve } from "../_shared/http.ts";
import { verifyUnsub } from "../_shared/email.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://cinderella-mvp.vercel.app").replace(/\/+$/, "");

serve("unsubscribe", async (req) => {
  const url = new URL(req.url);
  const uid = url.searchParams.get("u") ?? "";
  const token = url.searchParams.get("t") ?? "";
  let ok = await verifyUnsub(uid, token);
  if (ok) {
    const { error } = await admin.from("users")
      .update({ marketing_opt_in: false, marketing_opt_in_at: null })
      .eq("id", uid);
    ok = !error;
  }
  if (req.method === "POST") return new Response(null, { status: ok ? 200 : 400 });
  return new Response(null, { status: 302, headers: { Location: `${SITE_URL}/?unsubscribed=${ok ? 1 : 0}` } });
});
