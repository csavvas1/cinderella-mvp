// ============================================================================
// agent-job-update Edge Function — an AGENT acts on a job assigned to them
// (accept / decline / complete / cancel). The agent is NOT the job's customer,
// so under RLS (own-row) they can't update the job's customer-owned mirror rows.
// This runs with the service role after verifying the caller is the job's
// cleaner_uid, and:
//   1. updates the job status/timeline
//   2. updates the linked customer booking's status
//   3. inserts a customer-facing notification into the CUSTOMER's row
//
// POST {
//   jobId, jobCols, bookingId?, bookingCols?, notification?  // notification is
//   a full row payload (audience 'customer') for the customer's notifications
// }
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { serve } from "../_shared/http.ts";
import { deliverAlert } from "../_shared/push.ts";
import { isCompanyAdmin } from "../_shared/company.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const JOB_COLS = [
  "status", "cleaner_cancelled_at", "responded_at", "response", "outcome", "outcome_at",
  "seen_by_agent", "dismissed_by_agent", "before_photos", "after_photos",
  "prev_status", "modified_at", "modified_note", "prev_date", "prev_time", "prev_duration_hours",
];
const BOOKING_COLS = ["status", "confirmed_at", "cancelled_by", "cancelled_at"];
const BOOKING_STATUSES = ["confirmed", "awaiting", "completed", "cancelled", "declined"];
const JOB_TRANSITIONS: Record<string, string[]> = {
  pending: ["approved", "declined"],
  approved: ["completed", "declined"],
  modified: ["pending", "approved", "completed", "declined"],
  completed: ["completed"],
  declined: [],
  cancelled: [],
};
function pick(src: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in src) out[k] = src[k];
  return out;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
}

// Customer "job done" text. Cleaners have no gender field: EN uses the first
// name, EL avoids gendered articles.
function doneCopy(lang: string, cleaner: string, property: string) {
  const first = cleaner.split(" ")[0] || cleaner;
  return lang === "el"
    ? { title: `${property}: όλα λάμπουν!`, body: `${cleaner} · Ο καθαρισμός ολοκληρώθηκε. Πάτα για βαθμολογία, παίρνει ένα δευτερόλεπτο.` }
    : { title: `${property} is sparkling!`, body: `${cleaner} just finished. Tap to rate ${first}, it takes one second.` };
}

