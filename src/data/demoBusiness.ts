import type { Job } from "../types";
import type { Company } from "../lib/company";
import { priceJob } from "./platform";

// Local-only demo accounts for walking through the business flows.
export const BIZ_DEMO_EMAIL = "demo-business@cinderella.cy";
export const STAFF_DEMO_EMAIL = "demo-staff@cinderella.cy";
export const SIGNUP_DEMO_EMAIL = "demo-signup@cinderella.cy";
export const DEMO_COMPANY_ID = "demo-company";

const iso = (dayOffset: number) => {
  const t = new Date();
  const x = new Date(t.getFullYear(), t.getMonth(), t.getDate() + dayOffset);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

const LOGO = "data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#6d5dfc"/><path d="M20 40c4 4 20 4 24-4M22 26h.01M42 26h.01" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none"/></svg>`,
);

export const demoStaffTimeOff = () => [{ from: iso(10), to: iso(12) }];

export function demoCompany(): Company {
  return {
    id: DEMO_COMPANY_ID,
    legalName: "Sparkle Cleaning Ltd",
    displayName: "Sparkle Cleaning",
    regNo: "HE 412233",
    vatNo: "CY10412233X",
    logoUrl: LOGO,
    cities: ["Limassol", "Larnaca"],
    rateCard: { weekday: 12, weekend: 14 },
    payout: { iban: "CY17002001280000001200527600", holder: "Sparkle Cleaning Ltd" },
    status: "approved",
    approvedAt: new Date(Date.now() - 30 * 86400_000).toISOString(),
  };
}

export const DEMO_STAFF = [
  { userId: STAFF_DEMO_EMAIL, name: "Elena Charalambous" },
  { userId: "demo-staff-maria", name: "Maria Ioannou" },
  { userId: "demo-staff-andreas", name: "Andreas Kyprianou" },
  { userId: "demo-staff-kostas", name: "Kostas Demetriou" },
];

function job(id: string, day: number, time: string, hours: number, staff: number, status: Job["status"], extra: Partial<Job> = {}): Job {
  const rate = day % 7 === 5 || day % 7 === 6 ? 14 : 12;
  const s = DEMO_STAFF[staff];
  return {
    id, customerName: extra.customerName ?? "Andreas Pavlou", customerPhone: "+357 99 123456",
    type: "Short-let", address: "12 Amathus Ave, Limassol", date: iso(day), time, durationHours: hours,
    ratePerHour: rate, cleanerPay: priceJob(rate * hours).cleanerPay,
    bedrooms: 2, bathrooms: 1, kitchens: 1, commonRooms: 1, distanceFromHomeKm: 3.1, distanceFromPrevKm: null,
    status, cleanerUid: s.userId, cleanerName: s.name, companyId: DEMO_COMPANY_ID, customerUid: "demo-customer",
    alertedAt: status === "pending" ? Date.now() - 12 * 60_000 : Date.now() - 2 * 86400_000,
    ...extra,
  };
}

export function demoCompanyJobs(): Job[] {
  return [
    job("dj1", 0, "09:00", 3, 0, "approved", { customerName: "Christina Hadji", address: "8 Makariou Ave, Limassol", type: "Residential" }),
    job("dj2", 0, "14:00", 2, 1, "approved", { customerName: "Nikos Georgiou", address: "Office 4, Nikis Court, Limassol", type: "Office" }),
    job("dj3", 1, "10:00", 3, 0, "pending", { customerName: "Sophie Laurent" }),
    job("dj4", 1, "11:00", 4, 1, "pending", { customerName: "George Michael", address: "22 Finikoudes, Larnaca" }),
    job("dj5", 2, "09:30", 2, 2, "approved", { customerName: "Katerina Neophytou", type: "Residential", address: "5 Ledras St, Limassol" }),
    job("dj6", 3, "12:00", 3, 0, "modified", { customerName: "Andreas Pavlou", prevTime: "10:00", modifiedNote: "Guest checks out later" } as Partial<Job>),
    job("dj7", 4, "10:00", 5, 1, "approved", { customerName: "Marina Bay Rentals", type: "Short-let", address: "Marina Loft 3, Limassol" }),
    job("dj8", 6, "15:00", 2, 0, "approved", { customerName: "Petros Antoniou", type: "Residential" }),
    job("dj9", 2, "16:00", 2, 1, "cancelled", { customerName: "Helen Ward", cancelledAt: Date.now() - 3600_000 }),
    job("dj10", -1, "10:00", 3, 0, "completed", { customerName: "Christina Hadji", type: "Residential" }),
    job("dj11", -2, "09:00", 4, 1, "completed", { customerName: "Marina Bay Rentals" }),
    job("dj12", -3, "13:00", 2, 0, "completed", { customerName: "Nikos Georgiou", type: "Office" }),
    job("dj13", -5, "11:00", 3, 2, "completed", { customerName: "Sophie Laurent" }),
  ];
}

