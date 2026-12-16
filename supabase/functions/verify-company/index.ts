// verify-company: owner/admin of a company re-runs the official registry + VIES check.
// Result is stored on companies.verification (clients can't write it; see company_verification.sql).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, overLimit, preflight, requireUser, serve } from "../_shared/http.ts";
import { companyForAdmin } from "../_shared/company.ts";
import { verifyCompany } from "../_shared/verify.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

serve("verify-company", async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  const uid = await requireUser(req, admin);
  if (!uid) return json({ error: "Sign in first" }, 401);
  const managed = await companyForAdmin(admin, uid);
  if (!managed) return json({ error: "No company" }, 404);
  if (await overLimit(admin, [[`verify-company:${managed.id}`, 3600, 30]])) return json({ error: "Too many checks. Try again later." }, 429);

  const { data: co, error } = await admin.from("companies")
    .select("legal_name, display_name, reg_no, vat_no, verification").eq("id", managed.id).single();
  if (error || !co) return json({ error: "No company" }, 404);
  if (co.verification?.status === "manual") return json({ verification: co.verification });

  const v = await verifyCompany(co);
  const { error: upErr } = await admin.from("companies").update({ verification: v }).eq("id", managed.id);
  if (upErr) return json({ error: upErr.message }, 500);
  return json({ verification: v });
});
