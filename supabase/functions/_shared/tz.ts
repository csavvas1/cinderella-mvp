// Europe/Nicosia UTC offset (hours, DST-aware) at a given instant.
export function nicosiaOffsetHours(atUtcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Nicosia", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(atUtcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return Math.round((asUtc - atUtcMs) / 3600e3);
}

// UTC ms for a Cyprus-local wall-clock time.
export function nicosiaLocalToUtc(y: number, m: number, d: number, hh: number, mm: number): number {
  const naive = Date.UTC(y, m - 1, d, hh, mm, 0);
  return naive - nicosiaOffsetHours(naive - 3 * 3600e3) * 3600e3;
}