const sched = { Mon: [{ start: "08:00", end: "16:00" }], Tue: [{ start: "08:00", end: "16:00" }], Wed: [{ start: "08:00", end: "16:00" }], Thu: [{ start: "08:00", end: "16:00" }], Fri: [{ start: "08:00", end: "14:00" }] };

export function demoTeamSeed() {
  const now = Date.now();
  const at = (d: number) => new Date(now + d * 86400_000).toISOString();
  return {
    staff: [
      { userId: STAFF_DEMO_EMAIL, name: "Elena Charalambous", email: "elena@sparkle.cy", phone: "+357 99 111222", photoUrl: null, state: "live" as const, pausedAt: null, daySchedule: sched, timeOff: [{ from: iso(10), to: iso(12) }], rateOverride: null, upcoming: 4, joinedAt: at(-60), removedAt: null },
      { userId: "demo-staff-maria", name: "Maria Ioannou", email: "maria@sparkle.cy", phone: "+357 99 333444", photoUrl: null, state: "live" as const, pausedAt: null, daySchedule: { ...sched, Sat: [{ start: "09:00", end: "13:00" }] }, timeOff: [], rateOverride: { weekday: 13, weekend: 15 }, upcoming: 3, joinedAt: at(-45), removedAt: null },
      { userId: "demo-staff-andreas", name: "Andreas Kyprianou", email: "andreas@sparkle.cy", phone: "+357 99 555666", photoUrl: null, state: "paused" as const, pausedAt: at(-2), daySchedule: sched, timeOff: [], rateOverride: null, upcoming: 1, joinedAt: at(-30), removedAt: null },
      { userId: "demo-staff-kostas", name: "Kostas Demetriou", email: "kostas@sparkle.cy", phone: null, photoUrl: null, state: "setting_up" as const, pausedAt: null, daySchedule: {}, timeOff: [], rateOverride: null, upcoming: 0, joinedAt: at(-1), removedAt: null },
      { userId: "demo-staff-sofia", name: "Sofia Pericleous", email: "sofia@sparkle.cy", phone: null, photoUrl: null, state: "removed" as const, pausedAt: null, daySchedule: {}, timeOff: [], rateOverride: null, upcoming: 0, joinedAt: at(-90), removedAt: at(-20) },
    ],
    invites: [
      { id: "demo-inv-1", email: "nicole@sparkle.cy", first_name: "Nicole", last_name: "Savva", phone: "+357 99 777888", expires_at: at(5), created_at: at(-2) },
    ],
    requests: [
      { id: "demo-req-1", user_id: "demo-staff-maria", kind: "time_off" as const, payload: { from: iso(14), to: iso(18), note: "Family wedding" }, status: "pending", created_at: at(-1) },
      { id: "demo-req-2", user_id: "demo-staff-andreas", kind: "weekly" as const, payload: { daySchedule: { Mon: [{ start: "10:00", end: "18:00" }], Wed: [{ start: "10:00", end: "18:00" }], Fri: [{ start: "10:00", end: "18:00" }] } }, status: "pending", created_at: at(-0.2) },
    ],
  };
}

export function demoStaffRequests() {
  const at = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
  return [
    { id: "demo-sreq-1", kind: "time_off" as const, payload: { from: iso(10), to: iso(12) }, status: "approved", decided_at: at(-3), created_at: at(-5) },
  ];
}
