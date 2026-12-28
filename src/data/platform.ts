// ============================================================================
// Platform configuration — the single source of truth for every tunable
// business rule (commission, tiers, referral, booking gates).
//
// TODAY: the values live in DEFAULT_CONFIG below and are read through
// getConfig(). Everything in the app calls getConfig() — nothing reads raw
// constants — so when a backend + admin panel exist, only getConfig() changes
// (fetch the config from the server / cache it) and the rest of the app is
// untouched.
//
// An admin GUI must NEVER live in the customer/agent app. It is a separate,
// authenticated internal tool that writes this config to the backend. Every
// change should be audit-logged (who / when / old -> new) to satisfy the EU
// Platform-to-Business rules (terms must be disclosed + changes notified).
//
// LEGAL NOTE on commission tiers: different rates are fine ONLY when based on
// objective, published criteria anyone can qualify for (volume, account type,
// promo). NEVER vary by nationality / gender / age or any protected trait, and
// never cut secret per-person deals. Confirm with a Cyprus lawyer before live.
// ============================================================================

import { t } from "../lib/i18n";

export type AccountKind = "residential" | "business";

// A commission tier: applies when the customer's qualifying metric meets the
// threshold. Tiers are objective + published — the customer can see why they
// qualify. `minMonthlyHours` is the qualifying criterion (volume-based).
export interface CommissionTier {
  id: string;
  label: string;            // shown to customers, e.g. "Standard", "High volume"
  minMonthlyHours: number;  // qualify when month hours >= this (0 = base tier)
  rate: number;             // commission rate, e.g. 0.15
}

export interface FeePromo {
  startsOn: string; // YYYY-MM-DD, inclusive
  endsOn: string;
  rate: number;
  audience?: "customers" | "cleaners"; // customers = service fee, cleaners = payout commission
  label?: string;
  alertTitle?: string; // admin-set PromoBanner text; falls back to auto copy
  alertBody?: string;
}

export interface ReferralConfig {
  enabled: boolean;
  minHours: number;         // hours the referee must work that calendar month
  minRating: number;        // referee's min average rating
  mustBeVerified: boolean;
  maxCancellations: number; // max cleaner cancellations that month to stay eligible
  referrerShare: number;    // share of referee monthly pay paid to referrer
  refereeShare: number;     // share paid to the referee too
}

// Level perks with money attached; admin-editable (platform_settings.rewards.cleanerPerks).
export interface CleanerPerks {
  expertReferrerShare: number; // referrer share for Expert (4) and Royal (5) cleaners
  royalCommissionCut: number;  // taken off the cleaner commission for Royal; applied server-side
}

export interface BookingConfig {
  noticeHours: number;         // min hours' notice for auto-accept
}

export interface PlatformConfig {
  version: number;            // bump on every change (audit / cache-busting)
  // Master monetisation switch. FALSE = free launch: the app only connects
  // customers to cleaners. No payment is collected in the booking flow (prices
  // shown are what the customer pays the cleaner directly, no platform fee) and
  // no property subscription / channel billing is surfaced. TRUE = full billing
  // (platform commission on bookings + per-property subscription). All the
  // payment/subscription code stays intact either way — this only gates the UI
  // and the fee math, so flipping it on later needs no new build.
  monetisationEnabled: boolean;
  // Commission tiers per account kind. Evaluated high-threshold-first; the
  // first tier whose criterion is met wins. Always include a 0-hour base tier.
  commissionTiers: Record<AccountKind, CommissionTier[]>;
  // Deducted from the cleaner's payout (share of the cleaning price).
  cleanerCommissionRate: number;
  // Service fee for Pro customers; they pay the lower of this and their tier.
  proServiceFeeRate: number;
  // Monthly price (EUR) per property connected to the channel manager.
  propertyPriceEur: number;
  // Promotional rates by booking (creation) date, per audience; lowest active wins.
  feePromos: FeePromo[];
  referral: ReferralConfig;
  booking: BookingConfig;
  cleanerPerks: CleanerPerks;
}

// ---- DEFAULT (ships in the bundle; replaced by backend config when live) ----
export const DEFAULT_CONFIG: PlatformConfig = {
  version: 1,
  // free launch: connect-only, no money collected in-app. Flip to true (or push
  // a backend config) when going paid.
  monetisationEnabled: false,
  commissionTiers: {
    residential: [
      { id: "res-vol", label: t("High volume"), minMonthlyHours: 140, rate: 0 },
      { id: "res-base", label: t("Standard"), minMonthlyHours: 0, rate: 0 },
    ],
    business: [
      // commercial accounts get a lower rate to win B2B cleaning contracts
      { id: "biz-base", label: t("Business"), minMonthlyHours: 0, rate: 0 },
    ],
  },
  cleanerCommissionRate: 0,
  proServiceFeeRate: 0,
  propertyPriceEur: 14.99,
  feePromos: [],
  referral: {
    enabled: true,
    minHours: 80,
    minRating: 4.0,
    mustBeVerified: true,
    maxCancellations: 3,
    referrerShare: 0.025,
    refereeShare: 0.025,
  },
  booking: {
    noticeHours: 2,
  },
  cleanerPerks: { expertReferrerShare: 0.035, royalCommissionCut: 0.01 },
};

