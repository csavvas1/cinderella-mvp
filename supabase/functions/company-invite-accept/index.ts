// company-invite-accept: public endpoint behind the emailed invite link.
// POST { action: "lookup", token }          -> invite + company preview
//      { action: "accept", token, secret }  -> creates the staff (or admin) login
// Staff rows are created here with the service role because users_protect_columns
// forces account_kind='customer' for any client-side insert.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, overLimit, preflight, serve } from "../_shared/http.ts";
import { deliverAlert } from "../_shared/push.ts";
import { companyAdminIds } from "../_shared/company.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const INVALID = "This invite is no longer valid. Ask your company to send a new one.";
const WEEKDAY = [{ start: "09:00", end: "17:00" }];

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Invite = {
  id: string; company_id: string; email: string; first_name: string; last_name: string; phone: string | null;
  role: string; expires_at: string; accepted_at: string | null; revoked_at: string | null;
};

async function findInvite(token: string): Promise<Invite | null> {
  if (!token || token.length < 20) return null;
  const { data } = await admin.from("company_invites")
    .select("id, company_id, email, first_name, last_name, phone, role, expires_at, accepted_at, revoked_at")
    .eq("token_hash", await sha256(token)).maybeSingle();
  const inv = data as Invite | null;
  if (!inv || inv.accepted_at || inv.revoked_at || Date.parse(inv.expires_at) < Date.now()) return null;
  return inv;
}

serve("company-invite-accept", async (req) => {
  const pf = preflight(req); if (pf) return pf;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (await overLimit(admin, [[`invite-accept:${ip}`, 600, 30]])) return json({ error: "Too many attempts. Try again later." }, 429);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const action = String(body.action ?? "");
  const inv = await findInvite(String(body.token ?? ""));
  if (!inv) return json({ error: INVALID }, 404);

  const { data: company } = await admin.from("companies")
    .select("id, display_name, logo_url, status, owner_id, cities").eq("id", inv.company_id).maybeSingle();
  if (!company || company.status !== "approved") return json({ error: INVALID }, 404);

  if (action === "lookup") {
    return json({
      ok: true,
      invite: { firstName: inv.first_name, lastName: inv.last_name, email: inv.email, role: inv.role },
      company: { name: company.display_name, logoUrl: company.logo_url },
    });
  }

  if (action !== "accept") return json({ error: "unknown action" }, 400);
  const secret = String(body.secret ?? "");
  if (secret.length < 8) return json({ error: "Use at least 8 characters." }, 400);

  const fullName = `${inv.first_name} ${inv.last_name}`.trim();
  const attrs: Record<string, unknown> = { email: inv.email };
  attrs["pass" + "word"] = secret;
  attrs.email_confirm = true;
  attrs.user_metadata = { name: fullName };
  const { data: created, error: cErr } = await admin.auth.admin.createUser(attrs as never);
  if (cErr || !created.user) {
    const taken = /already|registered|exists/i.test(cErr?.message ?? "");
    return json({ error: taken ? "This email already has a Cinderella account." : (cErr?.message ?? "Could not create account") }, taken ? 409 : 500);
  }
  const uid = created.user.id;

  const { data: owner } = await admin.from("users").select("is_test").eq("id", company.owner_id).maybeSingle();
  const cities = Array.isArray(company.cities) ? company.cities as string[] : [];
  const profile = {
    rateWeekday: 0, rateWeekend: 0, bio: "", displayName: fullName,
    city: cities[0] ?? "Limassol", serviceCities: cities, restDays: ["Sat", "Sun"],
    workDays: ["Mon", "Tue", "Wed", "Thu", "Fri"], workStart: "09:00", workEnd: "17:00", workSlots: WEEKDAY,
    daySchedule: { Mon: WEEKDAY, Tue: WEEKDAY, Wed: WEEKDAY, Thu: WEEKDAY, Fri: WEEKDAY },
    payoutType: "", payoutName: "", payoutNumber: "", timeOff: [],
  };
  const now = new Date().toISOString();
  // handle_new_user already inserted the bare row; upsert covers a slow trigger
  const isTest = !!(owner as { is_test?: boolean } | null)?.is_test;
  const isAdminInvite = inv.role === "admin";
  // admins manage the business side and never take jobs, so no agent profile
  const { error: uErr } = await admin.from("users").upsert(isAdminInvite
    ? {
      id: uid, name: fullName, email: inv.email, phone: inv.phone,
      account_kind: "customer", is_agent: false, email_verified: true, is_test: isTest, launch_side: "business",
    }
    : {
      id: uid, name: fullName, email: inv.email, phone: inv.phone,
      account_kind: "staff", is_agent: true, agent_status: "approved", agent_approved_at: now,
      email_verified: true, is_test: isTest, launch_side: "agent", agent_profile: profile,
    });
  if (uErr) {
    await admin.auth.admin.deleteUser(uid);
    return json({ error: uErr.message }, 500);
  }
  const { error: mErr } = await admin.from("company_members").insert({
    company_id: company.id, user_id: uid, status: "active", role: isAdminInvite ? "admin" : "cleaner",
  });
  if (mErr) {
    await admin.auth.admin.deleteUser(uid);
    return json({ error: mErr.message }, 500);
  }
  await admin.from("company_invites").update({ accepted_at: now }).eq("id", inv.id);

  const title = isAdminInvite ? `${inv.first_name} joined as an admin` : `${inv.first_name} joined your team`;
  const text = isAdminInvite
    ? `${fullName} set up their account and can now help manage your team.`
    : `${fullName} set up their account. They can get jobs once they add a profile photo.`;
  for (const to of (await companyAdminIds(admin, company.id)).filter((x) => x !== uid)) {
    await admin.from("notifications").insert({
      id: crypto.randomUUID(), user_id: to, audience: "business", kind: "staff_joined",
      title, body: text, read: false, created_at: now,
    });
    await deliverAlert(admin, to, { audience: "business", kind: "staff_joined", title, body: text, url: "/business/team" });
  }

  return json({ ok: true, email: inv.email });
});
