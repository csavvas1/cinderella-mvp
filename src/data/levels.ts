import { Award, CalendarDays, Flame, Home, Repeat, ShieldCheck, Sparkles, Star, Trophy, Users, type LucideIcon } from "lucide-react";

export type LevelNo = 1 | 2 | 3 | 4 | 5;

export interface LevelDef {
  no: LevelNo;
  name: string;
  /** Headline on the level-up overlay. */
  youre: string;
  jobs: number;
  rating: number;
  maxCancelRate?: number;
  req: string;
  perks: string[];
}

// Must match the thresholds in recompute_cleaner_stats() (supabase/engagement.sql).
export const LEVELS: LevelDef[] = [
  { no: 1, name: "Starter", youre: "You're a Starter", jobs: 0, rating: 0, req: "", perks: ['"New" tag so hosts give you a first try'] },
  { no: 2, name: "Rising", youre: "You're Rising", jobs: 10, rating: 4.5, req: "10+ jobs · rated 4.5+", perks: ['"Rising" tag on your profile', "A boost in search"] },
  { no: 3, name: "Pro", youre: "You're a Pro", jobs: 25, rating: 4.6, req: "25+ jobs · rated 4.6+", perks: ['"Pro" tag on your profile', "Higher in search"] },
  { no: 4, name: "Expert", youre: "You're an Expert", jobs: 40, rating: 4.7, req: "40+ jobs · rated 4.7+", perks: ['"Expert" tag on your profile', "Even higher in search", "Priority support from Cinderella", "Bigger invite bonus"] },
  { no: 5, name: "Royal", youre: "You're Royal", jobs: 100, rating: 4.8, maxCancelRate: 0.03, req: "100+ jobs · rated 4.8+ · under 3% cancellations", perks: ['"Royal" tag · top spot in search', "Lower Cinderella fee"] },
];

export type BadgeId =
  | "first_clean" | "cleans_10" | "cleans_50" | "cleans_100" | "cleans_250"
  | "streak_4" | "streak_12" | "streak_26"
  | "five_star_run" | "rock_solid" | "weekend_hero" | "turnover_pro" | "regulars" | "team_builder";

export interface CleanerProgress { fiveStarRun: number; rockSolidRun: number; weekend: number; turnover: number; regulars: number }

export interface CleanerStats {
  jobs: number;
  rating: number;
  reviews: number;
  cancels: number;
  cancelRate: number;
  level: LevelNo;
  levelSeen: LevelNo;
  streak: number;
  bestStreak: number;
  progress: CleanerProgress;
  /** When the level first reached Expert (4); ISO timestamp or null. */
  expertSince: string | null;
}

export interface Achievement { badge: BadgeId; earnedAt: number; seenAt: number | null }

export interface BadgeDef {
  id: BadgeId;
  name: string;
  desc: string;
  icon: LucideIcon;
  goal: number;
  /** Current value towards `goal`; null = no count shown (Team builder). */
  value: (s: CleanerStats) => number | null;
}

const jobsDesc = "Completed jobs milestones";
const streakDesc = "Week streak milestones";

// Must match award_cleaner_badges() and engagement_nightly() (supabase/engagement.sql).
export const BADGES: BadgeDef[] = [
  { id: "first_clean", name: "First clean", desc: "Complete your first job", icon: Sparkles, goal: 1, value: (s) => s.jobs },
  { id: "cleans_10", name: "10 cleans", desc: jobsDesc, icon: Award, goal: 10, value: (s) => s.jobs },
  { id: "cleans_50", name: "50 cleans", desc: jobsDesc, icon: Award, goal: 50, value: (s) => s.jobs },
  { id: "cleans_100", name: "100 cleans", desc: jobsDesc, icon: Trophy, goal: 100, value: (s) => s.jobs },
  { id: "cleans_250", name: "250 cleans", desc: jobsDesc, icon: Trophy, goal: 250, value: (s) => s.jobs },
  { id: "streak_4", name: "4-week streak", desc: streakDesc, icon: Flame, goal: 4, value: (s) => s.streak },
  { id: "streak_12", name: "12-week streak", desc: streakDesc, icon: Flame, goal: 12, value: (s) => s.streak },
  { id: "streak_26", name: "26-week streak", desc: streakDesc, icon: Flame, goal: 26, value: (s) => s.streak },
  { id: "five_star_run", name: "5-star run", desc: "10 five-star reviews in a row", icon: Star, goal: 10, value: (s) => s.progress.fiveStarRun },
  { id: "rock_solid", name: "Rock solid", desc: "25 jobs in a row with no cancellation by you", icon: ShieldCheck, goal: 25, value: (s) => s.progress.rockSolidRun },
  { id: "weekend_hero", name: "Weekend hero", desc: "10 jobs on Saturdays or Sundays", icon: CalendarDays, goal: 10, value: (s) => s.progress.weekend },
  { id: "turnover_pro", name: "Turnover pro", desc: "25 cleans of Airbnb / Booking properties", icon: Home, goal: 25, value: (s) => s.progress.turnover },
  { id: "regulars", name: "Regulars", desc: "5 different hosts book you again", icon: Repeat, goal: 5, value: (s) => s.progress.regulars },
  { id: "team_builder", name: "Team builder", desc: "A cleaner you invited completes their first good month", icon: Users, goal: 1, value: () => null },
];

