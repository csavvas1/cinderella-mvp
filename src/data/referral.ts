import type { Job } from "../types";
import type { CleanerStats } from "./levels";
import { getConfig, monthKey, priceJob } from "./platform";
import { t } from "../lib/i18n";

// A cleaner's performance for ONE calendar month, used to decide whether the
// referral reward unlocks that month.
export interface MonthlyPerf {
  month: string;       // "2026-05"
  hours: number;
  earnings: number;    // net pay the cleaner took home that month
  avgRating: number;   // their average rating over the month (or current avg)
  verified: boolean;
  cancellations: number; // cleaner-initiated cancellations that month
}

export interface ReferralReward {
  month: string;
  eligible: boolean;
  reasons: string[];   // why NOT eligible (empty when eligible)
  refereeEarnings: number;
  referrerReward: number; // paid to the person who referred
  refereeReward: number;  // bonus paid to the referred cleaner
  hours: number;
  avgRating: number;
  cancellations: number;
}

// Aggregate a referred cleaner's completed jobs into per-month performance.
// `ratingFor` supplies the cleaner's average rating (until per-month ratings
// exist we pass their overall average).
export function monthlyPerformance(
  refereeJobs: Job[],
  verified: boolean,
  avgRating: number
): Record<string, MonthlyPerf> {
  const out: Record<string, MonthlyPerf> = {};
  const ensure = (m: string) =>
    (out[m] ??= { month: m, hours: 0, earnings: 0, avgRating, verified, cancellations: 0 });
  for (const j of refereeJobs) {
    // count a cleaner-initiated cancellation in the month it happened
    if (j.cleanerCancelledAt) {
      const cd = new Date(j.cleanerCancelledAt);
      ensure(`${cd.getFullYear()}-${String(cd.getMonth() + 1).padStart(2, "0")}`).cancellations += 1;
    }
    if (j.status !== "completed") continue;
    const m = monthKey(j.date);
    if (!m) continue;
    const pay = j.cleanerPay ?? priceJob(j.ratePerHour * j.durationHours).cleanerPay;
    const cur = ensure(m);
    cur.hours += j.durationHours;
    cur.earnings = +(cur.earnings + pay).toFixed(2);
  }
  return out;
}

// Decide the reward for a single month from that month's performance.
export function rewardForMonth(perf: MonthlyPerf, share = getConfig().referral.referrerShare): ReferralReward {
  const R = getConfig().referral;
  const reasons: string[] = [];
  if (!R.enabled) reasons.push(t("Referrals disabled"));
  if (R.mustBeVerified && !perf.verified) reasons.push(t("Cleaner not verified"));
  if (perf.hours < R.minHours) reasons.push(t("{hours}/{min}h worked", { hours: perf.hours, min: R.minHours }));
  if (perf.avgRating < R.minRating) reasons.push(t("Rating {rating} < {min}", { rating: perf.avgRating.toFixed(2), min: R.minRating.toFixed(2) }));
  if (perf.cancellations > R.maxCancellations)
    reasons.push(t("{n} cancellations (max {max})", { n: perf.cancellations, max: R.maxCancellations }));
  const eligible = reasons.length === 0;
  return {
    month: perf.month,
    eligible,
    reasons,
    refereeEarnings: perf.earnings,
    referrerReward: eligible ? +(perf.earnings * share).toFixed(2) : 0,
    refereeReward: eligible ? +(perf.earnings * R.refereeShare).toFixed(2) : 0,
    hours: perf.hours,
    avgRating: perf.avgRating,
    cancellations: perf.cancellations,
  };
}

// Referrer share for a month ("2026-05"). Expert (4) and Royal (5) get the bigger
// share for months starting on/after the Cyprus month they first reached Expert;
// same rule as supabase/functions/statements.
export function referrerShareFor(month: string, stats: CleanerStats | null): number {
  const C = getConfig();
  if (!stats || stats.level < 4 || !stats.expertSince) return C.referral.referrerShare;
  const from = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia", year: "numeric", month: "2-digit" })
    .format(new Date(stats.expertSince)).slice(0, 7);
  return month >= from ? C.cleanerPerks.expertReferrerShare : C.referral.referrerShare;
}

// Generate a stable, human-typable referral code from an email/name.
export function makeReferralCode(seed: string): string {
  const base = seed.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 4) || "CLNR";
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return base + (h % 10000).toString().padStart(4, "0");
}