serve("agent-job-update", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // dryRun returns the text for a sample only; it reads and writes nothing.
  const peek = await req.clone().json().catch(() => ({})) as { dryRun?: boolean; sample?: { cleaner?: string; property?: string } };
  if (peek.dryRun) {
    const c = peek.sample?.cleaner ?? "Elena Demetriou", p = peek.sample?.property ?? "My Home";
    return json({ dryRun: true, en: doneCopy("en", c, p), el: doneCopy("el", c, p) });
  }

  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "not authenticated" }, 401);
  const { data: userData, error: authErr } = await admin.auth.getUser(auth.slice(7));
  if (authErr || !userData.user) return json({ error: "not authenticated" }, 401);
  const callerId = userData.user.id;

  let body: {
    jobId?: string; jobCols?: Record<string, unknown>;
    bookingId?: string; bookingCols?: Record<string, unknown>;
    notification?: Record<string, unknown>;
  };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const { jobId, jobCols, bookingCols, notification } = body;
  if (!jobId || !jobCols) return json({ error: "jobId + jobCols required" }, 400);

  // verify the caller is the job's assigned cleaner
  const { data: job } = await admin.from("jobs")
    .select("id, cleaner_uid, customer_uid, booking_id, status, alerted_at, created_at, company_id").eq("id", jobId).maybeSingle();
  if (!job) return json({ error: "job not found" }, 404);
  let isOwner = false;
  if (job.cleaner_uid !== callerId) {
    if (job.company_id) isOwner = await isCompanyAdmin(admin, job.company_id, callerId);
    if (!isOwner) return json({ error: "not your job" }, 403);
  }

  // 1. job: only cleaner-owned columns, only legal status transitions
  const jobPatch = pick(jobCols, JOB_COLS);
  if ("status" in jobPatch) {
    const allowed = JOB_TRANSITIONS[String(job.status)] ?? [];
    if (!allowed.includes(String(jobPatch.status))) return json({ error: `illegal status ${job.status} -> ${jobPatch.status}` }, 400);
    // 1h accept window (the expire-stale-requests cron sweeps every 5 min)
    const alerted = Date.parse(String(job.alerted_at ?? job.created_at ?? ""));
    if (job.status === "pending" && jobPatch.status === "approved" && !isNaN(alerted) && Date.now() - alerted > 3600_000) {
      return json({ error: "request expired" }, 409);
    }
    // a paused cleaner (no push subscription) can't take new jobs; checked on the
    // job's cleaner, not the caller, so owner-accepts-for-staff stays correct
    if (job.status === "pending" && jobPatch.status === "approved") {
      const { count } = await admin.from("push_subscriptions")
        .select("endpoint", { count: "exact", head: true }).eq("user_id", job.cleaner_uid);
      if (!count) return json({ error: "push_required" }, 409);
    }
  }
  for (const k of ["before_photos", "after_photos"]) {
    if (isOwner && k in jobPatch) return json({ error: "only the cleaner can add proof photos" }, 403);
    if (k in jobPatch && !(Array.isArray(jobPatch[k]) && (jobPatch[k] as unknown[]).every((u) => typeof u === "string" && u.includes(`/proofs/${callerId}/`)))) {
      return json({ error: `${k} must be your own proof uploads` }, 400);
    }
  }
  // 2. the job's OWN linked booking (never a client-supplied id), status fields only
  const bookingPatch = pick(bookingCols ?? {}, BOOKING_COLS);
  if ("status" in bookingPatch && !BOOKING_STATUSES.includes(String(bookingPatch.status))) {
    return json({ error: "bad booking status" }, 400);
  }
  if ("cancelled_by" in bookingPatch && bookingPatch.cancelled_by !== "cleaner") {
    return json({ error: "bad cancelled_by" }, 400);
  }

  if (Object.keys(jobPatch).length) {
    const { error: jErr } = await admin.from("jobs").update(jobPatch).eq("id", jobId);
    if (jErr) return json({ error: jErr.message }, 500);
  }

  if (job.booking_id && Object.keys(bookingPatch).length) {
    const { error: bErr } = await admin.from("bookings").update(bookingPatch).eq("id", job.booking_id);
    if (bErr) {
      // keep job + booking consistent: undo the job status flip before failing
      if ("status" in jobPatch) await admin.from("jobs").update({ status: job.status }).eq("id", jobId);
      return json({ error: bErr.message }, 500);
    }
  }

  // owner acted for staff: tell the staff member
  if (isOwner && job.cleaner_uid && (jobPatch.status === "approved" || jobPatch.status === "declined")) {
    const accepted = jobPatch.status === "approved";
    const title = accepted ? "Your company accepted a job for you" : "Your company declined a job";
    const text = accepted ? "Open it to see the address and time." : "You don't need to do anything.";
    await admin.from("notifications").insert({
      id: crypto.randomUUID(), user_id: job.cleaner_uid, audience: "agent", kind: accepted ? "job_assigned" : "job_declined_by_company",
      title, body: text, read: false, booking_id: job.booking_id ?? null, job_id: jobId, created_at: new Date().toISOString(),
    });
    await deliverAlert(admin, job.cleaner_uid, { audience: "agent", kind: "job_assigned", title, body: text, url: `/agent/job/${jobId}` });
  }

  // 3. notify the customer (insert into THEIR notifications row) + push
  if (notification && job.customer_uid) {
    const n = notification as Record<string, unknown>;
    let title = String(n.title ?? "Σιντερέλλα").slice(0, 120);
    let text = String(n.body ?? "").slice(0, 500);
    // job done: rebuild in the customer's language (the bell shows server text as-is)
    if (n.kind === "job_completed" && job.booking_id) {
      const [{ data: bk }, { data: u }] = await Promise.all([
        admin.from("bookings").select("cleaner_name, address_nickname").eq("id", job.booking_id).maybeSingle(),
        admin.from("users").select("lang").eq("id", job.customer_uid).maybeSingle(),
      ]);
      if (bk?.cleaner_name && bk.address_nickname) ({ title, body: text } = doneCopy(u?.lang ?? "en", bk.cleaner_name, bk.address_nickname));
    }
    await admin.from("notifications").insert({
      id: n.id,
      user_id: job.customer_uid,
      audience: "customer",
      kind: n.kind,
      title,
      body: text,
      read: false,
      booking_id: job.booking_id ?? null,
      job_id: jobId,
      created_at: new Date().toISOString(),
    });
    // the client emails the customer itself, so no server email here
    await deliverAlert(admin, job.customer_uid, {
      audience: "customer", kind: String(n.kind ?? ""), title, body: text, url: "/bookings", emailed: true,
    });
  }

  return json({ ok: true });
});
