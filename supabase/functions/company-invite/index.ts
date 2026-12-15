// company-invite: a company owner or admin adds staff by email.
// POST { action: "create", firstName, lastName, email, phone, role?: "cleaner" | "admin" }
// Only the owner can invite (or revoke invites for) admins.
//      { action: "resend" | "revoke", inviteId }
// The invite link carries a random token; only its sha256 is stored.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, overLimit, preflight, requireUser, serve } from "../_shared/http.ts";
import { sendEmail, SITE_URL, type EmailPayload } from "../_shared/email.ts";
import { companyForAdmin } from "../_shared/company.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function emailExists(email: string): Promise<boolean> {
  const { data } = await admin.from("users").select("id").ilike("email", email).limit(1);
  return !!data?.length;
}

// Invitees have no user row yet, so serviceEmail can't be used. Test companies
// (owner.is_test) and EMAIL_DRY_RUN=1 only log the payload.
async function sendInvite(to: string, firstName: string, company: string, token: string, dryRun: boolean, role: string) {
  const subject = `${company} added you to Cinderella`;
  const payload: EmailPayload = {
    greeting: firstName ? `Hi ${firstName},` : undefined,
    heading: `Join ${company} on Cinderella`,
    intro: role === "admin"
      ? `${company} added you as an admin, so you can help manage the team, jobs and calendar. Set your password to get started. The link works for 7 days.`
      : `${company} added you as a cleaner. Set your password to get your work app. The link works for 7 days.`,
    cta: { label: "Set up my account", url: `${SITE_URL}/?invite=${encodeURIComponent(token)}` },
    note: "If you weren't expecting this, you can ignore this email.",
  };
  if (dryRun || Deno.env.get("EMAIL_DRY_RUN") === "1") {
    console.log("[invite-email dry-run]", JSON.stringify({ to, subject, payload: { ...payload, cta: { label: payload.cta?.label, url: `${SITE_URL}/?invite=<token>` } } }));
    return "dry_run";
  }
  const r = await sendEmail(to, subject, payload);
  return r.ok ? "sent" : "failed";
}

serve("company-invite", async (req) => {
  const pf = preflight(req); if (pf) return pf;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const uid = await requireUser(req, admin);
  if (!uid) return json({ error: "not authenticated" }, 401);

  const company = await companyForAdmin(admin, uid);
  if (!company) return json({ error: "Register your company first." }, 403);
  if (company.status !== "approved") return json({ error: "Your company must be approved before you add staff." }, 403);
  const { data: owner } = await admin.from("users").select("is_test").eq("id", company.owner_id).maybeSingle();
  const dryRun = !!(owner as { is_test?: boolean } | null)?.is_test;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const action = String(body.action ?? "");

  if (action === "create") {
    if (await overLimit(admin, [[`company-invite:${company.id}`, 3600, 30]])) return json({ error: "Too many invites. Try again later." }, 429);
    const email = String(body.email ?? "").trim().toLowerCase();
    const firstName = String(body.firstName ?? "").trim().slice(0, 60);
    const lastName = String(body.lastName ?? "").trim().slice(0, 60);
    const phone = String(body.phone ?? "").trim().slice(0, 30);
    const role = body.role === "admin" ? "admin" : "cleaner";
    if (role === "admin" && !company.isOwner) return json({ error: "Only the owner can add admins." }, 403);
    if (!firstName || !lastName) return json({ error: "Enter a first and last name." }, 400);
    if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email." }, 400);
    if (phone.replace(/\D/g, "").length < 8) return json({ error: "Enter a valid phone number." }, 400);
    if (await emailExists(email)) return json({ error: "This email already has a Cinderella account. Use a different email." }, 409);
    const token = newToken();
    const { data: inv, error } = await admin.from("company_invites").insert({
      company_id: company.id, email, first_name: firstName, last_name: lastName, phone, role, token_hash: await sha256(token),
    }).select("id, email, first_name, last_name, phone, role, expires_at, created_at").single();
    if (error) {
      if (error.code === "23505") return json({ error: "You already invited this email." }, 409);
      return json({ error: error.message }, 500);
    }
    const sent = await sendInvite(email, firstName, company.display_name, token, dryRun, role);
    return json({ ok: true, invite: inv, email: sent });
  }

  if (action === "resend" || action === "revoke") {
    const id = String(body.inviteId ?? "");
    const { data: inv } = await admin.from("company_invites").select("id, email, first_name, role, accepted_at, revoked_at")
      .eq("id", id).eq("company_id", company.id).maybeSingle();
    if (!inv || inv.accepted_at || inv.revoked_at) return json({ error: "This invite is no longer open." }, 404);
    if (inv.role === "admin" && !company.isOwner) return json({ error: "Only the owner can manage admin invites." }, 403);
    if (action === "revoke") {
      await admin.from("company_invites").update({ revoked_at: new Date().toISOString() }).eq("id", id);
      return json({ ok: true });
    }
    if (await overLimit(admin, [[`company-invite:${company.id}`, 3600, 30]])) return json({ error: "Too many invites. Try again later." }, 429);
    const token = newToken();
    const expires = new Date(Date.now() + 7 * 86400_000).toISOString();
    await admin.from("company_invites").update({ token_hash: await sha256(token), expires_at: expires }).eq("id", id);
    const sent = await sendInvite(inv.email, inv.first_name, company.display_name, token, dryRun, inv.role);
    return json({ ok: true, expires_at: expires, email: sent });
  }

  return json({ error: "unknown action" }, 400);
});
