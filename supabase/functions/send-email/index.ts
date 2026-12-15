// ============================================================================
// send-email Edge Function — send a branded transactional email via Resend.
//
// Recipient modes:
//   • self  (default) — recipient derived from the verified JWT.
//   • other party — set target_uid + job_id to email the other side of a job
//     (customer -> its cleaner, or cleaner -> its customer).
//
// Structured payload renders the branded template (see _shared/email.ts);
// legacy { subject, body } still works.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, overLimit, preflight, serve } from "../_shared/http.ts";
import { sendEmail, emailAllowed, type EmailPayload } from "../_shared/email.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

serve("send-email", async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "not authenticated" }, 401);
  const { data: userData, error: authErr } = await admin.auth.getUser(auth.slice(7));
  if (authErr || !userData.user) return json({ error: "not authenticated" }, 401);
  const callerId = userData.user.id;
  if (await overLimit(admin, [[`email:min:${callerId}`, 60, 5], [`email:day:${callerId}`, 86400, 40]])) {
    return json({ error: "rate limited" }, 429);
  }

  let body: EmailPayload & { target_uid?: string; job_id?: string };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  const subject = String(body.subject ?? body.heading ?? "").slice(0, 200);
  if (!subject) return json({ error: "subject required" }, 400);

  let to = userData.user.email ?? "";
  if (body.target_uid) {
    if (!body.job_id) return json({ error: "job_id required with target_uid" }, 400);
    const { data: job } = await admin.from("jobs").select("customer_uid, cleaner_uid, company_id")
      .eq("id", body.job_id).maybeSingle();
    let callerIsOwner = false;
    if (job?.company_id) {
      const { data: co } = await admin.from("companies").select("owner_id").eq("id", job.company_id).maybeSingle();
      callerIsOwner = co?.owner_id === callerId;
    }
    const pair = job && (
      (job.customer_uid === callerId && job.cleaner_uid === body.target_uid) ||
      ((job.cleaner_uid === callerId || callerIsOwner) && job.customer_uid === body.target_uid)
    );
    if (!pair) {
      return json({ error: "not your job / target mismatch" }, 403);
    }
    const { data: target } = await admin.auth.admin.getUserById(body.target_uid);
    to = target.user?.email ?? "";
  }
  if (!to) return json({ error: "no recipient email" }, 400);

  // respect the recipient's email-notifications preference
  const recipientUid = body.target_uid ?? callerId;
  if (!(await emailAllowed(admin, recipientUid))) {
    return json({ ok: true, skipped: true });
  }

  const r = await sendEmail(to, subject, body);
  if (!r.ok) return json({ error: `resend: ${r.error}` }, 502);
  return json({ ok: true, skipped: r.skipped ?? false });
});
