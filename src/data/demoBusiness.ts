import type { Booking, Card, ChatMessage, ChatThread, Job, PropertyAddress } from "../types";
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
    job("dj14", -7, "09:00", 4, 3, "completed", { customerName: "Marina Bay Rentals", address: "Marina Loft 3, Limassol" }),
    job("dj15", -9, "14:00", 2, 0, "completed", { customerName: "Petros Antoniou", type: "Residential" }),
    job("dj16", -12, "10:00", 3, 1, "completed", { customerName: "George Michael", address: "22 Finikoudes, Larnaca" }),
    job("dj17", -18, "09:30", 5, 2, "completed", { customerName: "Katerina Neophytou", type: "Residential", address: "5 Ledras St, Limassol" }),
    job("dj18", -22, "11:00", 3, 0, "completed", { customerName: "Christina Hadji", type: "Residential" }),
    job("dj19", -25, "13:00", 2, 3, "completed", { customerName: "Nikos Georgiou", type: "Office", address: "Office 4, Nikis Court, Limassol" }),
    job("dj20", -29, "10:00", 4, 1, "completed", { customerName: "Marina Bay Rentals", address: "Marina Loft 3, Limassol" }),
    job("dj21", -34, "09:00", 3, 0, "completed", { customerName: "Sophie Laurent" }),
    job("dj22", -38, "15:00", 2, 2, "completed", { customerName: "Helen Ward" }),
    job("dj23", -43, "10:00", 4, 1, "completed", { customerName: "Andreas Pavlou" }),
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

export function demoBizCards(): Card[] {
  return [
    { id: "demo-biz-card1", last4: "4242", brand: "Visa", expMonth: 8, expYear: 2028 },
    { id: "demo-biz-card2", last4: "8210", brand: "Mastercard", expMonth: 3, expYear: 2027 },
  ];
}

// The company's own premises, cleaned by cleaners it books as a customer.
export function demoBizAddresses(): PropertyAddress[] {
  return [
    { id: "demo-biz-a1", nickname: "Head office", address: "21 Gladstonos St, Limassol", propertyType: "apartment", apartmentNumber: "Suite 4, 2nd floor",
      bedrooms: 0, bathrooms: 2, kitchens: 1, commonRooms: 4, linkedCardId: "demo-biz-card1" },
    { id: "demo-biz-a2", nickname: "Larnaca branch", address: "9 Ermou St, Larnaca", propertyType: "house",
      bedrooms: 0, bathrooms: 1, kitchens: 1, commonRooms: 2, linkedCardId: "demo-biz-card2" },
  ];
}

// The company's own office bookings as a customer (Account -> Booking history).
export function demoBizBookings(): Booking[] {
  const b = (id: string, day: number, time: string, hours: number, rate: number, status: Booking["status"], cleanerId: string, cleanerName: string,
    addressNickname: string, address: string, cardId: string, extra: Partial<Booking> = {}): Booking => {
    const cleanerPay = rate * hours;
    const commission = Math.round(cleanerPay * 0.15 * 100) / 100;
    return {
      id, cleanerId, cleanerName, cleanerPhoto: "", addressNickname, address, date: iso(day), time, durationHours: hours,
      ratePerHour: rate, total: Math.round((cleanerPay + commission) * 100) / 100, commission, cleanerPay,
      scope: "whole", status, recurring: false, recurrence: "none", cardId, createdAt: Date.now() + (day - 3) * 86400_000, ...extra,
    };
  };
  const flat = ["Head office", "21 Gladstonos St, Limassol"] as const;
  const home = ["Larnaca branch", "9 Ermou St, Larnaca"] as const;
  const office = flat;
  return [
    b("e81c4d2a-up1", 3, "10:00", 3, 13, "confirmed", "c1", "Maria Iakovou", ...flat, "demo-biz-card1"),
    b("5b7f19c3-aw1", 6, "09:00", 2, 12, "awaiting", "c5", "Elena Demetriou", ...office, "demo-biz-card2"),
    b("a4d2e7f1-cp1", -4, "11:00", 3, 13, "completed", "c1", "Maria Iakovou", ...flat, "demo-biz-card1", { rating: 5, reviewText: "Spotless, the team noticed straight away.", tip: 5 }),
    b("3c9a0b6e-cp2", -11, "09:30", 4, 12, "completed", "c5", "Elena Demetriou", ...home, "demo-biz-card1", {
      refund: { status: "approved", reason: "Poor quality", note: "The kitchenette and meeting room were skipped.", hasPhoto: true, date: iso(-10) },
    }),
    b("f02d8e45-cn1", -15, "14:00", 2, 12, "cancelled", "c2", "Christos Panayi", ...office, "demo-biz-card2", { cancelledBy: "cleaner", cancelledAt: Date.now() - 16 * 86400_000 }),
    b("7e6b3a91-dc1", -20, "08:00", 3, 14, "declined", "c3", "Anna Constantinou", ...flat, "demo-biz-card1"),
    b("c1f5d7b2-cp3", -27, "10:00", 3, 12, "completed", "c5", "Elena Demetriou", ...home, "demo-biz-card1", { rating: 4, recurring: true, recurrence: "weekly" }),
    b("9a3e6c08-cn2", -33, "16:00", 2, 13, "cancelled", "c1", "Maria Iakovou", ...flat, "demo-biz-card2", { cancelledBy: "customer", cancelledAt: Date.now() - 34 * 86400_000 }),
    b("2d8b4f7a-cp4", -41, "09:00", 5, 12, "completed", "c2", "Christos Panayi", ...office, "demo-biz-card2", { rating: 5 }),
  ];
}

