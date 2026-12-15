// Who manages a company: the owner plus any active admin members.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export interface ManagedCompany { id: string; display_name: string; owner_id: string; status: string; logo_url: string | null; isOwner: boolean }

const COLS = "id, display_name, owner_id, status, logo_url";

export async function companyForAdmin(admin: SupabaseClient, uid: string): Promise<ManagedCompany | null> {
  const { data: owned } = await admin.from("companies").select(COLS).eq("owner_id", uid).maybeSingle();
  if (owned) return { ...(owned as Omit<ManagedCompany, "isOwner">), isOwner: true };
  const { data: mem } = await admin.from("company_members").select("company_id")
    .eq("user_id", uid).eq("status", "active").eq("role", "admin").maybeSingle();
  if (!mem) return null;
  const { data: co } = await admin.from("companies").select(COLS).eq("id", mem.company_id).maybeSingle();
  return co ? { ...(co as Omit<ManagedCompany, "isOwner">), isOwner: false } : null;
}

export async function isCompanyAdmin(admin: SupabaseClient, companyId: string, uid: string): Promise<boolean> {
  const { data: co } = await admin.from("companies").select("owner_id").eq("id", companyId).maybeSingle();
  if (!co) return false;
  if (co.owner_id === uid) return true;
  const { data: m } = await admin.from("company_members").select("user_id")
    .eq("company_id", companyId).eq("user_id", uid).eq("status", "active").eq("role", "admin").maybeSingle();
  return !!m;
}

export async function companyAdminIds(admin: SupabaseClient, companyId: string): Promise<string[]> {
  const [{ data: co }, { data: mems }] = await Promise.all([
    admin.from("companies").select("owner_id").eq("id", companyId).maybeSingle(),
    admin.from("company_members").select("user_id").eq("company_id", companyId).eq("status", "active").eq("role", "admin"),
  ]);
  const ids = [co?.owner_id, ...(mems ?? []).map((m) => m.user_id)].filter((x): x is string => !!x);
  return [...new Set(ids)];
}
