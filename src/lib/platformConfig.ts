import { DEFAULT_CONFIG, setConfig, type PlatformConfig } from "../data/platform";
import { supabase } from "./supabase";

// Admin-editable settings (platform_settings row, edited from the admin
// dashboard). Cached so the app starts with the last known values offline.
const KEY = "cind-platform-settings";
export const PLATFORM_CONFIG_EVENT = "cind-platform-config";

type Remote = Pick<PlatformConfig, "monetisationEnabled" | "commissionTiers">;

function apply(r: Remote) {
  setConfig({ ...DEFAULT_CONFIG, monetisationEnabled: r.monetisationEnabled, commissionTiers: r.commissionTiers });
}

export function applyCachedPlatformConfig(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return false;
    apply(JSON.parse(raw));
    return true;
  } catch {
    return false;
  }
}

// Resolves true when the server values differ from what was cached.
export async function refreshPlatformConfig(): Promise<boolean> {
  const { data, error } = await supabase
    .from("platform_settings")
    .select("monetisation_enabled, commission_tiers")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data?.commission_tiers) return false;
  const r: Remote = { monetisationEnabled: !!data.monetisation_enabled, commissionTiers: data.commission_tiers };
  const raw = JSON.stringify(r);
  const changed = localStorage.getItem(KEY) !== raw;
  localStorage.setItem(KEY, raw);
  apply(r);
  return changed;
}