// Customer -> business chats for the owner's Messages tab.
export function demoBizChats(): { threads: ChatThread[]; messages: ChatMessage[] } {
  const now = Date.now();
  const min = 60_000, hr = 3600_000, day = 86400_000;
  const convos: { id: string; cust: string; name: string; jobId: string; unread: boolean; msgs: [mine: boolean, ago: number, body: string][] }[] = [
    { id: "demo-bt-1", cust: "demo-cust-christina", name: "Christina Hadji", jobId: "dj1", unread: true, msgs: [
      [true, 2 * hr, "Good morning Christina, Elena is on her way and will be with you at 9:00."],
      [false, 110 * min, "Great, thank you! I left the side gate open for her."],
      [false, 14 * min, "Could Elena also clean the oven today? Happy to pay for the extra time."],
    ] },
    { id: "demo-bt-2", cust: "demo-cust-marina", name: "Marina Bay Rentals", jobId: "dj7", unread: true, msgs: [
      [false, 3 * hr, "Hi Sparkle team, our guests at Marina Loft 3 check out at 11:00 on that day."],
      [false, 3 * hr - 2 * min, "Can your cleaner start at 11:30 instead of 10:00? There's also an extra sofa bed to make up."],
    ] },
    { id: "demo-bt-3", cust: "demo-cust-sophie", name: "Sophie Laurent", jobId: "dj3", unread: false, msgs: [
      [false, day + 2 * hr, "Hello! I just booked you for tomorrow. The keys are in the lockbox by the door."],
      [true, day + hr, "Thanks Sophie, Elena will take this one. Could you send the lockbox code in the morning?"],
      [false, day + 50 * min, "Of course, I'll send it by 8:00."],
    ] },
    { id: "demo-bt-4", cust: "demo-cust-nikos", name: "Nikos Georgiou", jobId: "dj2", unread: false, msgs: [
      [false, 2 * day, "Please use the side entrance, the main door is locked after 14:00."],
      [true, 2 * day - 20 * min, "Noted, thanks Nikos. Maria will use the side entrance."],
    ] },
    { id: "demo-bt-5", cust: "demo-cust-george", name: "George Michael", jobId: "dj4", unread: false, msgs: [
      [false, 4 * day, "Is there parking nearby? Just want to make sure your cleaner won't have trouble."],
      [true, 4 * day - hr, "Yes, there's a public car park two minutes away. Maria knows the area well."],
      [false, 4 * day - 55 * min, "Perfect, see you then."],
    ] },
    { id: "demo-bt-6", cust: "demo-cust-katerina", name: "Katerina Neophytou", jobId: "dj5", unread: true, msgs: [
      [true, 5 * hr, "Hi Katerina, Andreas will clean for you on the day. He'll call when he's close."],
      [false, 40 * min, "Lovely. We have a cat, please keep the balcony door closed."],
    ] },
    { id: "demo-bt-7", cust: "demo-cust-sophie2", name: "Sophie Laurent", jobId: "dj13", unread: false, msgs: [
      [false, 5 * day, "Andreas did a fantastic job, thank you! Same time next month?"],
      [true, 5 * day - hr, "So glad to hear it. We'll pencil you in with Andreas again."],
    ] },
  ];
  const threads: ChatThread[] = [];
  const messages: ChatMessage[] = [];
  // The owner as a customer, chatting with cleaners booked for the office.
  const own: { id: string; cleaner: string; name: string; unread: boolean; msgs: [mine: boolean, ago: number, body: string][] }[] = [
    { id: "demo-bo-1", cleaner: "c1", name: "Maria Iakovou", unread: false, msgs: [
      [true, 5 * hr, "Hi Maria, reception will let you in. Please start with the meeting room."],
      [false, 4 * hr, "Thank you! See you on the day at 10:00."],
    ] },
    { id: "demo-bo-2", cleaner: "c5", name: "Elena Demetriou", unread: false, msgs: [
      [false, 3 * day, "Hello, I'll bring my own supplies for the office. Anything else I should know?"],
      [true, 3 * day - hr, "All good, thanks Elena. The bins go out the back door."],
    ] },
  ];
  for (const c of own) {
    c.msgs.forEach(([mine, ago, body], i) => messages.push({
      id: `${c.id}-m${i}`, threadId: c.id, from: mine ? "host" : "guest", senderUid: mine ? BIZ_DEMO_EMAIL : c.cleaner,
      body, at: now - ago, channel: "airbnb",
    }));
    threads.push({
      id: c.id, kind: "cleaner", guest: c.name, property: "Head office", customerId: BIZ_DEMO_EMAIL, cleanerUid: c.cleaner,
      platform: "other", subject: "", dateRange: "", lastAt: now - Math.min(...c.msgs.map((m) => m[1])), unread: c.unread,
    });
  }
  for (const c of convos) {
    c.msgs.forEach(([mine, ago, body], i) => messages.push({
      id: `${c.id}-m${i}`, threadId: c.id, from: mine ? "host" : "guest", senderUid: mine ? BIZ_DEMO_EMAIL : c.cust,
      body, at: now - ago, channel: "airbnb",
    }));
    threads.push({
      id: c.id, kind: "cleaner", guest: c.name, property: "", customerId: c.cust, cleanerUid: BIZ_DEMO_EMAIL, jobId: c.jobId,
      platform: "other", subject: "", dateRange: "", lastAt: now - Math.min(...c.msgs.map((m) => m[1])), unread: c.unread,
    });
  }
  return { threads, messages };
}