// ---- config access (the backend swap seam) --------------------------------
// Allows an override to be injected (e.g. fetched from the backend at startup
// and set once). Until then it returns the bundled default.
let activeConfig: PlatformConfig = DEFAULT_CONFIG;

export function getConfig(): PlatformConfig {
  return activeConfig;
}

// Called once at app startup after fetching server config (future). Keeping it
// here means the admin-panel/backend path doesn't touch any screen.
export function setConfig(cfg: PlatformConfig): void {
  activeConfig = cfg;
}

// Master monetisation switch (see PlatformConfig.monetisationEnabled). When
// false the app is connect-only: no platform fee on bookings, no subscription /
// channel billing surfaced. UI reads this to hide payment + subscription bits.
export function monetisationEnabled(): boolean {
  return getConfig().monetisationEnabled;
}

// Signed-in customer's Pro status (server truth is users.pro); set by the store
// so every priceJob caller gets the Pro service fee without passing it around.
let customerPro = false;
export function setCustomerPro(pro: boolean): void {
  customerPro = pro;
}

// Signed-in customer's account kind (business when users.business_customer is set).
let customerKind: AccountKind = "residential";
export function setCustomerKind(kind: AccountKind): void {
  customerKind = kind;
}

// ---- card expiry monitoring -------------------------------------------------
// Parse "MM/YY" and classify so the UI can flag expired / soon-to-expire cards.
export function cardExpiryStatus(mmYY?: string): "none" | "ok" | "soon" | "expired" {
  if (!mmYY) return "none";
  const m = mmYY.match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!m) return "none";
  const month = +m[1], yy = +m[2];
  if (month < 1 || month > 12) return "none";
  const exp = new Date(2000 + yy, month, 0, 23, 59, 59); // last day of expiry month
  const now = new Date();
  if (exp < now) return "expired";
  const days = (exp.getTime() - now.getTime()) / 86400000;
  return days <= 60 ? "soon" : "ok";
}

// ---- commission ------------------------------------------------------------
// Pick the commission rate for a job given the account kind and the customer's
// hours booked so far that month (volume tiers). Highest threshold met wins.
export function commissionRate(
  accountKind: AccountKind = customerKind,
  monthlyHours = 0
): number {
  const rate = regularCommissionRate(accountKind, monthlyHours);
  const promo = activeFeePromo();
  return promo ? Math.min(rate, promo.rate) : rate;
}

// Tier/Pro rate before any promo — used to show what the promo saves.
export function regularCommissionRate(
  accountKind: AccountKind = customerKind,
  monthlyHours = 0
): number {
  const tiers = getConfig().commissionTiers[accountKind] ?? getConfig().commissionTiers.residential;
  const sorted = [...tiers].sort((a, b) => b.minMonthlyHours - a.minMonthlyHours);
  const tier = sorted.find((t) => monthlyHours >= t.minMonthlyHours) ?? sorted[sorted.length - 1];
  return customerPro ? Math.min(tier.rate, getConfig().proServiceFeeRate) : tier.rate;
}

// Lowest promo whose window covers today in Cyprus (mirrors the booking trigger).
export function activeFeePromo(audience: "customers" | "cleaners" = "customers"): FeePromo | null {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia" }).format(new Date());
  return (getConfig().feePromos ?? [])
    .filter((p) => (p.audience ?? "customers") === audience && p.startsOn <= today && today <= p.endsOn)
    .sort((a, b) => a.rate - b.rate)[0] ?? null;
}

// Share of the cleaning price kept by the platform from the cleaner's payout.
export function cleanerCommissionRate(): number {
  if (!getConfig().monetisationEnabled) return 0;
  const rate = getConfig().cleanerCommissionRate;
  const promo = activeFeePromo("cleaners");
  return promo ? Math.min(rate, promo.rate) : rate;
}

// What the cleaner receives for a job priced at `gross` (mirrors enforce_job_price).
export function cleanerNet(gross: number): number {
  return +(gross - +(gross * cleanerCommissionRate()).toFixed(2)).toFixed(2);
}