export const badgeDef = (id: string) => BADGES.find((b) => b.id === id);

export const EMPTY_STATS: CleanerStats = {
  jobs: 0, rating: 0, reviews: 0, cancels: 0, cancelRate: 0, level: 1, levelSeen: 1, streak: 0, bestStreak: 0,
  progress: { fiveStarRun: 0, rockSolidRun: 0, weekend: 0, turnover: 0, regulars: 0 },
  expertSince: null,
};

export interface CleanerStatsRow {
  jobs: number; rating: number | string; reviews: number; cancels: number; cancel_rate: number | string;
  level: number; level_seen: number; streak: number; best_streak: number; progress: Partial<CleanerProgress> | null;
  expert_since?: string | null;
}
export interface AchievementRow { badge: string; earned_at: string; seen_at: string | null }

const asLevel = (n: number): LevelNo => (Math.min(5, Math.max(1, Math.round(Number(n) || 1))) as LevelNo);

export function rowToStats(r: CleanerStatsRow): CleanerStats {
  const p = r.progress ?? {};
  return {
    jobs: Number(r.jobs) || 0,
    rating: Number(r.rating) || 0,
    reviews: Number(r.reviews) || 0,
    cancels: Number(r.cancels) || 0,
    cancelRate: Number(r.cancel_rate) || 0,
    level: asLevel(r.level),
    levelSeen: asLevel(r.level_seen),
    streak: Number(r.streak) || 0,
    bestStreak: Number(r.best_streak) || 0,
    progress: {
      fiveStarRun: Number(p.fiveStarRun) || 0,
      rockSolidRun: Number(p.rockSolidRun) || 0,
      weekend: Number(p.weekend) || 0,
      turnover: Number(p.turnover) || 0,
      regulars: Number(p.regulars) || 0,
    },
    expertSince: r.expert_since ?? null,
  };
}

export function rowToAchievement(r: AchievementRow): Achievement | null {
  if (!badgeDef(r.badge)) return null;
  return { badge: r.badge as BadgeId, earnedAt: new Date(r.earned_at).getTime(), seenAt: r.seen_at ? new Date(r.seen_at).getTime() : null };
}

export function nextLevelInfo(s: CleanerStats) {
  const next = s.level < 5 ? LEVELS[s.level] : null;
  if (!next) return { next: null, jobsLeft: 0, ratingOk: true, cancelOk: true, jobsPct: 100 };
  return {
    next,
    jobsLeft: Math.max(0, next.jobs - s.jobs),
    ratingOk: s.rating >= next.rating,
    cancelOk: next.maxCancelRate == null || s.cancelRate < next.maxCancelRate,
    jobsPct: Math.min(100, Math.round((s.jobs / next.jobs) * 100)),
  };
}

/** Badges not yet earned, closest to done first; Team builder (no count) last. */
export function badgeProgress(s: CleanerStats, earned: Set<string>) {
  return BADGES.filter((b) => !earned.has(b.id))
    .map((def) => {
      const v = def.value(s);
      return { def, value: v == null ? null : Math.min(v, def.goal), ratio: v == null ? -1 : Math.min(v, def.goal) / def.goal };
    })
    .sort((a, b) => b.ratio - a.ratio);
}
