import { DEFAULT_CONFIG, setConfig, type CleanerPerks, type FeePromo, type PlatformConfig } from "../data/platform";
import { supabase } from "./supabase";

// Admin-editable settings (platform_settings row, edited from the admin
// dashboard). Cached so the app starts with the last known values offline.
const KEY = "cind-platform-settings";
export const PLATFORM_CONFIG_EVENT = "cind-platform-config";

type Remote = Pick<PlatformConfig, "monetisationEnabled" | "commissionTiers" | "cleanerCommissionRate" | "proServiceFeeRate" | "propertyPriceEur" | "feePromos"> & { cleanerPerks?: Partial<CleanerPerks> };

function apply(r: Remote) {
  setConfig({
    ...DEFAULT_CONFIG,
    monetisationEnabled: r.monetisationEnabled,
    commissionTiers: r.commissionTiers,
    cleanerCommissionRate: Number(r.cleanerCommissionRate) || 0,
    proServiceFeeRate: Number(r.proServiceFeeRate) || 0,
    propertyPriceEur: Number.isFinite(Number(r.propertyPriceEur)) ? Number(r.propertyPriceEur) : DEFAULT_CONFIG.propertyPriceEur,
    feePromos: Array.isArray(r.feePromos) ? r.feePromos : [],
    cleanerPerks: { ...DEFAULT_CONFIG.cleanerPerks, ...(r.cleanerPerks ?? {}) },
  });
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
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const [settings, promos] = await Promise.all([
    supabase
      .from("platform_settings")
      .select("monetisation_enabled, commission_tiers, cleaner_commission_rate, pro_service_fee_rate, property_price_eur, rewards")
      .eq("id", 1)
      .maybeSingle(),
    supabase.from("fee_promos").select("label, starts_on, ends_on, rate, audience, alert_title, alert_body").gte("ends_on", yesterday).order("starts_on"),
  ]);
  const data = settings.data;
  if (settings.error || !data?.commission_tiers) return false;
  // business / company:<id> promos only touch company commission server-side
  const feePromos: FeePromo[] = (promos.data ?? []).filter((p) => p.audience === "customers" || p.audience === "cleaners").map((p) => ({
    startsOn: p.starts_on,
    endsOn: p.ends_on,
    rate: Number(p.rate) || 0,
    audience: p.audience === "cleaners" ? "cleaners" : "customers",
    label: p.label || undefined,
    alertTitle: p.alert_title || undefined,
    alertBody: p.alert_body || undefined,
  }));
  const r: Remote = {
    monetisationEnabled: !!data.monetisation_enabled,
    commissionTiers: data.commission_tiers,
    cleanerCommissionRate: Number(data.cleaner_commission_rate) || 0,
    proServiceFeeRate: Number(data.pro_service_fee_rate) || 0,
    propertyPriceEur: Number(data.property_price_eur ?? DEFAULT_CONFIG.propertyPriceEur),
    feePromos,
    cleanerPerks: (data.rewards as { cleanerPerks?: Partial<CleanerPerks> } | null)?.cleanerPerks ?? undefined,
  };
  const raw = JSON.stringify(r);
  const changed = localStorage.getItem(KEY) !== raw;
  localStorage.setItem(KEY, raw);
  apply(r);
  return changed;
}