// Hours the customer already booked in dateISO's month — mirrors the
// enforce_booking_price trigger so the shown fee matches the charged one.
export function customerMonthHours(
  bookings: { id: string; date: string; durationHours: number; status: string }[],
  dateISO: string,
  excludeId?: string
): number {
  const m = (dateISO || "").slice(0, 7);
  return bookings
    .filter((b) => b.id !== excludeId && b.date?.slice(0, 7) === m && b.status !== "cancelled" && b.status !== "declined")
    .reduce((s, b) => s + (b.durationHours || 0), 0);
}

// The next (better = lower-rate) commission tier the customer can still unlock
// this month, plus the current tier. Returns next=null when already at the best.
export function nextCommissionTier(
  accountKind: AccountKind = customerKind,
  monthlyHours = 0
): { current: CommissionTier; next: CommissionTier | null; hoursToNext: number } {
  const tiers = getConfig().commissionTiers[accountKind] ?? getConfig().commissionTiers.residential;
  const byThresh = [...tiers].sort((a, b) => a.minMonthlyHours - b.minMonthlyHours);
  const current = [...byThresh].reverse().find((t) => monthlyHours >= t.minMonthlyHours) ?? byThresh[0];
  // candidate higher tiers = lower rate than current, threshold above current hours
  const next = byThresh
    .filter((t) => t.rate < current.rate && t.minMonthlyHours > monthlyHours)
    .sort((a, b) => a.minMonthlyHours - b.minMonthlyHours)[0] ?? null;
  const hoursToNext = next ? Math.max(0, next.minMonthlyHours - monthlyHours) : 0;
  return { current, next, hoursToNext };
}

// Price a job (mirrors enforce_booking_price). `basePay` = rate × hours.
//   cleanerPay        = basePay                    (cleaning price on the booking)
//   commission        = basePay × service-fee rate (paid by customer on top)
//   customerTotal     = basePay + commission
//   cleanerCommission = basePay × cleaner rate     (deducted from the payout)
//   cleanerNet        = basePay - cleanerCommission (what the cleaner receives)
export function priceJob(
  basePay: number,
  accountKind: AccountKind = customerKind,
  monthlyHours = 0
) {
  const cleanerPay = +basePay.toFixed(2);
  // free launch: no platform fee — the customer pays the cleaner directly, so
  // commission is 0 and the total equals the cleaner's pay.
  if (!getConfig().monetisationEnabled) {
    return { basePay: cleanerPay, cleanerPay, commission: 0, regularCommission: 0, customerTotal: cleanerPay, rate: 0, cleanerCommission: 0, cleanerNet: cleanerPay };
  }
  const rate = commissionRate(accountKind, monthlyHours);
  const commission = +(basePay * rate).toFixed(2);
  const regularCommission = +(basePay * regularCommissionRate(accountKind, monthlyHours)).toFixed(2);
  const customerTotal = +(basePay + commission).toFixed(2);
  const net = cleanerNet(cleanerPay);
  return { basePay: cleanerPay, cleanerPay, commission, regularCommission, customerTotal, rate, cleanerCommission: +(cleanerPay - net).toFixed(2), cleanerNet: net };
}

// ---- back-compat shims -----------------------------------------------------
// Existing imports keep working; all now derive from getConfig().
export const COMMISSION_RATE = DEFAULT_CONFIG.commissionTiers.residential
  .find((t) => t.minMonthlyHours === 0)!.rate;

// REFERRAL is read in several screens; expose the live referral config.
export const REFERRAL = getConfig().referral;

// Calendar-month key, e.g. "2026-05", from an ISO date string.
export function monthKey(dateISO: string): string {
  return (dateISO || "").slice(0, 7);
}

// ---- cancellation tracking -------------------------------------------------
// Current calendar-month key from the clock (for "this month" counters).
export function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// How many cleaner-initiated cancellations (accepted-job backouts) happened in a
// given month. Declining a still-pending request is NOT a cancellation and is
// intentionally excluded (jobs only carry cleanerCancelledAt for real backouts).
export function cleanerCancellationsInMonth(
  jobs: { cleanerCancelledAt?: number }[],
  month = currentMonthKey()
): number {
  return jobs.filter((j) => {
    if (!j.cleanerCancelledAt) return false;
    const d = new Date(j.cleanerCancelledAt);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` === month;
  }).length;
}

// Reliability figure shown to customers: what share of a cleaner's committed
// jobs (completed + cancelled-by-them) they backed out of. Returns null when
// there's too little history to be meaningful.
export function cleanerCancelRate(
  completed: number,
  cancelled: number
): { rate: number; total: number } | null {
  const total = completed + cancelled;
  if (total < 3) return null; // not enough history to judge
  return { rate: cancelled / total, total };
}
