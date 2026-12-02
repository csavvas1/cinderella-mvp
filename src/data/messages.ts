import type { ChatMessage, ChatThread } from "../types";

// Mock unified-inbox data. No real messaging API yet — hand-seeded to look alive.
const H = 3600_000;
const D = 24 * H;
const now = Date.now();

export const SEED_THREADS: ChatThread[] = [
  { id: "t1", kind: "guest", guest: "Amelia Walker",  property: "Riverside Retreat", reservationId: "r9", platform: "booking", subject: "Day of Arrival: Welcome Email",  dateRange: "18 Jul - 24 Jul", lastAt: now - 2 * H,  unread: true  },
  { id: "t2", kind: "guest", guest: "Harry Thompson", property: "Seaside Apartment", platform: "airbnb",  subject: "Day of Arrival: Welcome Email",  dateRange: "25 Jul - 30 Jul", lastAt: now - 1 * D,  unread: false },
  { id: "t3", kind: "guest", guest: "Amelia Walker",  property: "Riverside Retreat", platform: "booking", subject: "Payment Reminder",                 dateRange: "17 Jul - 22 Jul", lastAt: now - 2 * D,  unread: false },
  { id: "t4", kind: "guest", guest: "George Clarke",  property: "City Studio",       reservationId: "r6", platform: "expedia", subject: "Check-out · Thanks for Staying",  dateRange: "22 Jun - 25 Jun", lastAt: now - 6 * D,  unread: false },
  { id: "t5", kind: "guest", guest: "Isla Robinson",  property: "Marina Loft",       platform: "vrbo",    subject: "Check-out · Thanks for Staying",  dateRange: "20 Jun - 21 Jun", lastAt: now - 7 * D,  unread: false },
  // a cleaner<->customer thread (always available to normal users too)
  { id: "tc1", kind: "cleaner", guest: "Maria (cleaner)", cleanerId: "c1", property: "Seaside Apartment", platform: "other", subject: "About your cleaning", dateRange: "", lastAt: now - 4 * H, unread: false },
];

// Full message list for the top thread so the thread view looks real.
export const SEED_MESSAGES: ChatMessage[] = [
  { id: "m1", threadId: "t1", from: "host",  title: "Booking Confirmation", body: "Hi Amelia,\n\nThanks for booking Riverside Retreat Lisbon with WorldNest. Your reservation is confirmed for 18–24 July. We can't wait to host you!\n\nWarm regards,\nThe WorldNest Team", at: now - 5 * D, channel: "email", automated: true },
  { id: "m2", threadId: "t1", from: "guest", body: "Hi! Is there a coffee machine in the apartment? I'm a bit fussy about my morning coffee.", at: now - 3 * D, channel: "email" },
  { id: "m3", threadId: "t1", from: "host",  body: "Hi Amelia,\n\nYes, there's a Nespresso in the kitchen and a starter pack of original capsules in the top drawer. Feel free to use it as much as you'd like.\n\nWarm regards,\nThe WorldNest Team", at: now - 3 * D + 2 * 60_000, channel: "email", aiReply: true },
  { id: "m4", threadId: "t1", from: "host",  title: "Pre-Arrival · 2 Days Before Arrival", body: "Hi Amelia,\n\nYour stay at Riverside Retreat Lisbon begins in 2 days. A quick note to help you prepare: check-in is from 15:00, and the door code will be sent on the morning of arrival.", at: now - 2 * H, channel: "email", automated: true },
];

// cleaner thread starter message
SEED_MESSAGES.push(
  { id: "mc1", threadId: "tc1", from: "guest", body: "Hi! Looking forward to the clean on the booked date. The keys are in the lockbox.", at: now - 4 * H, channel: "airbnb" },
);

// A couple of canned quick-replies for the composer mock.
export const QUICK_REPLIES = [
  "Hi! Check-in is from 15:00 and the door code will be sent on your arrival morning.",
  "Thanks so much for staying with us, we'd love a review if you enjoyed your stay!",
  "The Wi-Fi name is WorldNest_Guest and the password is on the fridge.",
];

// Default auto-message template sent when a booking is created. Placeholders:
// {guest} {property} {date} {cleaner} are substituted at send time.
export const DEFAULT_AUTO_TEMPLATE =
  "Hi {guest},\n\nYour booking at {property} on {date} is confirmed. {cleaner} will take care of everything, reach out any time if you need something.\n\nWarm regards,\nThe Cinderella Team";

// Contact details are masked so bookings stay in the app (Airbnb-style).
// Mirrors mask_contact_info() in supabase/messaging.sql, which is the
// authoritative copy applied on insert; keep the two in step.
export const HIDDEN = "[hidden]";
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /(https?:\/\/|www\.)\S+/gi;
const DOMAIN_RE = /\b[A-Za-z0-9-]+\.(com|net|org|cy|gr|io|me|co|uk|eu|info|biz|app|link|ly)\b(\/\S*)?/gi;
const PHONE_RE = /\+?\d[\d ().-]{5,}\d/g;
const DATE_RE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[.:]\d{2} ?- ?\d{1,2}[.:]\d{2})$/;
const APPS_RE = /\b(whats ?app|viber|telegram|instagram|snapchat|wechat|imessage|facetime)\b/gi;

export function maskContact(text: string): string {
  return text
    .replace(EMAIL_RE, HIDDEN)
    .replace(URL_RE, HIDDEN)
    .replace(DOMAIN_RE, HIDDEN)
    .replace(PHONE_RE, (m) => (m.replace(/\D/g, "").length >= 7 && !DATE_RE.test(m) ? HIDDEN : m))
    .replace(APPS_RE, HIDDEN);
}

export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}
