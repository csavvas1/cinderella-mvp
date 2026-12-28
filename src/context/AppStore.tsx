import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AppNotification, Booking, Card, ChatMessage, ChatThread, ConnectedListing, ConsentRecord, CustomerReputation, ExternalBooking, Job, ListingPlatform, NotifAudience, PropertyAddress, Review, Role } from "../types";
import { CUSTOMER_DOC_IDS, CLEANER_DOC_IDS, getLegalDoc, SUPPLY_TERMS_VERSION } from "../data/legal";
import { SEED_ADDRESSES, SEED_BOOKINGS, SEED_CARDS, SEED_JOBS, SEED_LISTINGS, SEED_EXTERNAL_BOOKINGS } from "../data/seed";
import { CLEANERS, agentRowToCleaner, autoAcceptDecision, type PublicAgentRow, type SlotBooking } from "../data/cleaners";
import { dispatchDecision, dispatchTimeFor, DEFAULT_LATE_HOURS } from "../data/dispatch";
import { notifyUser, sendEmailToSelf, sendEmailToUser, sendWelcomeEmail, type EmailPayload } from "../lib/notify";
import { DEFAULT_AUTO_TEMPLATE, renderTemplate } from "../data/messages";
import type { Cleaner } from "../types";
import { makeReferralCode } from "../data/referral";
import { rowToAchievement, rowToStats, type Achievement, type AchievementRow, type BadgeId, type CleanerStats, type CleanerStatsRow } from "../data/levels";
import { priceJob, customerMonthHours, cleanerNet, setCustomerPro, setCustomerKind } from "../data/platform";
import { supabase } from "../lib/supabase";
import { quietBoot } from "../lib/boot";
import { PLATFORM_CONFIG_EVENT } from "../lib/platformConfig";
import { connectProperty as beds24Connect, disconnectProperty as beds24Disconnect } from "../data/beds24";
import { isBiometricAvailable, registerBiometric, verifyBiometric } from "../lib/webauthn";
import { enablePush, disablePush, syncExistingSubscription, refreshPushHealth } from "../lib/push";
import { t, fmtDate, lang, setLang, type Lang } from "../lib/i18n";
import { rowToProfile, profileToRow, rowToAddress, addressToRow, rowToCard, cardToRow, rowToBooking, bookingToRow, rowToJob, jobToRow, rowToNotif, notifToRow, rowToListing, listingToRow, rowToExternalBooking, externalBookingToRow, rowToReview, reviewToRow, rowToThread, rowToMessage, type ProfileFields, type UsersRow, type AddressRow, type CardRow, type BookingRow, type JobRow, type NotifRow, type ListingRow, type ExternalBookingRow, type ReviewRow, type ThreadRow, type MessageRow } from "../lib/profile";
import { type Company, type CompanyPatch, type CompanyRow, rowToCompany, companyToRow, companyReady, verificationOk } from "../lib/company";
import { BIZ_DEMO_EMAIL, STAFF_DEMO_EMAIL, SIGNUP_DEMO_EMAIL, demoBizAddresses, demoBizBookings, demoBizCards, demoBizChats, demoCompany, demoCompanyJobs, demoStaffTimeOff } from "../data/demoBusiness";
import { resetDemoTeam } from "../lib/team";
import { validatePhone } from "../lib/phone";
import { feel } from "../lib/feel";
import { emptyGuestData, mergeFavourites, sanitizeGuestData, type GateReason, type GuestData, type GuestPick } from "../lib/guest";

// Guest <-> host messages relayed from Beds24; thread id = external booking id.
interface GuestMsgRow {
  id: string;
  external_booking_id: string;
  source: "guest" | "host" | "system";
  body: string;
  read: boolean;
  sent_by: string | null;
  sent_at: string;
}

function rowToGuestMessage(r: GuestMsgRow, platform?: ListingPlatform): ChatMessage {
  return {
    id: r.id,
    threadId: r.external_booking_id,
    from: r.source === "guest" ? "guest" : "host",
    senderUid: r.sent_by ?? undefined,
    body: r.body,
    at: new Date(r.sent_at).getTime(),
    channel: platform === "airbnb" ? "airbnb" : platform === "booking" ? "booking" : "email",
    ...(r.source === "system" ? { automated: true } : {}),
  };
}

function guestThread(eb: ExternalBooking, addresses: PropertyAddress[], last: ChatMessage | undefined, unread: boolean): ChatThread {
  const a = addresses.find((x) => x.id === eb.addressId);
  return {
    id: eb.id,
    kind: "guest",
    guest: eb.guest,
    property: a?.nickname || a?.address || "",
    reservationId: eb.id,
    platform: eb.platform,
    subject: last?.body ?? "",
    dateRange: `${fmtDate(eb.checkIn)} – ${fmtDate(eb.checkOut)}`,
    lastAt: last?.at ?? 0,
    unread,
  };
}

export interface AgentProfile {
  rateWeekday: number;
  rateWeekend: number;
  bio: string;
  photoUrl?: string;  // customer-facing profile photo (data URL); optional
  displayName?: string; // name shown to customers
  city: string;              // home / primary city
  serviceCities: string[];   // cities the cleaner works in; drives matching
  languages?: string[];
  restDays: string[];
  workDays: string[];
  workStart: string;
  workEnd: string;
  workSlots: { start: string; end: string }[];
  // per-day working hours: weekday short name -> slots (empty/absent = day off)
  daySchedule: Record<string, { start: string; end: string }[]>;
  // payout destination
  payoutType: "bank" | "card" | "";
  payoutName: string;   // account holder / card nickname
  payoutNumber: string; // IBAN or card last4-ish (masked display)
  payoutExpiry?: string; // card expiry "MM/YY" (drives expiry alerts)
  instantBook?: boolean; // false = every request needs manual accept (absent = on)
  timeOff?: { from: string; to: string }[];
}

type UserReviews = Record<string, Review[]>;

export type ThemePref = "system" | "light" | "dark";

export interface SupportMessage {
  id: string;
  fromAdmin: boolean;
  body: string;
  read: boolean;
  at: number;
  status?: "sending" | "failed";
}

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}
function resolveTheme(pref: ThemePref): boolean {
  return pref === "system" ? systemPrefersDark() : pref === "dark";
}

export type AgentStatus = "setup" | "review" | "approved" | "changes";

// Everything that belongs to ONE user account.
interface AccountData {
  name: string;
  phone?: string;
  addresses: PropertyAddress[];
  cards: Card[];
  bookings: Booking[];
  reviews: UserReviews;
  agentActivated?: boolean;
  agentStatus?: AgentStatus;
  agentReviewNote?: string;
  agentApprovedAt?: number;     // first approval; agent views stay unlocked after it
  agentLiveSeen?: boolean;      // "you're live" shown on this device
  favourites?: string[]; // cleaner ids
  launchSide?: "customer" | "agent" | "business" | "ask"; // which side opens on launch
  businessCustomer?: { companyName: string; vatNo?: string } | null;
  company?: Company | null;
  accountKind?: "customer" | "staff";
  agentProfile?: AgentProfile; // per-account; blank for new cleaners
  customerRep?: CustomerReputation; // this account's reputation AS a customer (rated by agents)
  referralCode?: string;        // this account's own code to share
  referredByCode?: string;      // the code this account signed up with (if any)
  pro?: boolean;                           // paid "Pro" tier: unlocks channel-manager (reservations + inbox)
  messageThreads?: ChatThread[];           // unified inbox threads (cleaner + guest)
  messages?: ChatMessage[];                // all messages across threads
  autoMessageTemplate?: string;            // template auto-sent when a booking is created
  connectedListings?: ConnectedListing[]; // channel-manager: synced platforms
  externalBookings?: ExternalBooking[];   // guest stays pulled from platforms
  notifications?: AppNotification[];       // in-app alert feed (both sides)
  consents?: ConsentRecord[];              // legal-document acceptance proof
  supplyWarningAckVersion?: number;        // highest supply-warning version dismissed via "don't show again"
  accountNo?: number;                      // friendly display number (read-only; UUID is the real id)
  emailNotifications?: boolean;            // master email alert channel (default on)
  pushNotifications?: boolean;             // master push alert channel (default on)
  marketingOptIn?: boolean;                // promotions email
  promoPush?: boolean;                     // promotions push
  prefsConfirmed?: boolean;                // saw the notification preferences popup
}

// One cleaner this account referred, with their monthly performance jobs.
export interface Referee {
  id?: string;
  name: string;
  verified: boolean;
  avgRating: number;
  jobs: Job[]; // their completed jobs, used to compute monthly hours/earnings
}

// A brand-new cleaner starts with NOTHING set — no rate, no schedule, no payout
// — so the onboarding checklist drives them to fill it in.
function blankAgentProfile(): AgentProfile {
  return {
    rateWeekday: 0, rateWeekend: 0,
    bio: "", city: "Limassol", serviceCities: [], restDays: [],
    workDays: [], workStart: "", workEnd: "",
    workSlots: [],
    daySchedule: {},
    payoutType: "", payoutName: "", payoutNumber: "", payoutExpiry: "",
  };
}
function seededAgentProfile(): AgentProfile {
  return {
    rateWeekday: 9, rateWeekend: 11,
    bio: "Reliable, detail-focused cleaner. Airbnb turnarounds welcome.",
    city: "Limassol", serviceCities: ["Limassol"], restDays: ["Sunday"],
    workDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    workStart: "08:00", workEnd: "18:00",
    workSlots: [{ start: "08:00", end: "13:00" }, { start: "14:00", end: "18:00" }],
    daySchedule: {
      Mon: [{ start: "09:00", end: "17:00" }],
      Tue: [{ start: "09:00", end: "17:00" }],
      Wed: [{ start: "09:00", end: "17:00" }],
      Thu: [{ start: "09:00", end: "17:00" }],
      Fri: [{ start: "09:00", end: "17:00" }],
      Sat: [{ start: "10:00", end: "14:00" }],
    },
    payoutType: "", payoutName: "", payoutNumber: "", payoutExpiry: "",
  };
}

// Build a notification object (id + timestamp + unread) from the minimal fields.
// id is a uuid so it fits the Postgres notifications.id column.
function makeNotif(n: Omit<AppNotification, "id" | "createdAt" | "read">): AppNotification {
  return { ...n, id: crypto.randomUUID(), createdAt: Date.now(), read: false };
}

// Notification kinds the agent already sees in the Jobs tab (new requests +
// cancellations show up there as rows). These are suppressed from the agent bell
// so the same job event isn't alerted twice. Everything else — reviews, tips,
// refunds, booking modifications — has no Jobs-tab home and stays in the bell.
const AGENT_JOBS_TAB_KINDS = new Set(["booking_new", "booking_cancelled", "booking_modified"]);
// In-flight booking INSERT/UPDATE requests; dbInsertJobs waits on these.
let bookingWrites: Promise<unknown> = Promise.resolve();
function bellHidesForAgent(role: Role, kind: string): boolean {
  return role === "agent" && AGENT_JOBS_TAB_KINDS.has(kind);
}
// Admin broadcasts are written once per user, so they show on both sides of a dual-role account.
function inFeed(role: Role, n: { audience: string; kind: string }): boolean {
  return (n.audience === role || n.kind === "broadcast") && !bellHidesForAgent(role, n.kind);
}

// Does a booking patch change the schedule the cleaner actually cares about
// (date / time / duration)? Returns a short human summary of the change, or
// null if nothing schedule-relevant moved.
function scheduleChangeNote(before: Booking, patch: Partial<Booking>): string | null {
  const parts: string[] = [];
  if (patch.date != null && patch.date !== before.date) parts.push(`Date ${fmtDate(before.date, false, "en-GB")} → ${fmtDate(patch.date, false, "en-GB")}`);
  if (patch.time != null && patch.time !== before.time) parts.push(`Time ${before.time} → ${patch.time}`);
  if (patch.durationHours != null && patch.durationHours !== before.durationHours)
    parts.push(`Duration ${before.durationHours}h → ${patch.durationHours}h`);
  if (patch.address != null && patch.address !== before.address) parts.push(`Address → ${patch.address}`);
  return parts.length ? parts.join(" · ") : null;
}
// A job that is live-in-the-agent's-schedule (already accepted) is the only kind
// worth flagging as "modified" — a still-pending request just gets edited in place.
function jobIsLive(status: Job["status"]): boolean {
  return status === "approved" || status === "modified";
}

// Local today as YYYY-MM-DD (for date-string comparison against booking/job dates).
function localTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// Once a booking's day has passed, an accepted booking is treated as completed
// (drives reviews, earnings, reminders); a never-accepted (awaiting) one lapses to
// declined. Mirrors the server cron sweep so the UI is correct before it runs.
function autoCompletePastBooking(b: Booking): Booking {
  if (b.date >= localTodayISO()) return b;
  if (b.status === "awaiting") return { ...b, status: "declined" };
  const active = b.status === "confirmed" || b.status === "upcoming";
  return active ? { ...b, status: "completed" } : b;
}
function autoCompletePastJob(j: Job): Job {
  // Only an ACCEPTED job auto-completes. A past still-pending request never got
  // accepted, so it must not count as done — it's handled elsewhere as stale.
  const active = j.status === "approved" || j.status === "modified";
  return active && j.date < localTodayISO() ? { ...j, status: "completed" } : j;
}

// Mock email — a real app sends via a backend/SMTP. We log it so the flow is
// observable in the prototype without any mail infrastructure.
// Fire a real browser push for a notification whenever the browser supports it
// and permission is granted. In production each side is a different device, so
// the cleaner is pushed the moment a job is assigned regardless of what the
// customer is doing; in this single-device demo that means both sides' pushes
// land here, which is the correct "you were notified immediately" behaviour.
function firePush(n: AppNotification) {
  if (typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  try { new Notification(n.title, { body: n.body, tag: n.id }); } catch { /* ignore */ }
}

// A couple of demo alerts (one per side) so the bell shows real content on the
// seeded account without waiting for a live event.
function seedNotifications(): AppNotification[] {
  const hr = 60 * 60 * 1000;
  return [
    { id: "seed-n1", audience: "agent", kind: "booking_new", jobId: "j1", read: false,
      createdAt: Date.now() - 2 * hr, title: "New booking request",
      body: "Andreas Pavlou booked a Short-let clean · 12 Amathus Ave · 2026-06-19 11:00." },
    { id: "seed-n2", audience: "customer", kind: "job_completed", bookingId: "b2", read: false,
      createdAt: Date.now() - 26 * hr, title: "My Home is sparkling!",
      body: "Elena Demetriou just finished. Tap to rate Elena, it takes one second." },
  ];
}

// Customer-facing notification for an agent's accept/decline/complete decision.
function buildJobStatusNotif(status: Job["status"], bk: Booking | undefined, bookingId: string): AppNotification | null {
  const who = bk?.cleanerName ?? "Your cleaner";
  const when = bk ? ` for ${fmtDate(bk.date, false, "en-GB")} at ${bk.time}` : "";
  if (status === "approved")
    return makeNotif({ audience: "customer", kind: "booking_accepted", bookingId,
      title: "Booking confirmed", body: `${who} accepted your cleaning${when}.` });
  if (status === "declined")
    return makeNotif({ audience: "customer", kind: "booking_declined", bookingId,
      title: "Booking declined", body: `${who} can't take your cleaning${when}. Try another cleaner.` });
  if (status === "completed")
    return makeNotif({ audience: "customer", kind: "job_completed", bookingId,
      title: `${bk?.addressNickname ?? "Your home"} is sparkling!`,
      body: bk
        ? `${who} just finished. Tap to rate ${who.split(" ")[0]}, it takes one second.`
        : `${who} just finished. Tap to rate, it takes one second.` });
  return null;
}

// When guest stays are removed (listing disconnect, property delete, future
// iCal drop), flag any live cleaning that was booked as their turnaround. The
// cleaning is NOT auto-cancelled — the host may still want it — but the customer
// gets a heads-up so they can decide. Returns one notification per affected clean.
function turnaroundOrphanNotifs(
  removedStayIds: string[],
  bookings: Booking[],
): AppNotification[] {
  if (removedStayIds.length === 0) return [];
  const removed = new Set(removedStayIds);
  return bookings
    .filter((b) =>
      b.externalBookingId && removed.has(b.externalBookingId) &&
      (b.status === "confirmed" || b.status === "awaiting" || b.status === "upcoming"))
    .map((b) => makeNotif({
      audience: "customer", kind: "booking_cancelled", bookingId: b.id,
      title: "Guest stay cancelled",
      body: `The guest checkout this cleaning was booked for (${b.addressNickname}, ${fmtDate(b.date, false, "en-GB")}) was cancelled. You may want to cancel the cleaning.`,
    }));
}

export interface IdentityVerification {
  docType: "id" | "passport";
  docNumber?: string;
  expiry?: string;
  photos: string[];
  status: "submitted" | "verified" | "rejected";
}

export interface TaxDetails {
  legalName: string;
  birthDate: string;   // YYYY-MM-DD
  tin: string;
  tinCountry: string;  // ISO 3166-1 alpha-2
  address: string;
  city: string;
  postcode: string;
  country: string;     // ISO 3166-1 alpha-2
  vatNumber?: string;
}

interface AppState {
  role: Role;
  setRole: (r: Role) => void;
  loggedIn: boolean;
  authLoading: boolean;                              // true until the initial Supabase session resolves
  login: (email: string, password: string) => Promise<{ error?: string }>;   // Supabase sign-in
  signup: (email: string, password: string, name: string, phone?: string, referredByCode?: string,
    business?: { companyName: string; vatNo?: string } | null) => Promise<{ error?: string }>;   // Supabase sign-up
  loginDemo: (variant?: DemoVariant, name?: string, biz?: { companyName: string; vatNo?: string } | null, phone?: string) => void;        // local-only seeded demo account
  isDemo: boolean;                                   // signed in to a local demo account
  accountKind: "customer" | "staff";
  logout: (opts?: { forget?: boolean }) => void;
  changePassword: (newPassword: string) => Promise<{ error?: string }>;  // Supabase password update
  resetPassword: (email: string) => Promise<{ error?: string }>;         // send a password-reset email
  recovering: boolean;                                                    // arrived via a reset link -> show set-new-password screen
  splashUp: boolean;                                                      // unified branded curtain covering the app (cold-open / sign-in / post-login)
  beginAuthTransition: () => void;                                        // raise the curtain immediately on sign-in attempt (pre-empts the flicker)
  endAuthTransition: () => void;                                          // lower the curtain if sign-in failed
  finishRecovery: (newPassword: string) => Promise<{ error?: string }>;  // set the new password + return to login
  userName: string;
  userPhone: string;
  userEmail: string;
  accountNo?: number;   // friendly display account number
  setUserName: (name: string) => void;
  setUserPhone: (phone: string) => void;
  // last account that was signed in (kept after logout for quick re-login)
  lastAccount: { email: string; name: string } | null;

  addresses: PropertyAddress[];
  addAddress: (a: PropertyAddress) => void;
  updateAddress: (a: PropertyAddress) => void;
  // auto-dispatch
  setDispatchConfig: (addressId: string, cfg: {
    autoDispatch?: boolean; dispatchCleanerIds?: string[];
    dispatchTime?: string; dispatchHours?: number;
  }) => void;
  setBookingLate: (bookingId: string, late: boolean, hours?: number) => void;
  assignDispatchCleaner: (bookingId: string, cleanerId: string) => void;
  reconcileDispatch: () => void;
  deleteAddress: (id: string) => void;
  setAddressCard: (addrId: string, cardId: string | undefined) => void;

  pro: boolean;
  upgradeToPro: () => void;
  cancelPro: () => void;
  messageThreads: ChatThread[];
  messages: ChatMessage[];
  autoMessageTemplate: string;
  unreadMessages: number;
  addMessage: (threadId: string, m: ChatMessage) => void;
  retryMessage: (threadId: string, msgId: string) => void;
  markThreadRead: (threadId: string) => void;
  ensureThread: (t: ChatThread) => string;
  // Create (or reuse) a real Supabase-backed customer<->cleaner thread. Returns
  // the thread id, or null for demo/guest users or when no cleaner is given.
  createThread: (customerUid: string, cleanerUid: string, jobId: string | undefined, subject: string) => Promise<string | null>;
  setAutoMessageTemplate: (tpl: string) => void;
  connectedListings: ConnectedListing[];
  externalBookings: ExternalBooking[];
  addListing: (l: ConnectedListing, bookings: ExternalBooking[]) => void;
  removeListing: (id: string) => void;
  // Beds24 channel-manager: push a saved property to Beds24 + start per-property
  // billing / stop it. Returns nothing; throws on failure so the UI can toast.
  connectPropertyToBeds24: (addressId: string) => Promise<void>;
  disconnectPropertyFromBeds24: (listingId: string) => Promise<void>;
  userId: string | null;  // Supabase uid of the signed-in user (null for demo/guest)
  isAdmin: boolean;       // admin accounts (and the local demo) see unfinished/mock features
  isRealUser: boolean;    // signed-in Supabase account (not the local demo)
  // MOCK: pretend a set of listings were pulled + linked from an OTA sign-in.
  // Local state only (no Beds24/Stripe/DB) — used by the mock connect view so
  // linked properties appear + the Reservations calendar unlocks for preview.
  mockLinkProperties: (byName: Record<string, string[]>) => void;
  mockUnlinkProperty: (addressId: string) => void;   // remove all channels for a property (mock)
  mockAddChannel: (addressId: string, platform: ListingPlatform) => void;
  mockRemoveChannel: (listingId: string) => void;
  addManualStay: (s: ExternalBooking) => void;         // add a booked stay by hand
  removeExternalBooking: (id: string) => void;         // remove a single stay
  joinProperty: (code: string) => Promise<{ error?: string }>; // join a shared property by code
  revokePropertyMember: (addressId: string, memberUid: string) => Promise<{ error?: string }>; // owner removes a partner

  cards: Card[];
  addCard: (c: Card) => void;
  deleteCard: (id: string) => void;

  bookings: Booking[];
  addBooking: (b: Booking) => void;
  addBookings: (bs: Booking[]) => void;
  cancelBooking: (id: string) => void;
  dismissBooking: (id: string) => void;   // customer hides a cancelled/declined row from their Calendar (record kept)
  // mirror of agentBadge for the customer side: cleaner-cancelled or -declined
  // bookings the customer hasn't dismissed yet. Shown on the Calendar pill (in
  // customer view) + the Customer role-toggle (when in agent view).
  customerBadge: number;
  updateBooking: (id: string, patch: Partial<Booking>) => void;
  // availability source: own bookings + every real cleaner's busy slots across
  // all customers (no PII), so a slot booked by someone else shows as taken.
  slotBookings: SlotBooking[];
  updateSeries: (seriesId: string, patch: Partial<Booking>) => void;
  cancelSeries: (seriesId: string) => void;

  reviews: UserReviews;
  addReview: (cleanerId: string, r: Review) => void;
  reviewsFor: (cleanerId: string) => Review[];

  favourites: string[];
  toggleFavourite: (cleanerId: string) => void;
  guest: boolean;
  inApp: boolean;
  continueAsGuest: () => void;
  guestPick: GuestPick | null;
  guestCity: string;
  setGuestCity: (city: string) => void;
  clearPick: () => void;
  dataReady: boolean;
  gateReason: GateReason | null;
  requireAccount: (reason: GateReason, pick?: GuestPick) => void;
  closeGate: () => void;

  // browseable cleaners: real agent accounts merged with the mock directory.
  cleaners: Cleaner[];

  jobs: Job[];
  addJob: (j: Job) => Promise<void>;
  patchJobLocal: (id: string, patch: Partial<Job>) => void;   // UI-only update after a server-side change
  addJobs: (js: Job[]) => Promise<void>;
  setJobStatus: (id: string, status: Job["status"]) => void;
  saveJobPhotos: (jobId: string, kind: "before" | "after", urls: string[]) => void;
  verification: IdentityVerification | null;
  submitVerification: (v: { docType: "id" | "passport"; docNumber: string; expiry: string; photos: string[] }) => Promise<{ error?: string }>;
  taxDetails: TaxDetails | null;
  saveTaxDetails: (d: TaxDetails) => Promise<{ error?: string }>;
  taxHold: boolean;
  dismissJob: (id: string) => void;          // agent hides a cancelled row from the Jobs list (record kept)
  acknowledgeJob: (id: string) => void;      // agent acknowledges a modified job -> restores its prior status
  markJobSeen: (id: string) => void;         // agent opened an auto-accepted job -> clears its "new" badge

  // persistent agent activity badge — count of jobs needing action (pending +
  // undismissed cancelled). Clears per-item as each is accepted/declined/dismissed.
  agentBadge: number;

  agentProfile: AgentProfile;
  setAgentProfile: (p: AgentProfile) => void;

  agentActivated: boolean;
  activateAgent: () => void;
  deactivateAgent: () => void;
  agentStatus: AgentStatus;
  agentReviewNote: string;
  agentUnlocked: boolean;       // approved at least once: agent views open
  company: Company | null;
  companyUnlocked: boolean;                       // approved (or approved before and not suspended)
  registerCompany: () => Promise<{ error?: string }>;
  saveCompany: (patch: CompanyPatch) => Promise<{ error?: string }>;
  submitCompany: () => Promise<{ error?: string }>;
  agentLivePending: boolean;    // approved, "you're live" not shown yet
  markAgentLiveSeen: () => void;
  submitForReview: () => Promise<{ error?: string }>;

  launchSide: "customer" | "agent" | "business" | "ask";
  setLaunchSide: (s: "customer" | "agent" | "business" | "ask") => void;
  businessCustomer: { companyName: string; vatNo?: string } | null;
  setBusinessCustomer: (b: { companyName: string; vatNo?: string } | null) => void;

  customerRep: CustomerReputation; // current account's reputation as a customer

  referralCode: string;       // this account's shareable code
  referredByCode?: string;    // code used at signup
  referees: Referee[];        // cleaners this account referred (mock-seeded)
  cleanerStats: CleanerStats | null;
  achievements: Achievement[];
  markLevelSeen: () => void;
  markBadgesSeen: (badges?: BadgeId[]) => void;
  recapPush: boolean;
  setRecapPush: (on: boolean) => void;

  // legal consent
  consents: ConsentRecord[];
  hasAcceptedCurrent: (docIds: readonly string[]) => boolean;  // all given docs accepted at current version?
  recordConsent: (docIds: readonly string[]) => Promise<void>;       // accept given docs at their current versions
  needsCustomerConsent: boolean;                              // customer docs pending / outdated
  needsCleanerConsent: boolean;                               // cleaner agreement pending / outdated

  // pre-payment "you supply products/tools" warning
  showSupplyWarning: boolean;                                 // true until dismissed at current version
  dismissSupplyWarning: () => void;                           // "don't show again" at current version

  // in-app notifications (role-scoped feed + unread count for the active side)
  notifications: AppNotification[];
  unreadCount: number;
  notify: (n: Omit<AppNotification, "id" | "createdAt" | "read">) => void;
  markNotificationsRead: (audience?: NotifAudience) => void;
  clearNotifications: (audience?: NotifAudience) => void;
  // branded email to the current account's address (structured payload or legacy
  // subject+body). Falls back to a console log in dev/demo.
  sendEmail: (payload: EmailPayload) => void;
  // email verification (soft gate — banner while false)
  emailVerified: boolean;
  resendVerifyEmail: () => Promise<{ ok: boolean; error?: string }>;
  refreshEmailVerified: () => Promise<void>;
  // browser push
  pushEnabled: boolean;
  requestPushPermission: () => Promise<{ granted: boolean; error?: string }>;
  disablePushNotifications: () => Promise<{ error?: string }>;
  // per-category channel prefs (persisted per user)
  emailNotifications: boolean;
  setEmailNotifications: (on: boolean) => void;
  activityPush: boolean;
  setActivityPush: (on: boolean) => void;
  setLanguage: (l: Lang) => void;
  marketingOptIn: boolean;
  setMarketingOptIn: (on: boolean) => void;
  promoPush: boolean;
  setPromoPush: (on: boolean) => void;
  confirmPrefs: (promos: boolean) => void;

  dark: boolean;              // resolved theme (system pref applied)
  toggleDark: () => void;     // quick flip between light/dark (sets explicit pref)
  themePref: ThemePref;       // "system" | "light" | "dark"
  setThemePref: (p: ThemePref) => void;

  // account overlay sheet (Wolt-style slide-up over the current page)
  accountOpen: boolean;
  openAccount: () => void;
  closeAccount: () => void;

  // in-app support chat (one conversation per user, answered from the admin dashboard)
  supportMessages: SupportMessage[];
  supportUnread: number;
  todoPhone: number;                    // 1 while the phone is missing or fails validatePhone
  accountTodo: number;                  // profile icon count: unread support messages only
  supportOpen: boolean;
  openSupport: () => void;
  closeSupport: () => void;
  sendSupport: (body: string) => Promise<boolean>;
  markSupportRead: () => void;

  // real biometric (Face ID / Touch ID) via WebAuthn — see src/lib/webauthn.ts
  biometricEnabled: boolean;
  biometricEmail: string | null;     // account tied to biometric unlock
  enableBiometric: (email: string) => Promise<{ error?: string }>;   // registers this device (real prompt)
  disableBiometric: () => void;
  loginWithBiometric: (onVerified?: () => void) => Promise<{ error?: string; noPasskey?: boolean }>; // unlock with the real Face ID prompt
  offerBiometric: boolean;           // just signed up on a device that supports Face ID
  dismissBiometricOffer: () => void;
  refresh: () => Promise<void>;
  errorToast: string | null;
  dismissErrorToast: () => void;      // pull-to-refresh: re-fetch the signed-in account's data
  myUid: string | null;              // the signed-in user's id (uid), for ownership filters
  nameForUid: (uid: string) => string; // live display-name resolver (counterparty in chat)
  photoForUid: (uid: string) => string | undefined; // live profile-photo resolver (counterparty in chat)
}

const KEY = "cinderella-state-v11";

// Pre-registered demo accounts (so sign-in / social already "have" data).
const DEMO_EMAIL = "savvas@cinderella.cy";
export type DemoVariant = "customer" | "business" | "staff" | "signup";
const DEMO_KEYS = [DEMO_EMAIL, BIZ_DEMO_EMAIL, STAFF_DEMO_EMAIL, SIGNUP_DEMO_EMAIL];
const isDemoKey = (k: string | null | undefined) => !!k && DEMO_KEYS.includes(k);
const DEMO_KEY_OF: Record<DemoVariant, string> = { customer: DEMO_EMAIL, business: BIZ_DEMO_EMAIL, staff: STAFF_DEMO_EMAIL, signup: SIGNUP_DEMO_EMAIL };
function allConsents() {
  return [...CUSTOMER_DOC_IDS, ...CLEANER_DOC_IDS].map((id) => ({ docId: id, version: getLegalDoc(id)?.version ?? 1, acceptedAt: Date.now() - 86400000 }));
}
const DEMO_STAFF_PHOTO = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6a5c0"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><circle cx="60" cy="48" r="22" fill="#fff" opacity=".9"/><ellipse cx="60" cy="110" rx="38" ry="30" fill="#fff" opacity=".9"/></svg>');
function demoAccountFor(v: DemoVariant, name?: string): AccountData {
  if (v === "customer") return seededAccount("Savvas");
  if (v === "business") {
    const chats = demoBizChats();
    return {
      ...emptyAccount("Nikos Sparkle", undefined, true, "+357 99 222333"), company: demoCompany(), launchSide: "business", consents: allConsents(),
      messageThreads: chats.threads, messages: chats.messages, cards: demoBizCards(), bookings: demoBizBookings(), addresses: demoBizAddresses(),
      businessCustomer: { companyName: "Sparkle Cleaning Ltd", vatNo: "CY10412233X" },
    };
  }
  if (v === "staff") {
    // A freshly invited staff member (demo invite link) has no profile yet, so
    // the walkthrough lands on the required staff onboarding.
    const fresh = sessionStorage.getItem("demo-staff-new") === "1";
    const profile = fresh
      ? { ...seededAgentProfile(), bio: "", timeOff: demoStaffTimeOff() }
      : { ...seededAgentProfile(), photoUrl: DEMO_STAFF_PHOTO, languages: ["Greek", "English"], timeOff: demoStaffTimeOff() };
    return {
      ...emptyAccount("Elena Charalambous", undefined, true, fresh ? "" : "+357 99 111222"), accountKind: "staff",
      agentActivated: true, agentStatus: "approved", agentApprovedAt: Date.now() - 30 * 86400000, agentLiveSeen: true,
      agentProfile: profile, launchSide: "agent",
      // fresh staff accept the cleaner agreement (job alerts) during onboarding
      consents: fresh ? allConsents().filter((c) => !(CLEANER_DOC_IDS as readonly string[]).includes(c.docId)) : allConsents(),
    };
  }
  return emptyAccount(name || "Demo Signup", undefined, true);
}
function seededAccount(name: string): AccountData {
  return {
    name,
    phone: "+357 99 000000",
    addresses: SEED_ADDRESSES,
    cards: SEED_CARDS,
    bookings: SEED_BOOKINGS,
    reviews: {},
    agentActivated: true, // demo account already a cleaner
    agentProfile: seededAgentProfile(),
    customerRep: { rating: 4.7, reviewsCount: 12, cancellations: 1 }, // established, good customer
    referralCode: makeReferralCode(DEMO_EMAIL),
    notifications: seedNotifications(),
    pro: true, // demo account is Pro so channel-manager features are visible
    messageThreads: [],
    messages: [],
    autoMessageTemplate: DEFAULT_AUTO_TEMPLATE,
    connectedListings: SEED_LISTINGS,
    externalBookings: SEED_EXTERNAL_BOOKINGS,
    // demo account already accepted all current docs (customer + cleaner)
    consents: [...CUSTOMER_DOC_IDS, ...CLEANER_DOC_IDS].map((id) => ({
      docId: id, version: getLegalDoc(id)?.version ?? 1, acceptedAt: Date.now() - 86400000,
    })),
  };
}
function emptyAccount(name: string, referredByCode?: string, withCustomerConsent = false, phone = ""): AccountData {
  return {
    name, phone, addresses: [], cards: [], bookings: [], reviews: {},
    agentActivated: false, agentProfile: blankAgentProfile(),
    customerRep: { rating: 0, reviewsCount: 0 },
    referralCode: makeReferralCode(name + Date.now()),
    referredByCode,
    // A new account created via the signup flow has ticked the customer-doc
    // consent box; stamp that acceptance as proof. (Not the cleaner agreement —
    // that's accepted separately when they activate the agent side.)
    consents: withCustomerConsent
      ? CUSTOMER_DOC_IDS.map((id) => ({ docId: id, version: getLegalDoc(id)?.version ?? 1, acceptedAt: Date.now() }))
      : [],
  };
}

// Demo referees for the seeded account's referral dashboard. Builds completed
// jobs in the current month so hours/earnings compute live.
function demoReferees(): Referee[] {
  const m = new Date();
  const iso = (day: number) => `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const job = (i: number, rate: number, hours: number, day: number): Job => {
    const { cleanerPay } = priceJob(rate * hours);
    return {
      id: `ref-job-${i}`, customerName: "Customer", type: "Residential",
      address: "—", date: iso(day), time: "10:00", durationHours: hours,
      ratePerHour: rate, cleanerPay, bedrooms: 2, bathrooms: 1, kitchens: 1, commonRooms: 1,
      distanceFromHomeKm: 0, distanceFromPrevKm: null, status: "completed",
    };
  };
  // a cleaner-cancelled (accepted-then-backed-out) job stamped this month
  const cancelledJob = (i: number, day: number): Job => ({
    ...job(i, 9, 3, day), status: "cancelled",
    cleanerCancelledAt: new Date(m.getFullYear(), m.getMonth(), day, 10, 0).getTime(),
  });
  // Elena: hits the goal (90h, good rating, verified, 0 cancellations)
  const elenaJobs = Array.from({ length: 18 }, (_, i) => job(i, 9, 5, (i % 27) + 1));
  // Marcus: short of 80h (only 50h) AND over the cancellation cap — clearly not eligible
  const marcusJobs = [
    ...Array.from({ length: 10 }, (_, i) => job(100 + i, 8, 5, (i % 27) + 1)),
    ...Array.from({ length: 4 }, (_, i) => cancelledJob(200 + i, (i % 20) + 1)),
  ];
  return [
    { name: "Elena R.", verified: true, avgRating: 4.6, jobs: elenaJobs },
    { name: "Marcus T.", verified: true, avgRating: 4.2, jobs: marcusJobs },
  ];
}

interface RefereeRow {
  id: string; name: string; verified: boolean; avg_rating: number;
  jobs: { id: string; date: string; duration_hours: number; rate_per_hour: number; cleaner_pay: number | null;
          status: Job["status"]; cleaner_cancelled_at: string | null }[];
}

function rowToReferee(r: RefereeRow): Referee {
  return {
    id: r.id, name: r.name || "—", verified: r.verified, avgRating: Number(r.avg_rating) || 0,
    jobs: r.jobs.map((j) => ({
      id: j.id, customerName: "Customer", type: "Residential", address: "—", date: j.date, time: "10:00",
      durationHours: Number(j.duration_hours), ratePerHour: Number(j.rate_per_hour),
      cleanerPay: j.cleaner_pay ?? undefined, bedrooms: 0, bathrooms: 0, kitchens: 0, commonRooms: 0,
      distanceFromHomeKm: 0, distanceFromPrevKm: null, status: j.status,
      cleanerCancelledAt: j.cleaner_cancelled_at ? new Date(j.cleaner_cancelled_at).getTime() : undefined,
    })),
  };
}

interface Persisted {
  accounts: Record<string, AccountData>;
  // Map key for the active account: the Supabase user id (uid) for real users,
  // or the demo email for the local-only demo account.
  currentKey: string | null;
  currentEmail: string | null; // the active account's email (session email or demo email)
  loggedIn: boolean;
  role: Role;
  jobs: Job[];
  themePref: ThemePref;
  biometricEnabled: boolean;
  biometricEmail: string | null;
  // last signed-in account, remembered across sign-out so the login screen can
  // offer a quick Face ID unlock instead of forgetting who you are.
  lastAccount: { email: string; name: string } | null;
  guest: boolean;
  guestData: GuestData;
}

function loadPersisted(): Persisted {
  const fallback: Persisted = {
    accounts: { [DEMO_EMAIL]: seededAccount("Savvas") },
    currentKey: null,
    currentEmail: null,
    loggedIn: false,
    role: "customer",
    jobs: SEED_JOBS,
    themePref: "system",
    biometricEnabled: false,
    biometricEmail: null,
    lastAccount: null,
    guest: false, guestData: emptyGuestData(),
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const obj = JSON.parse(raw) as Partial<Persisted> & { dark?: boolean };
    // migrate legacy boolean `dark` to the new themePref
    const themePref: ThemePref = obj.themePref ?? (obj.dark === true ? "dark" : obj.dark === false ? "light" : "system");
    return {
      ...fallback,
      ...obj,
      themePref,
      guest: obj.guest === true,
      guestData: sanitizeGuestData(obj.guestData),
      accounts: { [DEMO_EMAIL]: seededAccount("Savvas"), ...(obj.accounts ?? {}) },
    };
  } catch {
    return fallback;
  }
}

const AppCtx = createContext<AppState | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const init = useRef(loadPersisted());

  const [accounts, setAccounts] = useState<Record<string, AccountData>>(init.current.accounts);
  // currentKey = localStorage map key (uid for real users, demo email for demo).
  const [currentKey, setCurrentKey] = useState<string | null>(init.current.currentKey);
  const currentKeyRef = useRef(currentKey);
  currentKeyRef.current = currentKey;
  // currentEmail = the account's email address (from the Supabase session, or the demo email).
  const [currentEmail, setCurrentEmail] = useState<string | null>(init.current.currentEmail);
  const [loggedIn, setLoggedIn] = useState<boolean>(init.current.loggedIn);
  const [guest, setGuest] = useState<boolean>(init.current.guest);
  const [guestData, setGuestData] = useState<GuestData>(init.current.guestData);
  const guestDataRef = useRef(guestData);
  guestDataRef.current = guestData;
  // guest favourites handed to an account but not yet confirmed in users.favourites
  const guestFavPendingRef = useRef<string[]>([]);
  const [gateReason, setGateReason] = useState<GateReason | null>(null);
  const inApp = loggedIn || guest;
  // true until the initial Supabase session check resolves (avoids a login flash).
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  // true when the user arrived via a password-reset link (show the set-new-password screen).
  const [recovering, setRecovering] = useState<boolean>(false);
  // Unified branded splash ("curtain") shown across cold-open, sign-in and
  // post-login. It is ALWAYS painted on top of the app; `splashUp` true = the
  // curtain is covering, false = it has slid away to reveal the app. It lifts
  // only when the app is genuinely ready:
  //   - not still resolving the initial session (authLoading === false), AND
  //   - either signed out (show Login) OR signed in AND the directory+reviews
  //     data has loaded (dataReady), AND
  //   - a minimum on-screen time has elapsed so it never flashes.
  const MIN_SPLASH_MS = 500; // Android's native launch splash already covers the first beat
  // cold open holds the curtain until the intro (see SplashCurtain) has landed and
  // the wave has finished, with a short beat (wave ends ~1.4 s, sparkle lands ~1.55 s)
  // signed-out opens play the bubbles intro instead (name lands ~1.35 s, sparkle ~1.6 s)
  const reducedMotion = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const COLD_OUT_MS = 1750;
  const COLD_SPLASH_MS = reducedMotion ? 1100 : (!init.current.loggedIn && !init.current.guest ? COLD_OUT_MS : 1650);
  const coldOpen = useRef(!quietBoot);
  const MAX_SPLASH_MS = 5000; // hard cap — curtain always lifts by now, even if data hangs
  const [splashUp, setSplashUp] = useState<boolean>(true); // covering from cold open
  // admin changed commission settings since the cached copy: re-render with them
  const [, setConfigTick] = useState(0);
  useEffect(() => {
    const on = () => setConfigTick((n) => n + 1);
    window.addEventListener(PLATFORM_CONFIG_EVENT, on);
    return () => window.removeEventListener(PLATFORM_CONFIG_EVENT, on);
  }, []);
  const [dataReady, setDataReady] = useState<boolean>(false); // agent dir + reviews loaded
  const authPending = useRef(false); // sign-in in flight: curtain waits for loggedIn + data
  const splashRaisedAt = useRef<number>(Date.now()); // when the curtain last went up
  const prevLoggedIn = useRef<boolean>(init.current.loggedIn);
  // real agent accounts adapted into Cleaner objects, merged with the mock list.
  const [realCleaners, setRealCleaners] = useState<Cleaner[]>([]);
  const lastLoadGuestRef = useRef(false);
  const [busySlots, setBusySlots] = useState<SlotBooking[]>([]);
  const [realReferees, setRealReferees] = useState<Referee[]>([]);
  const [cleanerStats, setCleanerStats] = useState<CleanerStats | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [recapPush, setRecapPushState] = useState(true);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  // reviews loaded from the shared public.reviews table, grouped by cleaner id.
  // Reviews are globally readable, so this is app-wide (not per-account).
  const [dbReviews, setDbReviews] = useState<UserReviews>({});
  const [role, setRole] = useState<Role>(init.current.role);
  const [jobs, setJobs] = useState<Job[]>(init.current.jobs);
  const [themePref, setThemePref] = useState<ThemePref>(init.current.themePref);
  const [dark, setDark] = useState<boolean>(resolveTheme(init.current.themePref));
  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(init.current.biometricEnabled);
  const [biometricEmail, setBiometricEmail] = useState<string | null>(init.current.biometricEmail);
  const [lastAccount, setLastAccount] = useState<{ email: string; name: string } | null>(init.current.lastAccount);
  const [offerBiometric, setOfferBiometric] = useState(false);
  const [verification, setVerification] = useState<IdentityVerification | null>(null);
  const [taxDetails, setTaxDetails] = useState<TaxDetails | null>(null);
  const [taxHoldDue, setTaxHoldDue] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [supportOpen, setSupportOpen] = useState(false);
  const [pushEnabled, setPushEnabled] = useState<boolean>(
    typeof Notification !== "undefined" && Notification.permission === "granted"
  );
  // email-verification state (own users row). Real users only; demo is always
  // treated as verified so the banner never shows for the local demo account.
  const [emailVerified, setEmailVerified] = useState<boolean>(true);

  // current account view (falls back to empty when logged out)
  const acct = (currentKey && accounts[currentKey]) || emptyAccount("Guest");
  setCustomerPro(!!acct.pro);
  setCustomerKind(acct.businessCustomer ? "business" : "residential");
  // agent profile is per-account now
  const agentProfile = acct.agentProfile ?? blankAgentProfile();
  // accounts saved before the approval flow existed: an active cleaner was already live
  const agentStatus: AgentStatus = acct.agentStatus ?? (acct.agentActivated ? "approved" : "setup");
  const agentUnlocked = agentStatus === "approved" || !!acct.agentApprovedAt;
  const company = acct.company ?? null;
  const companyUnlocked = !!company && company.status !== "suspended" && (company.status === "approved" || !!company.approvedAt);

  // A "real" user = a Supabase-authenticated account (not the local demo). Only
  // real users write their profile through to Postgres.
  const isRealUser = !!currentKey && !isDemoKey(currentKey);
  const isDemo = isDemoKey(currentKey);

  // Admin flag gates unfinished/mock features. The admins table is service-role
  // only, so ask admin-api: whoami answers 200 for admins, 403 for everyone else.
  const [adminUid, setAdminUid] = useState<string | null>(null);
  useEffect(() => {
    if (!isRealUser || !currentKey) return;
    let live = true;
    supabase.functions.invoke("admin-api", { body: { action: "whoami" } }).then(({ data, error }) => {
      if (live) setAdminUid(!error && data?.uid === currentKey ? currentKey : null);
    });
    return () => { live = false; };
  }, [currentKey, isRealUser]);
  const isAdmin = currentKey === DEMO_EMAIL || (isRealUser && adminUid === currentKey);

  // Fire-and-forget profile write-through to the Postgres `users` row. Local state
  // is already patched by the caller; this just mirrors the change server-side.
  // Failures are logged, never thrown into render.
  function writeProfile(patch: Partial<ProfileFields>) {
    if (!isRealUser || !currentKey) return;
    const row = profileToRow(patch);
    if (Object.keys(row).length === 0) return;
    supabase.from("users").update(row).eq("id", currentKey).then(({ error }) => {
      // eslint-disable-next-line no-console
      if (error) console.error("profile write-through failed:", error.message);
    });
  }

  // ---- booking / job write-through (real users only) ----
  const logErr = (what: string) => ({ error }: { error: { message: string } | null }) => {
    // eslint-disable-next-line no-console
    if (error) console.error(`${what} failed:`, error.message);
  };
  // Job INSERTs wait for in-flight booking writes: the server checks each job
  // against its booking (same customer, cleaner and date).
  function trackBookingWrite(p: PromiseLike<unknown>) {
    bookingWrites = Promise.all([bookingWrites, p]).catch(() => undefined);
  }
  function dbInsertBookings(bs: Booking[]) {
    if (!isRealUser || !currentKey || bs.length === 0) return;
    trackBookingWrite(supabase.from("bookings").insert(bs.map((b) => ({ ...bookingToRow(b), user_id: currentKey }))).then(logErr("booking insert")));
  }
  function dbUpsertBooking(b: Booking) {
    if (!isRealUser || !currentKey) return;
    trackBookingWrite(supabase.from("bookings").update(bookingToRow(b)).eq("id", b.id).eq("user_id", currentKey).then(logErr("booking update")));
  }
  // patch specific booking columns by id (for status flips etc.)
  function dbPatchBooking(id: string, cols: Record<string, unknown>) {
    if (!isRealUser || !currentKey) return;
    supabase.from("bookings").update(cols).eq("id", id).eq("user_id", currentKey).then(logErr("booking patch"));
  }
  function dbPatchBookingsBySeries(seriesId: string, cols: Record<string, unknown>) {
    if (!isRealUser || !currentKey) return;
    supabase.from("bookings").update(cols).eq("series_id", seriesId).eq("user_id", currentKey).then(logErr("series patch"));
  }
  function dbInsertJobs(js: Job[]): Promise<void> {
    if (!isRealUser || !currentKey || js.length === 0) return Promise.resolve();
    const uid = currentKey;
    return bookingWrites.then(() =>
      supabase.from("jobs").insert(js.map((j) => ({ ...jobToRow(j), customer_uid: uid }))).then(logErr("job insert")),
    );
  }
  function dbPatchJob(id: string, cols: Record<string, unknown>) {
    if (!isRealUser || !currentKey) return;
    supabase.from("jobs").update(cols).eq("id", id).eq("customer_uid", currentKey).then(logErr("job patch"));
  }
  function dbPatchJobsByIds(ids: string[], cols: Record<string, unknown>) {
    if (!isRealUser || !currentKey || ids.length === 0) return;
    supabase.from("jobs").update(cols).in("id", ids).eq("customer_uid", currentKey).neq("status", "completed").then(logErr("jobs patch"));
  }
  function dbInsertNotif(n: AppNotification) {
    if (!isRealUser || !currentKey) return;
    supabase.from("notifications").insert({ ...notifToRow(n), user_id: currentKey }).then(logErr("notif insert"));
  }
  // Agent acting on a job they don't own as customer: the plain dbPatch* calls
  // filter by the actor's user_id and would match nothing (and can't write the
  // customer's rows under RLS). Route job status + linked booking + the
  // customer-facing notification through the service-role Edge Function instead.
  async function agentJobUpdate(
    jobId: string,
    jobCols: Record<string, unknown>,
    bookingId: string | undefined,
    bookingCols: Record<string, unknown> | undefined,
    notif: AppNotification | null,
  ) {
    if (!isRealUser) return;
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;
      const res = await fetch(`${String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "")}/functions/v1/agent-job-update`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, authorization: `Bearer ${token}` },
        body: JSON.stringify({
          jobId, jobCols, bookingId,
          bookingCols,
          notification: notif ? { ...notifToRow(notif) } : undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        // eslint-disable-next-line no-console
        console.error("agent-job-update failed:", res.status, (err as { error?: string }).error ?? "");
        const code = (err as { error?: string }).error;
        if (code === "push_required") void refreshPushHealth();
        agentUpdateFailed(code === "push_required" ? t("Turn on notifications to accept jobs.")
          : res.status === 409 ? t("This request has expired") : undefined);
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("agent-job-update unreachable:", (e as Error).message);
      agentUpdateFailed();
    }
  }
  // The optimistic local change didn't reach the server: tell the agent and
  // re-pull server state so the UI doesn't show a change that never happened.
  function agentUpdateFailed(msg?: string) {
    setErrorToast(msg ?? t("Couldn't save that change. Check your connection and try again."));
    if (currentKey) void hydrateProfile(currentKey, currentEmail || "", false);
  }
  function dbMarkNotifsRead(audience?: NotifAudience) {
    if (!isRealUser || !currentKey) return;
    let q = supabase.from("notifications").update({ read: true }).eq("user_id", currentKey);
    if (audience) q = q.or(`audience.eq.${audience},kind.eq.broadcast`);
    q.then(logErr("notif read"));
  }
  function dbClearNotifs(audience?: NotifAudience) {
    if (!isRealUser || !currentKey) return;
    let q = supabase.from("notifications").delete().eq("user_id", currentKey);
    if (audience) q = q.or(`audience.eq.${audience},kind.eq.broadcast`);
    q.then(logErr("notif clear"));
  }

  function patchAcct(patch: Partial<AccountData>) {
    if (!currentKey) return;
    setAccounts((p) => ({ ...p, [currentKey]: { ...p[currentKey], ...patch } }));
  }
  // Functional bookings update: composes with other booking writes in the same tick
  // (e.g. rebook = dismiss old + add new) instead of clobbering via the stale closure.
  function updateBookings(fn: (bs: Booking[]) => Booking[]) {
    if (!currentKey) return;
    setAccounts((p) => {
      const cur = p[currentKey];
      if (!cur) return p;
      return { ...p, [currentKey]: { ...cur, bookings: fn(cur.bookings ?? []) } };
    });
  }

  // Prepend a notification using a FUNCTIONAL account read so two notify() calls
  // fired back-to-back in the same tick both survive. A plain patchAcct reads the
  // stale `acct` closure, so the second call's notifications base is pre-first and
  // clobbers the first (this is why a customer+agent pair only kept the last one).
  function pushNotif(notif: AppNotification) {
    if (!currentKey) return;
    setAccounts((p) => {
      const cur = p[currentKey];
      if (!cur) return p;
      return { ...p, [currentKey]: { ...cur, notifications: [notif, ...(cur.notifications ?? [])] } };
    });
    firePush(notif);
    dbInsertNotif(notif);
  }

  // Agent-facing alert raised by the customer: a real assigned agent gets it in
  // their own row (+ push) via notify-user; demo / self-assigned stays local.
  function alertAgent(job: Job | undefined, notif: AppNotification) {
    if (isRealUser && job?.cleanerUid && job.cleanerUid !== currentKey) {
      void notifyUser(job.cleanerUid, notif);
      return;
    }
    pushNotif(notif);
  }

  // When bookings are created, auto-send the user's template into each booking's
  // cleaner thread (creating the thread if needed). Functional read so it composes
  // with the booking patch fired in the same tick.
  function fireAutoMessages(bs: Booking[]) {
    if (!currentKey || !bs.length) return;
    setAccounts((p) => {
      const cur = p[currentKey];
      if (!cur) return p;
      const tpl = cur.autoMessageTemplate;
      if (!tpl) return p;
      const threads = [...(cur.messageThreads ?? [])];
      const msgs = [...(cur.messages ?? [])];
      bs.forEach((b) => {
        const threadId = "tc_" + b.cleanerId;
        let thread = threads.find((t) => t.id === threadId);
        if (!thread) {
          thread = {
            id: threadId, kind: "cleaner", guest: b.cleanerName, cleanerId: b.cleanerId,
            property: b.addressNickname, platform: "other",
            subject: "About your cleaning", dateRange: "", lastAt: Date.now(), unread: false,
          };
          threads.unshift(thread);
        }
        const body = renderTemplate(tpl, {
          guest: cur.name || "there", property: b.addressNickname,
          date: b.date, cleaner: b.cleanerName,
        });
        const at = Date.now();
        msgs.push({ id: crypto.randomUUID(), threadId, from: "host", body, at, channel: "airbnb", automated: true });
        const ti = threads.findIndex((t) => t.id === threadId);
        if (ti >= 0) threads[ti] = { ...threads[ti], lastAt: at };
      });
      return { ...p, [currentKey]: { ...cur, messageThreads: threads, messages: msgs } };
    });
  }

  // ---- auto-dispatch: turn OTA guest checkouts into cleaning jobs ----
  // Real signed-up agents only — auto-dispatch never assigns a mock cleaner.
  const dispatchPool: Cleaner[] = [...realCleaners];
  const ownBookingIds = new Set(acct.bookings.map((b) => b.id));
  const slotBookings: SlotBooking[] = [...acct.bookings, ...busySlots.filter((s) => !ownBookingIds.has(s.id!))];
  const isRealCleaner = (id: string) => realCleaners.some((c) => c.id === id);

  // Build a Booking + Job pair for a dispatched cleaning, mirroring
  // CleanerDetail.confirm. Returns the pair (caller persists + notifies).
  function buildDispatchJob(
    booking: ExternalBooking, prop: PropertyAddress, cleaner: Cleaner,
    date: string, time: string, hours: number,
  ) {
    const bid = crypto.randomUUID();
    const jid = crypto.randomUUID();
    const wknd = (() => { const d = new Date(date + "T00:00:00").getDay(); return d === 0 || d === 6; })();
    const rate = wknd ? cleaner.rateWeekend : cleaner.rateWeekday;
    const basePay = +(rate * hours).toFixed(2);
    const { commission, cleanerPay, customerTotal, cleanerNet: jobPay } = priceJob(basePay, undefined, customerMonthHours(acct.bookings, date));
    const jobSlotIds = new Set(jobs.map((j) => j.bookingId ?? j.id));
    const slots: SlotBooking[] = [
      ...jobs.map((j) => ({
        cleanerId: j.cleanerId!, date: j.date, time: j.time, durationHours: j.durationHours, status: j.status, id: j.bookingId ?? j.id,
      })),
      ...busySlots.filter((s) => !jobSlotIds.has(s.id!)),
    ];
    const dec = autoAcceptDecision(cleaner.id, date, time, hours, slots, Date.now(), cleaner);
    const auto = dec.decision === "auto";
    const real = isRealCleaner(cleaner.id);
    const booking2: Booking = {
      id: bid, cleanerId: cleaner.id, cleanerName: cleaner.name, cleanerPhoto: cleaner.photo,
      addressNickname: prop.nickname, address: prop.address, addressId: prop.id,
      date, time, durationHours: hours, ratePerHour: rate, total: customerTotal,
      commission, cleanerPay, scope: "whole",
      status: auto ? "confirmed" : "awaiting", jobId: jid,
      externalBookingId: booking.id, createdAt: Date.now(),
      ...(auto ? { confirmedAt: Date.now() } : {}),
      recurring: false, recurrence: "none",
    };
    const job: Job = {
      id: jid, customerName: prop.nickname || "Short-let", type: "Short-let",
      propertyType: prop.propertyType, apartmentNumber: prop.apartmentNumber, floor: prop.floor,
      address: prop.address, date, time, durationHours: hours, ratePerHour: rate, cleanerPay: jobPay,
      bedrooms: prop.bedrooms, bathrooms: prop.bathrooms, kitchens: prop.kitchens, commonRooms: prop.commonRooms,
      distanceFromHomeKm: 0, distanceFromPrevKm: null, lat: prop.lat, lng: prop.lng,
      status: auto ? "approved" : "pending", cleanerId: cleaner.id,
      cleanerUid: real ? cleaner.id : undefined, bookingId: bid,
      externalBookingId: booking.id, autoAccepted: auto, alertedAt: Date.now(),
      ...(auto ? { respondedAt: Date.now(), response: "accepted" as const } : {}),
    };
    return { booking2, job, real, auto };
  }

  function reconcileDispatch() {
    const bookings = acct.externalBookings ?? [];
    const addrs = acct.addresses;
    const newBookings2: Booking[] = [];
    const newJobs: Job[] = [];
    const patchedExt = bookings.map((b) => ({ ...b }));
    let changed = false;
    const alerts: { audience: "customer" | "agent"; kind: "booking_new" | "booking_modified"; jobId?: string; title: string; body: string; targetUid?: string }[] = [];

    patchedExt.forEach((b) => {
      const prop = addrs.find((a) => a.id === b.addressId);
      const res = dispatchDecision(b, prop, dispatchPool, jobs, Date.now(), busySlots);
      if (res.kind === "assign" && prop) {
        const cleaner = dispatchPool.find((c) => c.id === res.cleanerId)!;
        const { booking2, job, real, auto } = buildDispatchJob(b, prop, cleaner, res.date, res.time, res.hours);
        newBookings2.push(booking2); newJobs.push(job);
        b.dispatchedJobId = job.id; changed = true;
        alerts.push({
          audience: "agent", kind: "booking_new", jobId: job.id,
          title: auto ? "New cleaning" : "New cleaning request",
          body: `${prop.nickname} · guest checkout ${fmtDate(res.date, false, "en-GB")} ${res.time}.`,
          targetUid: real ? cleaner.id : undefined,
        });
        alerts.push({
          audience: "customer", kind: "booking_new",
          title: "Cleaning booked", body: `${cleaner.name} · ${prop.nickname} · ${fmtDate(res.date, false, "en-GB")} ${res.time}.`,
        });
      } else if (res.kind === "needsOwner" && prop) {
        b.dispatchedJobId = "PENDING_OWNER"; changed = true;
        alerts.push({
          audience: "customer", kind: "booking_new",
          title: "Pick a cleaner", body: `No favourite is free for ${prop.nickname}, checkout ${fmtDate(res.date, false, "en-GB")}. Tap to pick.`,
        });
      }
    });

    // cancel jobs whose stay vanished (booking removed while job still open).
    // Only jobs this account dispatched: the shared jobs list also holds jobs
    // where we're the cleaner, whose stays live on someone else's account.
    const liveExtIds = new Set(patchedExt.map((b) => b.id));
    const ownBookingIds = new Set(acct.bookings.map((b) => b.id));
    const cancelledJobIds: string[] = [];
    jobs.forEach((j) => {
      const mine = j.customerUid ? j.customerUid === currentKey : !!j.bookingId && ownBookingIds.has(j.bookingId);
      if (mine && j.externalBookingId && (j.status === "pending" || j.status === "approved") && !liveExtIds.has(j.externalBookingId)) {
        cancelledJobIds.push(j.id);
      }
    });
    if (cancelledJobIds.length) {
      setJobs((p) => p.map((j) => cancelledJobIds.includes(j.id) ? { ...j, status: "cancelled" as const, cancelledAt: Date.now() } : j));
      dbPatchJobsByIds(cancelledJobIds, { status: "cancelled", cancelled_at: new Date().toISOString() });
      changed = true;
    }

    if (!changed && !newJobs.length) return;
    if (newBookings2.length) { patchAcct({ bookings: [...newBookings2, ...acct.bookings], externalBookings: patchedExt }); dbInsertBookings(newBookings2); }
    else { patchAcct({ externalBookings: patchedExt }); }
    // Await the job INSERT before alerting the agent: notify-user verifies the
    // job row server-side (customer_uid/cleaner_uid match), so firing the alert
    // before the row commits 403s and the agent gets no notification/push.
    const jobsInserted = newJobs.length ? (setJobs((p) => [...newJobs, ...p]), dbInsertJobs(newJobs)) : Promise.resolve();
    void jobsInserted.then(() => {
      alerts.forEach((a) => {
        if (a.targetUid) void notifyUser(a.targetUid, { id: crypto.randomUUID(), audience: a.audience, kind: a.kind, jobId: a.jobId, title: a.title, body: a.body, read: false, createdAt: Date.now() });
        else pushNotif({ id: crypto.randomUUID(), audience: a.audience, kind: a.kind, jobId: a.jobId, title: a.title, body: a.body, read: false, createdAt: Date.now() });
      });
    });
  }

  useEffect(() => {
    const snapshot: Persisted = { accounts, currentKey, currentEmail, loggedIn, role, jobs, themePref, biometricEnabled, biometricEmail, lastAccount, guest, guestData };
    localStorage.setItem(KEY, JSON.stringify(snapshot));
  }, [accounts, currentKey, currentEmail, loggedIn, role, jobs, themePref, biometricEnabled, biometricEmail, lastAccount, guest, guestData]);

  // resolve theme whenever the preference changes, and — when following the
  // system — keep it live as the OS scheme flips.
  useEffect(() => {
    setDark(resolveTheme(themePref));
    if (themePref !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themePref]);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  // Auto-dispatch: reconcile whenever the set of guest stays changes (mock links,
  // manual stays, or a real poll later), so new checkouts get cleaning jobs.
  useEffect(() => { reconcileDispatch(); }, [acct.externalBookings?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // One-time cleanup: prune orphaned connected listings + synced guest stays
  // left behind by property deletes that happened before delete-cascade existed.
  useEffect(() => {
    if (!currentKey) return;
    const a = accounts[currentKey];
    if (!a) return;
    const ids = new Set(a.addresses.map((x) => x.id));
    const listings = a.connectedListings ?? [];
    const ext = a.externalBookings ?? [];
    const cleanListings = listings.filter((l) => l.addressId && ids.has(l.addressId));
    const cleanExt = ext.filter((b) => b.addressId && ids.has(b.addressId));
    if (cleanListings.length !== listings.length || cleanExt.length !== ext.length) {
      setAccounts((p) => ({ ...p, [currentKey]: { ...p[currentKey], connectedListings: cleanListings, externalBookings: cleanExt } }));
    }
  }, [currentKey, accounts]);

  async function loadEngagement(uid: string) {
    try {
      const [st, ach] = await Promise.all([
        supabase.from("cleaner_stats").select("*").eq("user_id", uid).maybeSingle(),
        supabase.from("achievements").select("badge, earned_at, seen_at").eq("user_id", uid).eq("side", "cleaner"),
      ]);
      setCleanerStats(st.data ? rowToStats(st.data as CleanerStatsRow) : null);
      setAchievements(((ach.data ?? []) as AchievementRow[]).map(rowToAchievement).filter((a): a is Achievement => !!a));
    } catch {
      setCleanerStats(null);
      setAchievements([]);
    }
  }

  // Pull the Postgres profile + consents for a signed-in user into a local
  // AccountData shell (bookings/jobs stay local this milestone). Preserves any
  // locally-held bookings/jobs already stored under this uid.
  // applyLaunchSide: only honour the launch-side preference on a fresh login.
  // A pull-to-refresh re-hydrate must NOT reset the role, or it would bounce an
  // agent back to the customer side (their current side is not persisted here).
  async function hydrateProfile(uid: string, sessionEmail: string, applyLaunchSide = true) {
    // snapshot before any await: a concurrent hydrate may clear guestData meanwhile
    const gFav = mergeFavourites(guestDataRef.current.favourites, guestFavPendingRef.current);
    if (gFav.length) guestFavPendingRef.current = gFav;
    let profile: ProfileFields | null = null;
    let review: Pick<AccountData, "agentStatus" | "agentReviewNote" | "agentApprovedAt"> | null = null;
    try {
      const { data, error } = await supabase.from("users").select("*").eq("id", uid).maybeSingle();
      if (error) { /* eslint-disable-next-line no-console */ console.error("profile fetch failed:", error.message); }
      if (data) {
        profile = rowToProfile(data as UsersRow);
        const rv = data as { agent_status?: AgentStatus; agent_review_note?: string | null; agent_approved_at?: string | null };
        review = {
          agentStatus: rv.agent_status ?? "setup",
          agentReviewNote: rv.agent_review_note ?? undefined,
          agentApprovedAt: rv.agent_approved_at ? new Date(rv.agent_approved_at).getTime() : undefined,
        };
        // language follows the user: adopt the saved one, or save this device's
        if (profile.lang && profile.lang !== lang) setLang(profile.lang);
        if (!profile.lang) supabase.from("users").update({ lang }).eq("id", uid).then(() => {});
        setEmailVerified(!!(data as { email_verified?: boolean }).email_verified);
        setRecapPushState((data as { recap_push?: boolean }).recap_push !== false);
        // accounts created before referral codes existed: mint + persist one so invite links resolve
        if (!profile.referralCode) {
          const code = makeReferralCode(uid);
          const { error: rcErr } = await supabase.from("users").update({ referral_code: code }).eq("id", uid);
          if (!rcErr) profile.referralCode = code;
        }
      }
    } catch (e) { /* eslint-disable-next-line no-console */ console.error(e); }

    try {
      const { data } = await supabase.rpc("my_referees");
      setRealReferees(Array.isArray(data) ? (data as RefereeRow[]).map(rowToReferee) : []);
    } catch { setRealReferees([]); }
    await loadEngagement(uid);

    // load consent proof rows
    let consents: ConsentRecord[] = [];
    try {
      const { data } = await supabase.from("consents").select("doc_id, version, accepted_at").eq("user_id", uid);
      if (data) consents = data.map((r: { doc_id: string; version: number; accepted_at: string }) =>
        ({ docId: r.doc_id, version: r.version, acceptedAt: new Date(r.accepted_at).getTime() }));
    } catch { /* ignore */ }

    let company: Company | null | undefined;
    try {
      const { data, error } = await supabase.from("companies").select("*").eq("owner_id", uid).maybeSingle();
      if (!error && data) company = { ...rowToCompany(data as CompanyRow), isOwner: true };
      else if (!error) {
        // not an owner: maybe an admin of someone else's company
        const { data: mem, error: mErr } = await supabase.from("company_members").select("company_id")
          .eq("user_id", uid).eq("status", "active").eq("role", "admin").maybeSingle();
        if (!mErr && mem) {
          const { data: co, error: cErr } = await supabase.from("companies").select("*").eq("id", (mem as { company_id: string }).company_id).maybeSingle();
          if (!cErr) company = co ? { ...rowToCompany(co as CompanyRow), isOwner: false } : null;
        } else if (!mErr) company = null;
      }
    } catch { /* keep cached */ }

    // load saved properties (addresses). RLS returns the user's own properties
    // AND any shared with them (partner). Tag the shared ones so the UI can show
    // a badge + hide owner-only controls. (No user_id filter, so shared rows come
    // through; own rows are user_id === uid.)
    let addresses: PropertyAddress[] | null = null;
    try {
      const { data } = await supabase.from("addresses").select("*");
      if (data) addresses = (data as (AddressRow & { user_id: string })[]).map((r) => ({
        ...rowToAddress(r),
        isShared: r.user_id !== uid,
      }));
      // Partners per property: count + identities so the owner can review and
      // revoke access. RLS lets the owner see members of their properties.
      if (addresses?.length) {
        try {
          const { data: members } = await supabase.from("property_members").select("address_id, user_id");
          if (members) {
            const byAddr = new Map<string, { userId: string; name: string }[]>();
            for (const m of members as { address_id: string; user_id: string }[]) {
              const list = byAddr.get(m.address_id) ?? [];
              list.push({ userId: m.user_id, name: nameFor(m.user_id) || t("Partner") });
              byAddr.set(m.address_id, list);
            }
            addresses = addresses.map((a) => {
              const ms = byAddr.get(a.id) ?? [];
              return { ...a, memberCount: ms.length, members: ms };
            });
          }
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }

    // load identity verification (if any)
    try {
      const { data: v } = await supabase.from("identity_verifications")
        .select("doc_type, doc_number, expiry, photos, status").eq("user_id", uid).maybeSingle();
      setVerification(v
        ? { docType: v.doc_type as "id" | "passport", docNumber: v.doc_number ?? undefined, expiry: v.expiry ?? undefined, photos: v.photos ?? [], status: v.status as IdentityVerification["status"] }
        : null);
    } catch { /* ignore */ }

    try {
      const { data: tx } = await supabase.from("tax_details")
        .select("legal_name, birth_date, tin, tin_country, address, city, postcode, country, vat_number").eq("user_id", uid).maybeSingle();
      setTaxDetails(tx
        ? { legalName: tx.legal_name, birthDate: tx.birth_date, tin: tx.tin, tinCountry: tx.tin_country, address: tx.address, city: tx.city, postcode: tx.postcode, country: tx.country, vatNumber: tx.vat_number ?? undefined }
        : null);
    } catch { /* ignore */ }

    // DAC7: payouts held after the request + 2 reminders and 60 days without tax details
    try {
      const { data: tr } = await supabase.from("tax_reminders").select("sent, first_at").eq("user_id", uid).maybeSingle();
      setTaxHoldDue(!!tr && tr.sent >= 3 && !!tr.first_at && Date.now() - new Date(tr.first_at).getTime() >= 60 * 86400e3);
    } catch { /* ignore */ }

    // load saved payment cards from Postgres
    let cards: Card[] | null = null;
    try {
      const { data } = await supabase.from("cards").select("*").eq("user_id", uid);
      if (data) cards = (data as CardRow[]).map(rowToCard);
    } catch { /* ignore */ }

    // load this customer's bookings from Postgres
    // RLS returns own + shared-property bookings (member path).
    let bookings: Booking[] | null = null;
    try {
      const { data } = await supabase.from("bookings").select("*");
      if (data) bookings = (data as BookingRow[]).map(rowToBooking).map(autoCompletePastBooking);
    } catch { /* ignore */ }

    // load jobs this user is involved in — as the booker (customer_uid) OR as the
    // assigned cleaner (cleaner_uid). Dedupe by id.
    let ownedJobs: Job[] | null = null;
    try {
      const coId = company?.id;
      const { data } = await supabase.from("jobs").select("*").or(`customer_uid.eq.${uid},cleaner_uid.eq.${uid}${coId ? `,company_id.eq.${coId}` : ""}`);
      if (data) {
        const seen = new Set<string>();
        ownedJobs = (data as JobRow[]).map(rowToJob).map(autoCompletePastJob).filter((j) => (seen.has(j.id) ? false : (seen.add(j.id), true)));
      }
    } catch { /* ignore */ }

    // load in-app notifications
    let notifs: AppNotification[] | null = null;
    try {
      const { data } = await supabase.from("notifications").select("*").eq("user_id", uid);
      if (data) notifs = (data as NotifRow[]).map(rowToNotif);
    } catch { /* ignore */ }

    // load channel-manager listings + synced guest stays
    // RLS returns own + shared-property listings/stays (member path).
    let listings: ConnectedListing[] | null = null;
    try {
      const { data } = await supabase.from("connected_listings").select("*");
      if (data) listings = (data as ListingRow[]).map(rowToListing);
    } catch { /* ignore */ }
    let extBookings: ExternalBooking[] | null = null;
    try {
      const { data } = await supabase.from("external_bookings").select("*");
      if (data) extBookings = (data as ExternalBookingRow[]).map(rowToExternalBooking);
    } catch { /* ignore */ }

    setAccounts((p) => {
      const prev = p[uid];
      const base: AccountData = prev ?? emptyAccount(profile?.name || "New user");
      return {
        ...p,
        [uid]: {
          ...base,
          name: profile?.name ?? base.name,
          phone: profile?.phone ?? base.phone,
          agentActivated: profile?.agentActivated ?? base.agentActivated,
          ...(review ?? {}),
          launchSide: profile?.launchSide ?? base.launchSide,
          agentProfile: profile?.agentProfile ?? base.agentProfile,
          referralCode: profile?.referralCode ?? base.referralCode,
          referredByCode: profile?.referredByCode ?? base.referredByCode,
          customerRep: profile?.customerRep ?? base.customerRep,
          supplyWarningAckVersion: profile?.supplyWarningAckVersion ?? base.supplyWarningAckVersion,
          accountNo: profile?.accountNo ?? base.accountNo,
          favourites: gFav.length
            ? mergeFavourites(mergeFavourites(base.favourites, profile?.favourites), gFav)
            : profile?.favourites ?? base.favourites,
          pro: profile?.pro ?? base.pro,
          // fall back to local: signup seeds it before the users-row write lands
          businessCustomer: profile?.businessCustomer ?? base.businessCustomer ?? null,
          company: company !== undefined ? company : base.company,
          accountKind: profile?.accountKind ?? base.accountKind,
          autoMessageTemplate: profile?.autoMessageTemplate ?? base.autoMessageTemplate,
          emailNotifications: profile?.emailNotifications ?? base.emailNotifications,
          pushNotifications: profile?.pushNotifications ?? base.pushNotifications,
          marketingOptIn: profile?.marketingOptIn ?? base.marketingOptIn,
          promoPush: profile?.promoPush ?? base.promoPush,
          prefsConfirmed: profile?.prefsConfirmed ?? base.prefsConfirmed,
          messageThreads: base.messageThreads,
          messages: base.messages,
          consents: consents.length ? consents : (base.consents ?? []),
          addresses: addresses ?? base.addresses,
          cards: cards ?? base.cards,
          bookings: bookings ?? base.bookings,
          notifications: notifs ?? base.notifications,
          connectedListings: listings ?? base.connectedListings,
          // keep client-only dispatch fields (dispatchedJobId, late flag pre-migration)
          externalBookings: extBookings
            ? extBookings.map((e) => {
                const loc = (base.externalBookings ?? []).find((x) => x.id === e.id);
                const merged = loc ? { ...loc, ...e, lateCheckout: e.lateCheckout ?? loc.lateCheckout, lateHours: e.lateHours ?? loc.lateHours } : e;
                if (merged.dispatchedJobId) return merged;
                // recover the dispatch link from the persisted turnaround booking
                const linked = (bookings ?? base.bookings).find((b) => b.externalBookingId === e.id && b.jobId);
                return linked ? { ...merged, dispatchedJobId: linked.jobId } : merged;
              })
            : base.externalBookings,
        },
      };
    });
    // jobs live in top-level state; replace with this customer's owned jobs
    if (ownedJobs) setJobs(ownedJobs);
    setCurrentKey(uid);
    setCurrentEmail(sessionEmail);
    setLoggedIn(true);
    if (gFav.length && profile) {
      const merged = mergeFavourites(profile.favourites, gFav);
      void supabase.from("users").update(profileToRow({ favourites: merged })).eq("id", uid)
        .then(({ error }) => {
          if (error) console.error("guest favourites merge failed:", error.message);
          else guestFavPendingRef.current = [];
        });
    }
    // keep the held pick until the Shell consumes it; drop everything else
    setGuest(false);
    setGateReason(null);
    setGuestData((g) => ({ ...emptyGuestData(), pick: g.pick }));
    // clear any stale optimistic reviews from localStorage — real users get truth from DB
    setAccounts((p) => p[uid] ? { ...p, [uid]: { ...p[uid], reviews: {} } } : p);
    // remember this account across sign-out so the login screen can offer a
    // quick Face ID unlock instead of forgetting who signed in.
    setLastAccount({ email: sessionEmail, name: profile?.name || "" });
    // honour launch preference — only on a fresh login, never on refresh
    if (applyLaunchSide) {
      const pref = profile?.launchSide ?? "customer";
      if (pref === "agent" && profile?.agentActivated && (review?.agentStatus === "approved" || review?.agentApprovedAt)) setRole("agent");
      else if (pref === "business" && company && company.status !== "suspended" && (company.status === "approved" || company.approvedAt)) setRole("business");
      else if (pref === "customer") setRole("customer");
    }
    // if this device already granted push, make sure its subscription is saved
    // under the now-signed-in account
    void syncExistingSubscription();
  }

  function signInError(error: { code?: string; message?: string } | null): string {
    if (error?.code === "user_banned" || /banned/i.test(error?.message ?? "")) return t("This account is suspended. Contact support.");
    return error?.message ?? t("Sign in failed");
  }

  // real sign-in
  async function doLogin(email: string, password: string): Promise<{ error?: string }> {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !data.user) return { error: signInError(error) };
    await hydrateProfile(data.user.id, data.user.email ?? email.trim());
    return {};
  }

  // real sign-up (email + password). Trigger creates the users row; we then write
  // phone + referral code. Consent is captured later on the mandatory screen.
  async function doSignup(email: string, password: string, name: string, phone?: string, referredByCode?: string,
    business?: { companyName: string; vatNo?: string } | null): Promise<{ error?: string }> {
    const cameFromGuest = guest; // engagement: users.from_guest
    void cameFromGuest;
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password,
      options: { data: { name } },
    });
    if (error || !data.user) return { error: error?.message ?? t("Sign up failed") };
    const uid = data.user.id;
    const code = referredByCode?.trim().toUpperCase() || undefined;
    // seed local shell immediately so the app is usable without waiting on the row
    const biz = business?.companyName.trim() ? { companyName: business.companyName.trim(), vatNo: business.vatNo?.trim() || undefined } : null;
    const seedFav = guestDataRef.current.favourites;
    guestFavPendingRef.current = seedFav;
    setAccounts((p) => ({ ...p, [uid]: { ...emptyAccount(name || "New user", code, false, phone?.trim() || ""), businessCustomer: biz, favourites: seedFav } }));
    setCurrentKey(uid);
    setCurrentEmail(data.user.email ?? email.trim());
    setLastAccount({ email: data.user.email ?? email.trim(), name });
    setRole("customer");
    setLoggedIn(true);
    setGuest(false);
    setGuestData((g) => ({ ...emptyGuestData(), pick: g.pick }));
    setGateReason(null);
    if (data.session) void isBiometricAvailable().then((ok) => { if (ok) setOfferBiometric(true); });
    // new account starts unverified — show the banner + send the welcome/verify email
    setEmailVerified(false);
    // write-through phone + referral + name to the (trigger-created) users row
    const { error: e } = await supabase.from("users").update({
      name, phone: phone?.trim() || null, referred_by_code: code ?? null,
      referral_code: makeReferralCode(uid),
      business_customer: biz ? { company_name: biz.companyName, vat_no: biz.vatNo ?? null } : null,
      favourites: seedFav.length ? seedFav : undefined,
    }).eq("id", uid);
    // eslint-disable-next-line no-console
    if (e) console.error("signup profile write failed:", e.message);
    else if (seedFav.length) guestFavPendingRef.current = [];
    // fire the branded welcome + verify email (best-effort; needs a live session)
    void sendWelcomeEmail(name);
    return {};
  }

  async function doLogout(opts?: { forget?: boolean }) {
    const leaving = currentKey;
    // Local scope: the default (global) also kills this account's admin dashboard and other devices.
    await supabase.auth.signOut({ scope: "local" });
    guestFavPendingRef.current = [];
    if (opts?.forget && leaving) {
      setAccounts((p) => { const { [leaving]: _gone, ...rest } = p; return rest; });
      setJobs([]);
      setLastAccount(null);
      if (biometricEmail === currentEmail?.toLowerCase()) { setBiometricEnabled(false); setBiometricEmail(null); }
      setLoggedIn(false);
      setGuest(false); setGuestData(emptyGuestData());
      setCurrentKey(null);
      setCurrentEmail(null);
      setAccountOpen(false);
      return;
    }
    // don't leave a real user's addresses/bookings/cards on a shared device;
    // everything is re-hydrated from Supabase on next sign-in
    if (leaving && !isDemoKey(leaving)) {
      setAccounts((p) => {
        const old = p[leaving];
        if (!old) return p;
        return { ...p, [leaving]: { ...emptyAccount(""), emailNotifications: old.emailNotifications, pushNotifications: old.pushNotifications, marketingOptIn: old.marketingOptIn, promoPush: old.promoPush, prefsConfirmed: old.prefsConfirmed } };
      });
      setJobs([]);
    }
    setLoggedIn(false);
    setGuest(false); setGuestData(emptyGuestData());
    setCurrentKey(null);
    setCurrentEmail(null);
    setAccountOpen(false); // don't re-open the account sheet on next sign-in
  }

  // local-only demo account — never touches Supabase, full seed data.
  function loginDemo(variant: DemoVariant = "customer", name?: string, biz?: { companyName: string; vatNo?: string } | null, phone?: string) {
    resetDemoTeam(variant === "signup");
    const key = DEMO_KEY_OF[variant];
    if (variant === "signup") try { localStorage.removeItem("cind-guide:" + key); } catch { /* ignore */ }
    // business/staff/signup demos always start fresh so the walkthrough is repeatable
    setAccounts((p) => (variant === "customer" && p[key] ? p : { ...p, [key]: { ...demoAccountFor(variant, name), ...(biz ? { businessCustomer: biz } : {}), ...(phone ? { phone } : {}) } }));
    if (variant === "business" || variant === "staff") {
      const demo = demoCompanyJobs().filter((j) => variant === "business" || j.cleanerUid === STAFF_DEMO_EMAIL);
      setJobs((prev) => [...prev.filter((j) => !j.id.startsWith("dj")), ...demo]);
    }
    currentKeyRef.current = key; // session bootstrap may resolve before the re-render
    setCurrentKey(key);
    setCurrentEmail(key);
    setRole(variant === "business" ? "business" : variant === "staff" ? "agent" : "customer");
    setLoggedIn(true);
  }

  // Track the signed-out -> signed-in edge. The curtain is raised explicitly by
  // beginAuthTransition() on the sign-in tap (before the network await), so we
  // do NOT re-raise here — doing so reset the min-duration clock and caused the
  // exit slide to run twice. This effect only keeps prevLoggedIn in sync.
  useEffect(() => {
    prevLoggedIn.current = loggedIn;
  }, [loggedIn]);

  // Unified splash controller: decide when the curtain may lift. It lifts once
  // the initial session is resolved AND (signed out, or signed in with data
  // loaded), but never before MIN_SPLASH_MS has elapsed since it went up. A ref
  // latch guarantees the lift timer is armed at most ONCE per raise, so the exit
  // slide can never fire twice even if deps churn during hydration.
  // HARD SAFETY CAP — armed ONCE each time the curtain goes up, keyed only on
  // `splashUp` so churn in the other deps can't clear/re-arm (and thus never
  // fire) it. No matter what happens with auth or data, the curtain lifts by
  // MAX_SPLASH_MS. The app renders underneath; late data just fills in.
  useEffect(() => {
    if (!splashUp) return;
    const cap = setTimeout(() => setSplashUp(false), MAX_SPLASH_MS);
    return () => clearTimeout(cap);
  }, [splashUp]);

  // Normal lift: once ready (session resolved + signed out, or data loaded),
  // lift after MIN_SPLASH_MS. Latched so it schedules at most once per raise.
  const liftArmed = useRef(false);
  useEffect(() => {
    if (!splashUp) { liftArmed.current = false; authPending.current = false; coldOpen.current = false; return; } // reset for next raise
    if (liftArmed.current) return;                        // already scheduled
    // mid sign-in, "still logged out" is NOT ready — lifting then reveals the
    // faded Login hero, which reads as a second loading screen
    const ready = !authLoading && (authPending.current ? loggedIn && dataReady : (!inApp || dataReady));
    if (!ready) return;
    liftArmed.current = true;
    const elapsed = Date.now() - splashRaisedAt.current;
    const wait = Math.max(0, (coldOpen.current ? COLD_SPLASH_MS : MIN_SPLASH_MS) - elapsed);
    const t = setTimeout(() => setSplashUp(false), wait);
    return () => clearTimeout(t);
  }, [splashUp, authLoading, loggedIn, inApp, dataReady]);

  // Fetch the public agent directory once the user is signed in (RLS on the view
  // requires an authenticated session). Adapts each real agent into a Cleaner.
  useEffect(() => {
    if (!loggedIn && !guest) { setRealCleaners([]); setDataReady(false); lastLoadGuestRef.current = false; return; }
    if (!loggedIn && guest) {
      lastLoadGuestRef.current = true;
      let active = true; let settled = 0;
      const markSettled = () => { if (active && ++settled >= 2) setDataReady(true); };
      const settleTimer = setTimeout(() => { if (active) setDataReady(true); }, 4000);
      supabase.from("guest_agents").select("*").then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("guest_agents fetch failed:", error.message);
        const list = ((data ?? []) as Omit<PublicAgentRow, "account_no">[])
          .map((r) => agentRowToCleaner({ ...r, account_no: null }))
          .filter((c): c is Cleaner => c !== null)
          .map((c) => ({ ...c, city: "" }));
        setRealCleaners(list);
        markSettled();
      });
      supabase.from("guest_reviews").select("*").then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("guest_reviews fetch failed:", error.message);
        const grouped: UserReviews = {};
        for (const r of (data ?? []) as Omit<ReviewRow, "author_id">[]) {
          (grouped[r.cleaner_id] ??= []).push(rowToReview({ ...r, author_id: null }));
        }
        for (const k of Object.keys(grouped)) grouped[k].sort((a, b) => (a.date < b.date ? 1 : -1));
        setDbReviews(grouped);
        markSettled();
      });
      return () => { active = false; clearTimeout(settleTimer); };
    }
    // drop the city-less guest list so it never shows to a signed-in user
    if (lastLoadGuestRef.current) { setRealCleaners([]); setDataReady(false); lastLoadGuestRef.current = false; }
    let active = true;
    // dataReady gates the splash lift: flip true once BOTH loads settle (ok or
    // error — an error shouldn't trap the user behind the curtain forever).
    let settled = 0;
    const markSettled = () => { if (active && ++settled >= 2) setDataReady(true); };
    // Safety net: if a Supabase request hangs (its .then never fires), force
    // both loads "settled" after a few seconds so dataReady still flips and the
    // curtain lifts. Data that arrives later still updates state normally.
    const settleTimer = setTimeout(() => { if (active) setDataReady(true); }, 4000);
    supabase.from("public_agents").select("*").then(({ data, error }) => {
      if (!active) return;
      if (error) { /* eslint-disable-next-line no-console */ console.error("public_agents fetch failed:", error.message); markSettled(); return; }
      const list = (data as PublicAgentRow[])
        .map((r) => agentRowToCleaner(r))
        .filter((c): c is Cleaner => c !== null)
        // never list the current user as a bookable cleaner to themselves
        .filter((c) => c.id !== currentKey);
      setRealCleaners(list);
      markSettled();
    });
    // Load the shared reviews table (globally readable) and group by cleaner id
    // so every browsing customer sees the same, persisted reviews.
    supabase.from("reviews").select("*").then(({ data, error }) => {
      if (!active) return;
      if (error) { /* eslint-disable-next-line no-console */ console.error("reviews fetch failed:", error.message); markSettled(); return; }
      const grouped: UserReviews = {};
      for (const row of (data as ReviewRow[])) {
        (grouped[row.cleaner_id] ??= []).push(rowToReview(row));
      }
      // newest first within each cleaner
      for (const k of Object.keys(grouped)) grouped[k].sort((a, b) => (a.date < b.date ? 1 : -1));
      setDbReviews(grouped);
      markSettled();
    });
    return () => { active = false; clearTimeout(settleTimer); };
  }, [loggedIn, guest, currentKey]);

  useEffect(() => {
    if (!loggedIn || isDemoKey(currentKey)) { setBusySlots([]); return; }
    let active = true;
    const load = () => {
      supabase.rpc("cleaner_busy_slots").then(({ data, error }) => {
        if (!active) return;
        if (error) { /* eslint-disable-next-line no-console */ console.error("busy slots fetch failed:", error.message); return; }
        type Row = { cleaner_id: string; slot_id: string; date: string; time: string; duration_hours: number | string; status: string };
        setBusySlots((data as Row[]).map((r) => ({
          cleanerId: r.cleaner_id, id: r.slot_id, date: r.date, time: r.time,
          durationHours: Number(r.duration_hours), status: r.status,
        })));
      });
    };
    load();
    const t = setInterval(load, 2 * 60 * 1000);
    return () => { active = false; clearInterval(t); };
  }, [loggedIn, currentKey, acct.bookings.length]);

  // Resolve a user id -> display name for the messaging list: real agent
  // directory first, then the signed-in user's own name, else "".
  function nameFor(uid: string): string {
    if (uid === currentKey) return acct.name || "";
    // agent in the public directory
    const c = realCleaners.find((x) => x.id === uid);
    if (c) return c.name;
    // otherwise resolve via jobs I'm involved in: the counterparty is either the
    // job's customer (customer_uid) or its cleaner. This covers an AGENT looking
    // up a CUSTOMER's name (customers aren't in the cleaner directory).
    for (const j of jobs) {
      if (j.customerUid === uid && j.customerName) return j.customerName;
      if (j.cleanerUid === uid && j.cleanerId) {
        const cc = realCleaners.find((x) => x.id === j.cleanerId);
        if (cc) return cc.name;
      }
    }
    return "";
  }
  // Live profile-photo resolver for a chat counterparty. Agents carry an
  // optional uploaded photoUrl in the public directory; returns undefined when
  // there's no photo (the UI then falls back to the default avatar).
  function photoFor(uid: string): string | undefined {
    if (uid === currentKey) return acct.agentProfile?.photoUrl || undefined;
    const c = realCleaners.find((x) => x.id === uid);
    if (c?.photoUrl) return c.photoUrl;
    for (const j of jobs) {
      if (j.cleanerUid === uid && j.cleanerId) {
        const cc = realCleaners.find((x) => x.id === j.cleanerId);
        if (cc?.photoUrl) return cc.photoUrl;
      }
    }
    return undefined;
  }

  function setMessageStatus(uid: string, msgId: string, status: ChatMessage["status"]) {
    setAccounts((p) => {
      const cur = p[uid];
      if (!cur?.messages?.some((x) => x.id === msgId)) return p;
      return { ...p, [uid]: { ...cur, messages: cur.messages.map((x) => (x.id === msgId ? { ...x, status } : x)) } };
    });
  }

  // Insert one chat message; on success bump the thread and notify, on failure
  // leave it marked "failed" so the chat offers a retry.
  function persistMessage(uid: string, threadId: string, m: ChatMessage, otherPartyUid?: string, cleanerUid?: string) {
    supabase.from("messages").insert({ id: m.id, thread_id: threadId, from_user_id: uid, body: m.body }).then(({ error }) => {
      // 23505 = the row already landed on an earlier attempt whose response was lost
      if (error && error.code !== "23505") {
        // eslint-disable-next-line no-console
        console.error("message insert failed:", error.message);
        setMessageStatus(uid, m.id, "failed");
        return;
      }
      setMessageStatus(uid, m.id, undefined);
      if (error) return;
      supabase.from("message_threads").update({ last_message_at: new Date(m.at).toISOString() }).eq("id", threadId).then(({ error: e2 }) => {
        // eslint-disable-next-line no-console
        if (e2) console.error("thread bump failed:", e2.message);
      });
      if (otherPartyUid) {
        const preview = m.body.length > 60 ? m.body.slice(0, 60) + "…" : m.body;
        const audience: NotifAudience = otherPartyUid === cleanerUid ? "agent" : "customer";
        void notifyUser(otherPartyUid, {
          id: crypto.randomUUID(), audience, kind: "message",
          title: "New message", body: preview, read: false, createdAt: Date.now(),
        });
      }
    }, (e: unknown) => {
      // network-level rejection (offline) never reaches the error branch above
      // eslint-disable-next-line no-console
      console.error("message insert failed:", e);
      setMessageStatus(uid, m.id, "failed");
    });
  }

  function applyGuestRow(uid: string, row: GuestMsgRow, eb?: ExternalBooking) {
    setAccounts((p) => {
      const cur = p[uid];
      if (!cur) return p;
      const threads = cur.messageThreads ?? [];
      const thread = threads.find((t) => t.id === row.external_booking_id);
      if (!thread && !eb) {
        supabase.from("external_bookings").select("*").eq("id", row.external_booking_id).maybeSingle()
          .then(({ data }) => { if (data) applyGuestRow(uid, row, rowToExternalBooking(data as ExternalBookingRow)); });
        return p;
      }
      const m = rowToGuestMessage(row, thread?.platform ?? eb?.platform);
      const msgs = cur.messages ?? [];
      if (msgs.some((x) => x.id === m.id)) return p;
      // my own send landing before the function responds: swap the optimistic copy
      const pending = row.source === "host" && row.sent_by === uid
        ? msgs.find((x) => x.threadId === m.threadId && x.status && x.body === m.body)
        : undefined;
      const nextMsgs = pending ? msgs.map((x) => (x === pending ? m : x)) : [...msgs, m];
      const unread = row.source === "guest" && !row.read;
      const nextThreads = thread
        ? threads.map((t) => (t.id === thread.id ? { ...t, lastAt: Math.max(t.lastAt, m.at), subject: m.body, unread: t.unread || unread } : t))
        : [guestThread(eb!, cur.addresses ?? [], m, unread), ...threads];
      return { ...p, [uid]: { ...cur, messages: nextMsgs, messageThreads: nextThreads } };
    });
  }

  // Send a host message to a Beds24 guest via the edge function; the function
  // writes the guest_messages row, whose id replaces the optimistic one.
  function sendGuestMessage(uid: string, threadId: string, m: ChatMessage) {
    supabase.functions.invoke("beds24-messages", { body: { externalBookingId: threadId, message: m.body } }).then(({ data, error }) => {
      const row = (data as { message?: GuestMsgRow } | null)?.message;
      if (error || !row) {
        // eslint-disable-next-line no-console
        console.error("guest message send failed:", error?.message ?? "no row");
        setMessageStatus(uid, m.id, "failed");
        return;
      }
      setAccounts((p) => {
        const cur = p[uid];
        if (!cur) return p;
        const msgs = cur.messages ?? [];
        const landed = msgs.some((x) => x.id === row.id);
        const next = landed
          ? msgs.filter((x) => x.id !== m.id)
          : msgs.map((x) => (x.id === m.id ? { ...x, id: row.id, status: undefined } : x));
        return { ...p, [uid]: { ...cur, messages: next } };
      });
    }, (e: unknown) => {
      // eslint-disable-next-line no-console
      console.error("guest message send failed:", e);
      setMessageStatus(uid, m.id, "failed");
    });
  }

  // ---- messaging: load my threads + messages on login (real users only) ----
  // RLS scopes both selects to threads I'm a party to. This REPLACES local
  // threads/messages for real users so no stale seed leaks in.
  useEffect(() => {
    if (!isRealUser || !currentKey) return;
    let active = true;
    const uid = currentKey;
    Promise.all([
      supabase.from("message_threads").select("*"),
      supabase.from("messages").select("*"),
      supabase.from("guest_messages").select("*"),
    ]).then(async ([tRes, mRes, gRes]) => {
      if (!active) return;
      if (tRes.error) { /* eslint-disable-next-line no-console */ console.error("message_threads fetch failed:", tRes.error.message); return; }
      if (mRes.error) { /* eslint-disable-next-line no-console */ console.error("messages fetch failed:", mRes.error.message); return; }
      // eslint-disable-next-line no-console
      if (gRes.error) console.error("guest_messages fetch failed:", gRes.error.message);
      const msgRows = (mRes.data as MessageRow[]) ?? [];
      const gRows = gRes.error ? [] : ((gRes.data as GuestMsgRow[]) ?? []);
      const ebIds = [...new Set(gRows.map((r) => r.external_booking_id))];
      let ebs: ExternalBooking[] = [];
      if (ebIds.length) {
        const { data, error } = await supabase.from("external_bookings").select("*").in("id", ebIds);
        // eslint-disable-next-line no-console
        if (error) console.error("external_bookings fetch failed:", error.message);
        ebs = ((data as ExternalBookingRow[]) ?? []).map(rowToExternalBooking);
      }
      if (!active) return;
      const platformOf = new Map(ebs.map((b) => [b.id, b.platform]));
      const guestMsgs = gRows.filter((r) => platformOf.has(r.external_booking_id))
        .map((r) => rowToGuestMessage(r, platformOf.get(r.external_booking_id)));
      const msgs = [...msgRows.map((r) => rowToMessage(r, uid)), ...guestMsgs].sort((a, b) => a.at - b.at);
      const cleanerThreads = ((tRes.data as ThreadRow[]) ?? [])
        .map((r) => {
          const t = rowToThread(r, uid, nameFor);
          t.unread = msgRows.some((mr) => mr.thread_id === r.id && mr.from_user_id !== uid && mr.read === false);
          return t;
        });
      setAccounts((p) => {
        const cur = p[uid];
        if (!cur) return p;
        const guestThreads = ebs.map((b) => {
          const own = msgs.filter((m) => m.threadId === b.id);
          const unread = gRows.some((r) => r.external_booking_id === b.id && r.source === "guest" && !r.read);
          return guestThread(b, cur.addresses ?? [], own[own.length - 1], unread);
        });
        const threads = [...cleanerThreads, ...guestThreads].sort((a, b) => b.lastAt - a.lastAt);
        // keep my unsent messages so a reload doesn't silently drop them
        const ids = new Set(msgs.map((m) => m.id));
        const unsent = (cur.messages ?? [])
          .filter((m) => m.status && !ids.has(m.id) && threads.some((t) => t.id === m.threadId))
          .map((m) => ({ ...m, status: "failed" as const }));
        return { ...p, [uid]: { ...cur, messageThreads: threads, messages: [...msgs, ...unsent].sort((a, b) => a.at - b.at) } };
      });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, currentKey]);

  // ---- messaging realtime: append incoming messages for my threads ----
  useEffect(() => {
    if (!isRealUser || !currentKey) return;
    const uid = currentKey;
    const ch = supabase
      .channel("msg-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
        const row = payload.new as MessageRow;
        const m = rowToMessage(row, uid);
        // If this message is for a thread I don't have locally yet (the OTHER
        // party created the thread), fetch that thread first, then append the
        // message — otherwise the very first message of a new thread is missed.
        setAccounts((p) => {
          const cur = p[uid];
          if (!cur) return p;
          const threads = cur.messageThreads ?? [];
          const known = threads.some((t) => t.id === row.thread_id);
          const msgs = cur.messages ?? [];
          if (msgs.some((x) => x.id === m.id)) return p; // dedupe optimistic send

          if (!known) {
            // fetch the thread (RLS lets me read it only if I'm a party) and add
            // it; append the message once it's in. Done outside this updater.
            supabase.from("message_threads").select("*").eq("id", row.thread_id).maybeSingle()
              .then(({ data }) => {
                if (!data) return; // not my thread (RLS) — ignore
                const t = rowToThread(data as ThreadRow, uid, nameFor);
                t.lastAt = m.at; t.unread = row.from_user_id !== uid;
                setAccounts((p2) => {
                  const cur2 = p2[uid];
                  if (!cur2) return p2;
                  const th2 = cur2.messageThreads ?? [];
                  const ms2 = cur2.messages ?? [];
                  const threadsNext = th2.some((x) => x.id === t.id) ? th2 : [t, ...th2];
                  const msgsNext = ms2.some((x) => x.id === m.id) ? ms2 : [...ms2, m];
                  return { ...p2, [uid]: { ...cur2, messageThreads: threadsNext, messages: msgsNext } };
                });
              });
            return p; // no synchronous change; the async fetch above applies it
          }

          const nextThreads = threads.map((t) =>
            t.id === row.thread_id
              ? { ...t, lastAt: m.at, unread: row.from_user_id !== uid }
              : t);
          return { ...p, [uid]: { ...cur, messages: [...msgs, m], messageThreads: nextThreads } };
        });
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "guest_messages" }, (payload) => {
        applyGuestRow(uid, payload.new as GuestMsgRow);
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, currentKey]);

  // ---- support chat: load my conversation + stream new messages ----
  useEffect(() => {
    setSupportMessages([]);
    if (!isRealUser || !currentKey) return;
    const uid = currentKey;
    type Row = { id: string; from_admin: boolean; body: string; read: boolean; created_at: string };
    const toMsg = (r: Row): SupportMessage => ({ id: r.id, fromAdmin: r.from_admin, body: r.body, read: r.read, at: new Date(r.created_at).getTime() });
    let active = true;
    supabase.from("support_messages").select("id,from_admin,body,read,created_at")
      .eq("user_id", uid).order("created_at", { ascending: true }).limit(500)
      .then(({ data }) => { if (active && data) setSupportMessages((data as Row[]).map(toMsg)); });
    const ch = supabase
      .channel("support-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: "user_id=eq." + uid }, (payload) => {
        const m = toMsg(payload.new as Row);
        setSupportMessages((p) => (p.some((x) => x.id === m.id) ? p : [...p, m]));
      })
      .subscribe();
    return () => { active = false; supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, currentKey]);

  async function sendSupport(text: string): Promise<boolean> {
    const body = text.trim().slice(0, 2000);
    if (!body || !isRealUser || !currentKey) return false;
    const id = crypto.randomUUID();
    setSupportMessages((p) => [...p.filter((m) => !(m.status === "failed" && m.body === body)), { id, fromAdmin: false, body, read: false, at: Date.now(), status: "sending" }]);
    const { error } = await supabase.from("support_messages").insert({ id, user_id: currentKey, author_id: currentKey, body });
    setSupportMessages((p) => p.map((m) => (m.id === id ? { ...m, status: error ? "failed" : undefined } : m)));
    return !error;
  }

  function markSupportRead() {
    if (!isRealUser || !currentKey) return;
    if (!supportMessages.some((m) => m.fromAdmin && !m.read)) return;
    setSupportMessages((p) => p.map((m) => (m.fromAdmin ? { ...m, read: true } : m)));
    supabase.from("support_messages").update({ read: true })
      .eq("user_id", currentKey).eq("from_admin", true).eq("read", false).then(() => {});
  }

  // ---- live data: re-hydrate when my data changes ----
  // Keeps the calendar, property list, notifications, cards, verification and
  // reviews current without a manual refresh. Changes on the "profile" tables
  // trigger a debounced hydrateProfile; review changes refetch the shared
  // reviews. The debounce coalesces bursts.
  useEffect(() => {
    if (!isRealUser || !currentKey) return;
    const uid = currentKey;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let revTimer: ReturnType<typeof setTimeout> | null = null;
    // profile/data re-hydrate (bookings, addresses, cards, verification, notifications, profile)
    const bump = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void hydrateProfile(uid, currentEmail || "", false); }, 400);
    };
    // reviews live in a separate app-wide map — refetch just those
    const bumpReviews = () => {
      if (revTimer) clearTimeout(revTimer);
      revTimer = setTimeout(() => {
        supabase.from("reviews").select("*").then(({ data, error }) => {
          if (error || !data) return;
          const grouped: UserReviews = {};
          for (const row of data as ReviewRow[]) (grouped[row.cleaner_id] ??= []).push(rowToReview(row));
          for (const k of Object.keys(grouped)) grouped[k].sort((a, b) => (a.date < b.date ? 1 : -1));
          setDbReviews(grouped);
        });
      }, 400);
    };
    const ch = supabase
      .channel("live-" + uid)
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "addresses" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "property_members" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, (p) => {
        bump();
        if (p.eventType !== "INSERT") return;
        const n = p.new as { user_id?: string; audience?: string; kind?: string };
        if (n.user_id !== uid || n.audience !== "customer") return;
        // Instant bookings insert their own "accepted" row while Confirmed is already celebrating.
        if (n.kind === "booking_accepted" && !location.hash.startsWith("#/confirmed")) feel("accepted");
        else if (n.kind === "job_completed") feel("done");
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "cards" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "identity_verifications" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "connected_listings" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "external_bookings" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "consents" }, bump)
      .on("postgres_changes", { event: "*", schema: "public", table: "companies" }, (p) => {
        const row = p.new as CompanyRow | undefined;
        const key = currentKeyRef.current;
        if (!row?.id || !key) return;
        // RLS also shows members their company: only refresh the one this account manages
        setAccounts((prev) => {
          const a = prev[key];
          if (!a?.company || a.company.id !== row.id) return prev;
          return { ...prev, [key]: { ...a, company: { ...rowToCompany(row), isOwner: a.company.isOwner } } };
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "reviews" }, bumpReviews)
      .on("postgres_changes", { event: "*", schema: "public", table: "cleaner_stats", filter: `user_id=eq.${uid}` }, () => { loadEngagement(uid); })
      .on("postgres_changes", { event: "*", schema: "public", table: "achievements", filter: `user_id=eq.${uid}` }, () => { loadEngagement(uid); })
      .subscribe();
    return () => { if (timer) clearTimeout(timer); if (revTimer) clearTimeout(revTimer); supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, currentKey]);

  // Session bootstrap: resolve any existing Supabase session on load, and keep in
  // sync with auth changes. The demo account (currentKey === DEMO_EMAIL) is local
  // and must survive an initial "no session" result, so we don't clobber it.
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const s = data.session;
      // a demo link opened in a browser that still holds a real session keeps the demo
      if (s?.user && !isDemoKey(currentKeyRef.current)) {
        hydrateProfile(s.user.id, s.user.email ?? "");
      } else if (!isDemoKey(currentKeyRef.current)) {
        // No Supabase session and not the local demo account => any persisted
        // "logged in" state is stale (e.g. a half-finished signup). Force back to
        // the Login screen so the user can't get trapped on the consent gate.
        setLoggedIn(false);
        setCurrentKey(null);
        setCurrentEmail(null);
      }
      setAuthLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // Arrived via a password-reset link: Supabase creates a temporary recovery
      // session and fires PASSWORD_RECOVERY. Show the set-new-password screen
      // instead of the normal app.
      if (event === "PASSWORD_RECOVERY") { setRecovering(true); setAuthLoading(false); return; }
      // read through a ref: this listener is registered once, so the closed-over
      // currentKey would be the mount-time value forever
      const key = currentKeyRef.current;
      if (session?.user) {
        if (key !== session.user.id && !isDemoKey(key)) hydrateProfile(session.user.id, session.user.email ?? "");
      } else if (key && !isDemoKey(key)) {
        // signed out of a real account
        setLoggedIn(false);
        setCurrentKey(null);
        setCurrentEmail(null);
        setAccountOpen(false);
      }
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const staffAcct = (acct.accountKind ?? "customer") === "staff";
  const supportUnreadN = supportMessages.filter((m) => m.fromAdmin && !m.read).length;
  const todoPhone = !staffAcct && !validatePhone(acct.phone ?? "").ok ? 1 : 0;

  const value: AppState = {
    role,
    setRole,
    loggedIn,
    authLoading,
    login: doLogin,
    signup: doSignup,
    loginDemo,
    isDemo,
    accountKind: acct.accountKind ?? "customer",
    logout: doLogout,
    changePassword: async (newPassword) => {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      return error ? { error: error.message } : {};
    },
    resetPassword: async (email) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      return error ? { error: error.message } : {};
    },
    recovering,
    splashUp,
    // Raise the curtain the INSTANT the sign-in button is pressed (before the
    // network await), so there's no dead 2s on the form and no flash — the
    // branded loading screen appears immediately and the Login screen unmounts
    // under cover once auth succeeds.
    beginAuthTransition: () => {
      authPending.current = true;
      setDataReady(false);
      splashRaisedAt.current = Date.now();
      setSplashUp(true);
    },
    // Lower the curtain again if the sign-in FAILED (still logged out) so the
    // user sees the form + error rather than being trapped behind the splash.
    endAuthTransition: () => {
      splashRaisedAt.current = 0; // bypass the min-duration hold on this drop
      setSplashUp(false);
    },
    finishRecovery: async (newPassword) => {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return { error: error.message };
      // done — drop the recovery session so the user signs in fresh with the new password
      await supabase.auth.signOut();
      setRecovering(false);
      setLoggedIn(false);
      setCurrentKey(null);
      setCurrentEmail(null);
      setAccountOpen(false);
      return {};
    },
    userName: acct.name,
    userPhone: acct.phone ?? "",
    userEmail: currentEmail ?? "",
    accountNo: acct.accountNo,
    setUserName: (name) => { patchAcct({ name }); writeProfile({ name }); },
    setUserPhone: (phone) => { patchAcct({ phone }); writeProfile({ phone }); },
    // Prefer the live account when signed in; otherwise fall back to the
    // persisted last account so the login screen still offers Face ID unlock
    // after a manual sign-out.
    lastAccount: (currentEmail && currentKey && accounts[currentKey]
      ? { email: currentEmail, name: accounts[currentKey].name }
      : lastAccount),

    addresses: acct.addresses,
    addAddress: (a) => {
      patchAcct({ addresses: [...acct.addresses, a] });
      if (isRealUser && currentKey) {
        supabase.from("addresses").insert({ ...addressToRow(a), user_id: currentKey }).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("address insert failed:", error.message);
        });
      }
    },
    updateAddress: (a) => {
      patchAcct({ addresses: acct.addresses.map((x) => (x.id === a.id ? a : x)) });
      if (isRealUser && currentKey) {
        supabase.from("addresses").update(addressToRow(a)).eq("id", a.id).eq("user_id", currentKey).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("address update failed:", error.message);
        });
      }
    },
    // ---- auto-dispatch actions ----
    setDispatchConfig: (addressId, cfg) => {
      const a = acct.addresses.find((x) => x.id === addressId);
      if (!a) return;
      const updated = { ...a, ...cfg };
      // persist to the addresses row (patches local + upserts DB)
      value.updateAddress(updated);
      // pick up existing checkouts after enabling / reconfiguring
      setTimeout(() => reconcileDispatch(), 0);
    },
    setBookingLate: (bookingId, late, hours) => {
      const exts = (acct.externalBookings ?? []).map((b) =>
        b.id === bookingId ? { ...b, lateCheckout: late, lateHours: hours ?? b.lateHours ?? DEFAULT_LATE_HOURS } : b);
      patchAcct({ externalBookings: exts });
      const b = exts.find((x) => x.id === bookingId);
      if (b && isRealUser) {
        supabase.from("external_bookings").update({ late_checkout: late, late_hours: b.lateHours ?? null })
          .eq("id", bookingId).then(logErr("late checkout"));
      }
      if (b?.dispatchedJobId && b.dispatchedJobId !== "PENDING_OWNER") {
        const prop = acct.addresses.find((a) => a.id === b.addressId);
        if (prop) {
          const newTime = dispatchTimeFor(prop, b);
          setJobs((p) => p.map((j) => j.id === b.dispatchedJobId ? { ...j, time: newTime } : j));
          dbPatchJob(b.dispatchedJobId, { time: newTime });
          const job = jobs.find((j) => j.id === b.dispatchedJobId);
          if (job?.cleanerUid) void notifyUser(job.cleanerUid, { id: crypto.randomUUID(), audience: "agent", kind: "booking_modified", jobId: job.id, title: "Checkout time changed", body: `${prop.nickname} cleaning now ${newTime}.`, read: false, createdAt: Date.now() });
          else pushNotif({ id: crypto.randomUUID(), audience: "agent", kind: "booking_modified", jobId: b.dispatchedJobId, title: "Checkout time changed", body: `${prop.nickname} cleaning now ${newTime}.`, read: false, createdAt: Date.now() });
        }
      }
    },
    assignDispatchCleaner: (bookingId, cleanerId) => {
      const b = (acct.externalBookings ?? []).find((x) => x.id === bookingId);
      const prop = b ? acct.addresses.find((a) => a.id === b.addressId) : undefined;
      const cleaner = dispatchPool.find((c) => c.id === cleanerId);
      if (!b || !prop || !cleaner) return;
      const time = dispatchTimeFor(prop, b);
      const hours = prop.dispatchHours || 2;
      const { booking2, job, real, auto } = buildDispatchJob(b, prop, cleaner, b.checkOut, time, hours);
      patchAcct({
        bookings: [booking2, ...acct.bookings],
        externalBookings: (acct.externalBookings ?? []).map((x) => x.id === bookingId ? { ...x, dispatchedJobId: job.id } : x),
      });
      dbInsertBookings([booking2]); setJobs((p) => [job, ...p]);
      // Await the job INSERT before notify-user (it verifies the job row exists).
      const jobInserted = dbInsertJobs([job]);
      if (real) void jobInserted.then(() => notifyUser(cleaner.id, { id: crypto.randomUUID(), audience: "agent", kind: "booking_new", jobId: job.id, title: auto ? "New cleaning" : "New cleaning request", body: `${prop.nickname} · ${b.checkOut} ${time}.`, read: false, createdAt: Date.now() }));
      else pushNotif({ id: crypto.randomUUID(), audience: "agent", kind: "booking_new", jobId: job.id, title: "New cleaning", body: `${prop.nickname} · ${b.checkOut} ${time}.`, read: false, createdAt: Date.now() });
    },
    reconcileDispatch,
    deleteAddress: (id) => {
      const addr = acct.addresses.find((a) => a.id === id);
      // SHARED-TO-ME case: I'm a partner, not the owner. "Deleting" it just
      // ends MY access — remove my property_members row (RLS allows deleting my
      // own membership) and drop it from my local list. Do NOT touch the address
      // or its bookings (they belong to the owner).
      if (addr?.isShared) {
        patchAcct({ addresses: acct.addresses.filter((a) => a.id !== id) });
        if (isRealUser && currentKey) {
          supabase.from("property_members").delete()
            .eq("address_id", id).eq("user_id", currentKey).then(logErr("leave property"));
        }
        return;
      }
      // bookings carry no address id; match nickname AND street so two
      // properties sharing a nickname aren't both hit
      const atAddr = (b: Booking) => !!addr && b.addressNickname === addr.nickname && b.address === addr.address;
      const affected = acct.bookings.filter((b) => atAddr(b) && b.status !== "completed" && b.status !== "cancelled");
      const bookings = addr
        ? acct.bookings.map((b) =>
            atAddr(b) && b.status !== "completed"
              ? { ...b, status: "cancelled" as const }
              : b)
        : acct.bookings;
      // cascade: drop any connected listings + their synced guest stays for this
      // property so nothing lingers on the calendar as an "unlinked" listing.
      const connectedListings = (acct.connectedListings ?? []).filter((l) => l.addressId !== id);
      const externalBookings = (acct.externalBookings ?? []).filter((b) => b.addressId !== id);
      // one agent alert covering the property deletion (if any live cleaning was cut)
      const notif = affected.length
        ? makeNotif({ audience: "agent", kind: "booking_cancelled", jobId: affected[0].jobId,
            title: affected.length === 1 ? "Booking cancelled" : "Bookings cancelled",
            body: `${affected.length} cleaning${affected.length === 1 ? "" : "s"} at ${addr?.nickname} ${affected.length === 1 ? "was" : "were"} cancelled (property removed by the customer).` })
        : null;
      patchAcct({
        addresses: acct.addresses.filter((a) => a.id !== id),
        bookings, connectedListings, externalBookings,
      });
      const jobIds = new Set(affected.map((b) => b.jobId).filter(Boolean));
      const bookingIds = new Set(affected.map((b) => b.id));
      if (jobIds.size || bookingIds.size) setJobs((p) => p.map((j) =>
        (jobIds.has(j.id) || (j.bookingId && bookingIds.has(j.bookingId))) && j.status !== "completed"
          ? { ...j, status: "cancelled", cancelledAt: Date.now() } : j));
      if (notif) {
        const hit = jobs.filter((j) => jobIds.has(j.id));
        const byCleaner = new Map(hit.map((j) => [j.cleanerUid ?? "", j]));
        if (byCleaner.size) byCleaner.forEach((j) => alertAgent(j, notif));
        else pushNotif(notif);
      }
      // write-through: remove the property + cancel its bookings + flip linked jobs
      if (isRealUser && currentKey) {
        const nowIso = new Date().toISOString();
        supabase.from("addresses").delete().eq("id", id).eq("user_id", currentKey).then(logErr("address delete"));
        affected.forEach((b) => dbPatchBooking(b.id, { status: "cancelled", cancelled_by: "customer", cancelled_at: nowIso }));
        dbPatchJobsByIds(affected.map((b) => b.jobId).filter(Boolean) as string[], { status: "cancelled", cancelled_at: nowIso });
      }
    },
    setAddressCard: (addrId, cardId) => {
      patchAcct({ addresses: acct.addresses.map((a) => (a.id === addrId ? { ...a, linkedCardId: cardId } : a)) });
      if (isRealUser && currentKey) {
        supabase.from("addresses").update({ linked_card_id: cardId ?? null }).eq("id", addrId).eq("user_id", currentKey).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("address card link failed:", error.message);
        });
      }
    },

    pro: acct.pro ?? false,
    // users.pro is server-owned (set by stripe-webhook); this is the local view only
    upgradeToPro: () => { patchAcct({ pro: true }); },
    cancelPro: () => { patchAcct({ pro: false }); },
    messageThreads: acct.messageThreads ?? [],
    messages: acct.messages ?? [],
    autoMessageTemplate: acct.autoMessageTemplate ?? "",
    unreadMessages: (acct.messageThreads ?? []).filter((t) => t.unread
      && (role === "business" ? t.cleanerUid === currentKey : role === "customer" ? t.kind === "guest" || t.cleanerUid !== currentKey : true)).length,
    addMessage: (threadId, m) => {
      // DEMO: keep the old local-only behaviour (no DB, no push).
      if (!isRealUser || !currentKey) {
        patchAcct({
          messages: [...(acct.messages ?? []), m],
          messageThreads: (acct.messageThreads ?? []).map((t) =>
            t.id === threadId ? { ...t, lastAt: m.at, unread: m.from === "guest" } : t),
        });
        return;
      }
      const uid = currentKey;
      // Optimistic append (my own send => unread stays false). Functional read so
      // it composes with realtime / other in-flight writes.
      // derive from current render state: setState updaters run later, so a
      // value assigned inside one isn't reliably set when the insert resolves
      const thread = (acct.messageThreads ?? []).find((t) => t.id === threadId);
      const otherPartyUid = thread ? [thread.customerId, thread.cleanerUid].find((x) => x && x !== uid) ?? undefined : undefined;
      setAccounts((p) => {
        const cur = p[uid];
        if (!cur) return p;
        const msgs = cur.messages ?? [];
        if (msgs.some((x) => x.id === m.id)) return p; // dedupe
        return {
          ...p,
          [uid]: {
            ...cur,
            messages: [...msgs, { ...m, status: "sending" }],
            messageThreads: (cur.messageThreads ?? []).map((t) =>
              t.id === threadId ? { ...t, lastAt: m.at } : t),
          },
        };
      });
      if (thread?.kind === "guest") sendGuestMessage(uid, threadId, m);
      else persistMessage(uid, threadId, m, otherPartyUid, thread?.cleanerUid);
    },
    retryMessage: (threadId, msgId) => {
      if (!isRealUser || !currentKey) return;
      const m = (acct.messages ?? []).find((x) => x.id === msgId);
      if (!m || m.status !== "failed") return;
      const uid = currentKey;
      const thread = (acct.messageThreads ?? []).find((t) => t.id === threadId);
      const otherPartyUid = thread ? [thread.customerId, thread.cleanerUid].find((x) => x && x !== uid) ?? undefined : undefined;
      setMessageStatus(uid, msgId, "sending");
      if (thread?.kind === "guest") sendGuestMessage(uid, threadId, m);
      else persistMessage(uid, threadId, m, otherPartyUid, thread?.cleanerUid);
    },
    markThreadRead: (threadId) => {
      const thread = (acct.messageThreads ?? []).find((t) => t.id === threadId);
      patchAcct({
        messageThreads: (acct.messageThreads ?? []).map((t) =>
          t.id === threadId ? { ...t, unread: false } : t),
      });
      if (isRealUser && currentKey && thread?.kind === "guest") {
        supabase.from("guest_messages").update({ read: true }).eq("external_booking_id", threadId).eq("source", "guest").eq("read", false).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("mark guest thread read failed:", error.message);
        });
      } else if (isRealUser && currentKey) {
        supabase.from("messages").update({ read: true }).eq("thread_id", threadId).neq("from_user_id", currentKey).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("mark thread read failed:", error.message);
        });
      }
    },
    ensureThread: (t) => {
      const existing = (acct.messageThreads ?? []).find((x) => x.id === t.id);
      if (existing) return existing.id;
      patchAcct({ messageThreads: [t, ...(acct.messageThreads ?? [])] });
      return t.id;
    },
    createThread: async (customerUid, cleanerUid, jobId, subject) => {
      if (!isRealUser || !currentKey || !customerUid || !cleanerUid) return null;
      // never create a self-thread (customer and cleaner the same account) — that
      // row is invisible to the "other" party and just clutters the inbox.
      if (customerUid === cleanerUid) { /* eslint-disable-next-line no-console */ console.error("createThread: customer == cleaner, refused"); return null; }
      // the caller must be one of the two parties
      if (currentKey !== customerUid && currentKey !== cleanerUid) return null;
      const uid = currentKey;
      const { data, error } = await supabase
        .from("message_threads")
        .upsert(
          // One thread per (customer, cleaner) pair — Messenger-style. job_id is
          // kept only as the latest context; it is NOT part of thread identity,
          // so re-messaging from any booking reuses the same conversation.
          { customer_id: customerUid, cleaner_id: cleanerUid, job_id: jobId ?? null, subject },
          { onConflict: "customer_id,cleaner_id" },
        )
        .select()
        .single();
      if (error || !data) { /* eslint-disable-next-line no-console */ if (error) console.error("createThread failed:", error.message); return null; }
      const thread = rowToThread(data as ThreadRow, uid, nameFor);
      setAccounts((p) => {
        const cur = p[uid];
        if (!cur) return p;
        // replace any cached copy: the upsert moves job_id to the latest booking
        const threads = (cur.messageThreads ?? []).filter((t) => t.id !== thread.id);
        return { ...p, [uid]: { ...cur, messageThreads: [thread, ...threads] } };
      });
      return thread.id;
    },
    setAutoMessageTemplate: (tpl) => { patchAcct({ autoMessageTemplate: tpl }); writeProfile({ autoMessageTemplate: tpl }); },
    connectedListings: acct.connectedListings ?? [],
    externalBookings: acct.externalBookings ?? [],
    addListing: (l, bs) => {
      patchAcct({
        connectedListings: [...(acct.connectedListings ?? []), l],
        externalBookings: [...(acct.externalBookings ?? []), ...bs],
      });
      if (isRealUser && currentKey) {
        supabase.from("connected_listings").insert({ ...listingToRow(l), user_id: currentKey }).then(logErr("listing insert"));
        if (bs.length) supabase.from("external_bookings").insert(bs.map((b) => ({ ...externalBookingToRow(b), user_id: currentKey }))).then(logErr("ext booking insert"));
      }
    },
    removeListing: (id) => {
      const removedStayIds = (acct.externalBookings ?? []).filter((b) => b.listingId === id).map((b) => b.id);
      const orphanNotifs = turnaroundOrphanNotifs(removedStayIds, acct.bookings);
      patchAcct({
        connectedListings: (acct.connectedListings ?? []).filter((l) => l.id !== id),
        externalBookings: (acct.externalBookings ?? []).filter((b) => b.listingId !== id),
        ...(orphanNotifs.length ? { notifications: [...orphanNotifs, ...(acct.notifications ?? [])] } : {}),
      });
      if (isRealUser && currentKey) {
        // external_bookings has FK on listing_id (on delete cascade), so deleting
        // the listing removes its stays too; delete the listing row.
        supabase.from("external_bookings").delete().eq("listing_id", id).eq("user_id", currentKey).then(logErr("ext booking delete"));
        supabase.from("connected_listings").delete().eq("id", id).eq("user_id", currentKey).then(logErr("listing delete"));
        orphanNotifs.forEach((n) => dbInsertNotif(n));
      }
    },
    userId: isRealUser ? currentKey : null,
    isAdmin,
    isRealUser,
    connectPropertyToBeds24: async (addressId) => {
      if (!isRealUser || !currentKey) throw new Error(t("Sign in to connect a property."));
      await beds24Connect(addressId);
      // reload listings from DB so beds24PropertyId + billingActive reflect
      const { data, error } = await supabase.from("connected_listings").select("*").eq("user_id", currentKey);
      if (error) throw new Error(error.message);
      patchAcct({ connectedListings: (data ?? []).map(rowToListing) });
    },
    disconnectPropertyFromBeds24: async (listingId) => {
      const listing = (acct.connectedListings ?? []).find((l) => l.id === listingId);
      // MOCK listings (fake beds24 id >= 900000) have no DB/edge-fn row — disconnect
      // locally only, so no "listing not found" error.
      const isMock = !listing || (listing.beds24PropertyId ?? 0) >= 900000;
      if (isMock) {
        patchAcct({
          connectedListings: (acct.connectedListings ?? []).filter((l) => l.id !== listingId),
          externalBookings: (acct.externalBookings ?? []).filter((b) => b.listingId !== listingId),
        });
        return;
      }
      if (!isRealUser || !currentKey) throw new Error(t("Sign in to manage a property."));
      await beds24Disconnect(listingId);
      const { data, error } = await supabase.from("connected_listings").select("*").eq("user_id", currentKey);
      if (error) throw new Error(error.message);
      patchAcct({ connectedListings: (data ?? []).map(rowToListing) });
    },
    mockUnlinkProperty: (addressId) => {
      const listingIds = new Set((acct.connectedListings ?? []).filter((l) => l.addressId === addressId).map((l) => l.id));
      patchAcct({
        connectedListings: (acct.connectedListings ?? []).filter((l) => l.addressId !== addressId),
        externalBookings: (acct.externalBookings ?? []).filter((b) => !(b.listingId && listingIds.has(b.listingId)) && b.addressId !== addressId),
      });
    },
    mockAddChannel: (addressId, platform) => {
      // don't duplicate a channel already on this property
      if ((acct.connectedListings ?? []).some((l) => l.addressId === addressId && l.platform === platform)) return;
      const addr = acct.addresses.find((a) => a.id === addressId);
      patchAcct({
        connectedListings: [...(acct.connectedListings ?? []), {
          id: crypto.randomUUID(), platform, name: addr?.nickname ?? "Listing",
          icalUrl: "", addressId, connectedAt: Date.now(),
          beds24PropertyId: 900000, billingActive: true,
        }],
      });
    },
    mockRemoveChannel: (listingId) => {
      patchAcct({
        connectedListings: (acct.connectedListings ?? []).filter((l) => l.id !== listingId),
        externalBookings: (acct.externalBookings ?? []).filter((b) => b.listingId !== listingId),
      });
    },
    mockLinkProperties: (byName) => {
      const existingNames = new Set(acct.addresses.map((a) => a.nickname));
      const newAddrs: PropertyAddress[] = [];
      const newListings: ConnectedListing[] = [];
      const newStays: ExternalBooking[] = [];
      const today = new Date();
      const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      let seq = 0;
      Object.entries(byName).forEach(([name, platforms], i) => {
        if (existingNames.has(name)) return;
        const id = crypto.randomUUID();
        newAddrs.push({
          id, nickname: name, address: name, propertyType: "apartment",
          bedrooms: 1, bathrooms: 1, kitchens: 1, commonRooms: 1,
        });
        // one connected listing per platform this property is live on, so the
        // linked view shows every platform's official logo
        const plats = platforms.length ? platforms : ["airbnb"];
        plats.forEach((platform) => {
          newListings.push({
            id: crypto.randomUUID(), platform: platform as ConnectedListing["platform"], name,
            icalUrl: "", addressId: id, connectedAt: Date.now(),
            beds24PropertyId: 900000 + seq++, billingActive: true,
          });
        });
        // a couple of sample upcoming reservations so the calendar has content
        const ci = new Date(today); ci.setDate(today.getDate() + 2 + i * 3);
        const co = new Date(ci); co.setDate(ci.getDate() + 3);
        newStays.push({
          id: crypto.randomUUID(), listingId: newListings[newListings.length - 1].id,
          platform: plats[0] as ExternalBooking["platform"], guest: "Guest", checkIn: iso(ci), checkOut: iso(co), addressId: id,
        });
      });
      if (newAddrs.length || newListings.length) {
        patchAcct({
          addresses: [...acct.addresses, ...newAddrs],
          connectedListings: [...(acct.connectedListings ?? []), ...newListings],
          externalBookings: [...(acct.externalBookings ?? []), ...newStays],
        });
      }
    },
    // Manually add a booked stay (not from Airbnb/Booking) — e.g. a direct guest.
    // Stored as an external booking with platform "other"; it shows on the
    // calendar and flows into the combined export feed, blocking the platforms.
    addManualStay: (s) => {
      patchAcct({ externalBookings: [...(acct.externalBookings ?? []), s] });
      if (isRealUser && currentKey) {
        supabase.from("external_bookings").insert({ ...externalBookingToRow(s), user_id: currentKey }).then(logErr("manual stay insert"));
      }
    },
    removeExternalBooking: (id) => {
      patchAcct({ externalBookings: (acct.externalBookings ?? []).filter((b) => b.id !== id) });
      if (isRealUser && currentKey) {
        supabase.from("external_bookings").delete().eq("id", id).eq("user_id", currentKey).then(logErr("ext booking delete"));
      }
    },
    // Join a property shared by a partner (via its share code). Calls the
    // join-property Edge Function, then re-hydrates so the shared property + its
    // calendar appear.
    joinProperty: async (code) => {
      if (!isRealUser || !currentKey) return { error: t("Sign in first.") };
      try {
        const { data: sess } = await supabase.auth.getSession();
        const token = sess.session?.access_token;
        if (!token) return { error: t("Sign in first.") };
        const res = await fetch(`${String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "")}/functions/v1/join-property`, {
          method: "POST",
          headers: { "content-type": "application/json", apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, authorization: `Bearer ${token}` },
          body: JSON.stringify({ code: code.trim() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { error: data.error || t("Could not join.") };
        await hydrateProfile(currentKey, currentEmail || "");
        return {};
      } catch (e) {
        return { error: (e as Error).message };
      }
    },

    // Owner removes a partner's access to a shared property (service-role edge
    // function verifies ownership). Optimistically drop from the local card, then
    // re-hydrate so counts/members stay in sync.
    revokePropertyMember: async (addressId, memberUid) => {
      if (!isRealUser || !currentKey) return { error: t("Sign in first.") };
      // optimistic local update
      patchAcct({
        addresses: acct.addresses.map((a) => a.id === addressId
          ? { ...a, members: (a.members ?? []).filter((m) => m.userId !== memberUid), memberCount: Math.max(0, (a.memberCount ?? 1) - 1) }
          : a),
      });
      try {
        const { data: sess } = await supabase.auth.getSession();
        const token = sess.session?.access_token;
        if (!token) return { error: t("Sign in first.") };
        const res = await fetch(`${String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "")}/functions/v1/revoke-property-member`, {
          method: "POST",
          headers: { "content-type": "application/json", apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, authorization: `Bearer ${token}` },
          body: JSON.stringify({ address_id: addressId, member_uid: memberUid }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { error: data.error || t("Could not remove access.") };
        await hydrateProfile(currentKey, currentEmail || "");
        return {};
      } catch (e) {
        return { error: (e as Error).message };
      }
    },

    cards: acct.cards,
    addCard: (c) => {
      patchAcct({ cards: [...acct.cards, c] });
      if (isRealUser && currentKey) {
        supabase.from("cards").insert({ ...cardToRow(c), user_id: currentKey }).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("card insert failed:", error.message);
        });
      }
    },
    deleteCard: (id) => {
      patchAcct({ cards: acct.cards.filter((c) => c.id !== id) });
      if (isRealUser && currentKey) {
        supabase.from("cards").delete().eq("id", id).eq("user_id", currentKey).then(({ error }) => {
          // eslint-disable-next-line no-console
          if (error) console.error("card delete failed:", error.message);
        });
      }
    },

    bookings: acct.bookings,
    slotBookings,
    addBooking: (b) => { updateBookings((p) => [b, ...p]); dbInsertBookings([b]); fireAutoMessages([b]); },
    addBookings: (bs) => { updateBookings((p) => [...bs, ...p]); dbInsertBookings(bs); fireAutoMessages(bs); },
    dismissBooking: (id) => {
      updateBookings((p) => p.map((b) => (b.id === id ? { ...b, dismissedByCustomer: true } : b)));
      dbPatchBooking(id, { dismissed_by_customer: true });
    },
    // cleaner-driven cancellations/declines the customer hasn't cleared yet
    customerBadge: (acct.bookings ?? []).filter((b) =>
      ((b.status === "cancelled" && b.cancelledBy === "cleaner") || b.status === "declined") &&
      !b.dismissedByCustomer).length,
    cancelBooking: (id) => {
      const bk = acct.bookings.find((b) => b.id === id);
      const notif = bk && makeNotif({
        audience: "agent", kind: "booking_cancelled", jobId: bk.jobId,
        title: "Booking cancelled",
        body: `${bk.addressNickname} cleaning on ${fmtDate(bk.date, false, "en-GB")} at ${bk.time} was cancelled by the customer.`,
      });
      const linkedJob = bk ? jobs.find((j) => j.id === bk.jobId || (!!j.bookingId && j.bookingId === bk.id)) : undefined;
      const remoteAgent = isRealUser && !!linkedJob?.cleanerUid && linkedJob.cleanerUid !== currentKey;
      patchAcct({
        bookings: acct.bookings.map((b) => (b.id === id ? { ...b, status: "cancelled" } : b)),
        ...(notif && !remoteAgent ? { notifications: [notif, ...(acct.notifications ?? [])] } : {}),
      });
      // Flip the linked agent job to cancelled IN PLACE — matched by jobId or by
      // bookingId as a fallback — so the pending/approved/modified row for this
      // booking becomes a single "Cancelled" row and never leaves a stale
      // duplicate line behind. (Seed demo jobs carry no bookingId, so unrelated
      // seed rows are untouched.)
      if (bk) setJobs((p) => p.map((j) =>
        (j.id === bk.jobId || (j.bookingId && j.bookingId === bk.id)) && j.status !== "completed"
          ? { ...j, status: "cancelled", cancelledAt: Date.now() } : j));
      if (notif) {
        if (remoteAgent) void notifyUser(linkedJob!.cleanerUid!, notif);
        else firePush(notif);
      }
      // write-through: booking cancelled (by customer) + linked job cancelled
      if (bk) {
        const nowIso = new Date().toISOString();
        dbPatchBooking(id, { status: "cancelled", cancelled_by: "customer", cancelled_at: nowIso });
        if (bk.jobId) dbPatchJob(bk.jobId, { status: "cancelled", cancelled_at: nowIso });
      }
    },
    updateBooking: (id, patch) => {
      const before = acct.bookings.find((b) => b.id === id);
      if (!before) return;
      const updated: Booking = { ...before, ...patch };
      // a duration change reprices the booking from its own hourly rate
      if (patch.durationHours != null && patch.total == null) {
        const priced = priceJob(+(before.ratePerHour * patch.durationHours).toFixed(2));
        updated.total = priced.customerTotal;
        updated.commission = priced.commission;
        updated.cleanerPay = priced.cleanerPay;
      }
      const cur = before.jobId ? jobs.find((j) => j.id === before.jobId) : undefined;
      // Cleaner swapped: cancel the old cleaner's job and send a fresh request to
      // the new one (the booking goes back to awaiting their approval).
      if (cur && patch.cleanerId && patch.cleanerId !== before.cleanerId
          && cur.status !== "completed" && cur.status !== "cancelled" && cur.status !== "declined") {
        const nowIso = new Date().toISOString();
        const real = isRealCleaner(patch.cleanerId);
        const nj: Job = {
          ...cur, id: crypto.randomUUID(), date: updated.date, time: updated.time,
          durationHours: updated.durationHours, address: updated.address,
          ratePerHour: updated.ratePerHour, cleanerPay: updated.cleanerPay != null ? cleanerNet(updated.cleanerPay) : undefined,
          cleanerId: patch.cleanerId, cleanerUid: real ? patch.cleanerId : undefined,
          status: "pending", alertedAt: Date.now(), autoAccepted: false,
          response: undefined, respondedAt: undefined, seenByAgent: undefined,
          prevStatus: undefined, prevDate: undefined, prevTime: undefined, prevDurationHours: undefined,
          modifiedAt: undefined, modifiedNote: undefined, cancelledAt: undefined,
        };
        const swapped: Booking = { ...updated, status: "awaiting", jobId: nj.id, confirmedAt: undefined };
        updateBookings((p) => p.map((b) => (b.id === id ? swapped : b)));
        dbUpsertBooking(swapped);
        setJobs((p) => [nj, ...p.map((j) => (j.id === cur.id ? { ...j, status: "cancelled" as const, cancelledAt: Date.now() } : j))]);
        dbPatchJob(cur.id, { status: "cancelled", cancelled_at: nowIso });
        alertAgent(cur, makeNotif({ audience: "agent", kind: "booking_cancelled", jobId: cur.id,
          title: "Booking reassigned", body: `${before.addressNickname} ${fmtDate(before.date, false, "en-GB")} was moved to another cleaner.` }));
        void dbInsertJobs([nj]).then(() => alertAgent(nj, makeNotif({ audience: "agent", kind: "booking_new", jobId: nj.id,
          title: "New cleaning request", body: `${before.addressNickname} · ${fmtDate(nj.date, false, "en-GB")} ${nj.time}.` })));
        return;
      }
      updateBookings((p) => p.map((b) => (b.id === id ? updated : b)));
      dbUpsertBooking(updated);
      if (!cur) return;
      const note = scheduleChangeNote(before, patch);
      if (!note) return;
      const moved = {
        ...( "date" in patch ? { date: patch.date! } : {}),
        ...( "time" in patch ? { time: patch.time! } : {}),
        ...( "durationHours" in patch ? { durationHours: patch.durationHours! } : {}),
        ...( "address" in patch ? { address: patch.address! } : {}),
        ...(updated.cleanerPay != null ? { cleanerPay: cleanerNet(updated.cleanerPay) } : {}),
      };
      const movedCols = {
        date: updated.date, time: updated.time, duration_hours: updated.durationHours,
        address: updated.address, cleaner_pay: updated.cleanerPay != null ? cleanerNet(updated.cleanerPay) : null,
      };
      // Still-pending request: edit in place, the agent hasn't committed yet.
      if (cur.status === "pending") {
        setJobs((p) => p.map((j) => (j.id === cur.id ? { ...j, ...moved } : j)));
        dbPatchJob(cur.id, movedCols);
        alertAgent(cur, makeNotif({ audience: "agent", kind: "booking_modified", jobId: cur.id,
          title: "Request updated", body: `${before.addressNickname}: ${note}.` }));
        return;
      }
      // Accepted job: flip to "modified" so the agent must acknowledge it.
      if (!jobIsLive(cur.status)) return;
      const firstChange = cur.status !== "modified"; // preserve the ORIGINAL across repeat edits
      const f: Job = {
        ...cur, ...moved,
        status: "modified",
        prevStatus: firstChange ? cur.status : (cur.prevStatus ?? "approved"),
        prevDate: firstChange ? cur.date : cur.prevDate,
        prevTime: firstChange ? cur.time : cur.prevTime,
        prevDurationHours: firstChange ? cur.durationHours : cur.prevDurationHours,
        modifiedAt: Date.now(), modifiedNote: note,
      };
      setJobs((p) => p.map((j) => (j.id === f.id ? f : j)));
      dbPatchJob(f.id, {
        ...movedCols,
        status: "modified", prev_status: f.prevStatus ?? null,
        prev_date: f.prevDate ?? null, prev_time: f.prevTime ?? null,
        prev_duration_hours: f.prevDurationHours ?? null,
        modified_at: f.modifiedAt ? new Date(f.modifiedAt).toISOString() : null,
        modified_note: f.modifiedNote ?? null,
      });
      alertAgent(cur, makeNotif({ audience: "agent", kind: "booking_modified", jobId: before.jobId,
        title: "Booking changed", body: `${before.addressNickname}: ${note}. Acknowledge on your Jobs tab.` }));
    },
    updateSeries: (seriesId, patch) => {
      // bookings in this series that are about to change + are schedule-relevant
      const touched = acct.bookings.filter((b) =>
        b.seriesId === seriesId &&
        (b.status === "confirmed" || b.status === "awaiting" || b.status === "upcoming") &&
        scheduleChangeNote(b, patch));
      updateBookings((all) => all.map((b) => {
        if (b.seriesId !== seriesId) return b;
        if (!(b.status === "confirmed" || b.status === "awaiting" || b.status === "upcoming")) return b;
        const merged = { ...b, ...patch };
        // If duration changed, recompute money from THIS booking's own rate so a
        // series spanning weekday+weekend keeps each day's correct price (a flat
        // patch would apply one day's rate to all).
        if (patch.durationHours != null) {
          const priced = priceJob(+(b.ratePerHour * patch.durationHours).toFixed(2));
          merged.total = priced.customerTotal;
          merged.commission = priced.commission;
          merged.cleanerPay = priced.cleanerPay;
        }
        return merged;
      }));
      // persist each touched booking's edit (prices differ per day)
      const payByJob = new Map<string, number | undefined>();
      touched.forEach((b) => {
        const merged: Booking = { ...b, ...patch };
        if (patch.durationHours != null) {
          const priced = priceJob(+(b.ratePerHour * patch.durationHours).toFixed(2));
          merged.total = priced.customerTotal; merged.commission = priced.commission; merged.cleanerPay = priced.cleanerPay;
        }
        if (b.jobId) payByJob.set(b.jobId, merged.cleanerPay != null ? cleanerNet(merged.cleanerPay) : undefined);
        dbUpsertBooking(merged);
      });
      const seriesMoved = (j: Job): Partial<Job> => ({
        ...( "date" in patch ? { date: patch.date! } : {}),
        ...( "time" in patch ? { time: patch.time! } : {}),
        ...( "durationHours" in patch ? { durationHours: patch.durationHours! } : {}),
        ...( "address" in patch ? { address: patch.address! } : {}),
        ...(payByJob.get(j.id) != null ? { cleanerPay: payByJob.get(j.id) } : {}),
      });
      const seriesCols = (j: Job) => ({
        date: j.date, time: j.time, duration_hours: j.durationHours, address: j.address, cleaner_pay: j.cleanerPay ?? null,
      });
      // flip each accepted job in the series to "modified"
      const noteByJob = new Map<string, string>();
      touched.forEach((b) => { if (b.jobId) noteByJob.set(b.jobId, scheduleChangeNote(b, patch)!); });
      // still-pending requests in the series: edit in place (no acknowledge step)
      const pendingEdited: Job[] = jobs
        .filter((j) => noteByJob.has(j.id) && j.status === "pending")
        .map((j) => ({ ...j, ...seriesMoved(j) }));
      if (pendingEdited.length) {
        const byId = new Map(pendingEdited.map((f) => [f.id, f]));
        setJobs((p) => p.map((j) => byId.get(j.id) ?? j));
        pendingEdited.forEach((f) => dbPatchJob(f.id, seriesCols(f)));
      }
      if (noteByJob.size) {
        const flippedJobs: Job[] = jobs
          .filter((j) => noteByJob.has(j.id) && jobIsLive(j.status))
          .map((j) => {
            const firstChange = j.status !== "modified";
            return {
              ...j, ...seriesMoved(j),
              status: "modified" as const,
              prevStatus: firstChange ? j.status : (j.prevStatus ?? "approved"),
              prevDate: firstChange ? j.date : j.prevDate,
              prevTime: firstChange ? j.time : j.prevTime,
              prevDurationHours: firstChange ? j.durationHours : j.prevDurationHours,
              modifiedAt: Date.now(), modifiedNote: noteByJob.get(j.id),
            };
          });
        const byId = new Map(flippedJobs.map((f) => [f.id, f]));
        setJobs((p) => p.map((j) => byId.get(j.id) ?? j));
        flippedJobs.forEach((f) => dbPatchJob(f.id, {
          ...seriesCols(f),
          status: "modified", prev_status: f.prevStatus ?? null,
          prev_date: f.prevDate ?? null, prev_time: f.prevTime ?? null,
          prev_duration_hours: f.prevDurationHours ?? null,
          modified_at: f.modifiedAt ? new Date(f.modifiedAt).toISOString() : null,
          modified_note: f.modifiedNote ?? null,
        }));
        const first = touched[0];
        const notif = makeNotif({ audience: "agent", kind: "booking_modified", jobId: first.jobId,
          title: "Recurring booking changed", body: `${first.addressNickname}: schedule updated. Acknowledge on your Jobs tab.` });
        alertAgent(flippedJobs[0] ?? jobs.find((j) => j.id === first.jobId), notif);
      }
    },
    cancelSeries: (seriesId) => {
      const bk = acct.bookings.find((b) => b.seriesId === seriesId && b.status !== "completed" && b.status !== "cancelled");
      const notif = bk && makeNotif({
        audience: "agent", kind: "booking_cancelled", jobId: bk.jobId,
        title: "Recurring booking cancelled",
        body: `${bk.addressNickname} recurring cleaning was cancelled by the customer.`,
      });
      // jobIds + bookingIds of every not-yet-completed booking in this series so
      // the linked jobs flip to a single cancelled row (no stale duplicates).
      const seriesBookings = acct.bookings.filter((b) => b.seriesId === seriesId && b.status !== "completed");
      const seriesJobIds = new Set(seriesBookings.map((b) => b.jobId).filter(Boolean));
      const seriesBookingIds = new Set(seriesBookings.map((b) => b.id));
      const linkedJob = bk ? jobs.find((j) => j.id === bk.jobId) : undefined;
      const remoteAgent = isRealUser && !!linkedJob?.cleanerUid && linkedJob.cleanerUid !== currentKey;
      patchAcct({
        bookings: acct.bookings.map((b) =>
          b.seriesId === seriesId && b.status !== "completed"
            ? { ...b, status: "cancelled" } : b),
        ...(notif && !remoteAgent ? { notifications: [notif, ...(acct.notifications ?? [])] } : {}),
      });
      if (seriesJobIds.size || seriesBookingIds.size) setJobs((p) => p.map((j) =>
        (seriesJobIds.has(j.id) || (j.bookingId && seriesBookingIds.has(j.bookingId))) && j.status !== "completed"
          ? { ...j, status: "cancelled", cancelledAt: Date.now() } : j));
      if (notif) {
        if (remoteAgent) void notifyUser(linkedJob!.cleanerUid!, notif);
        else firePush(notif);
      }
      // write-through: cancel all series bookings + their linked jobs
      const nowIso = new Date().toISOString();
      dbPatchBookingsBySeries(seriesId, { status: "cancelled", cancelled_by: "customer", cancelled_at: nowIso });
      const jobIdList = seriesBookings.map((b) => b.jobId).filter(Boolean) as string[];
      dbPatchJobsByIds(jobIdList, { status: "cancelled", cancelled_at: nowIso });
    },

    reviews: acct.reviews,
    addReview: (cleanerId, r) => {
      if (isRealUser) {
        // real users: optimistic only via dbReviews (not acct.reviews which persists
        // to localStorage and causes phantom reviews across sessions/accounts)
        setDbReviews((p) => ({ ...p, [cleanerId]: [r, ...(p[cleanerId] ?? [])] }));
      } else {
        // demo/mock: keep the local acct path (no DB)
        patchAcct({ reviews: { ...acct.reviews, [cleanerId]: [r, ...(acct.reviews[cleanerId] ?? [])] } });
      }
      // persist to the shared reviews table (real users only; RLS: author_id = auth.uid())
      if (isRealUser && currentKey) {
        supabase.from("reviews")
          .insert({ ...reviewToRow(r), cleaner_id: cleanerId, author_id: currentKey })
          .then(async ({ error }) => {
            logErr("review insert")({ error });
            // re-fetch public_agents so the agent's updated rating/reviewsCount
            // reflects in the cleaner list without requiring a full reload.
            if (!error) {
              const { data } = await supabase.from("public_agents").select("*");
              if (data) {
                const list = (data as PublicAgentRow[])
                  .map((row) => agentRowToCleaner(row))
                  .filter((c): c is Cleaner => c !== null)
                  .filter((c) => c.id !== currentKey);
                setRealCleaners(list);
              }
            }
          });
      }
    },
    reviewsFor: (cleanerId) => {
      const base = CLEANERS.find((c) => c.id === cleanerId)?.reviews ?? [];
      // real users: DB only (acct.reviews persists to localStorage → phantom reviews)
      // demo/mock: merge session-optimistic + mock base
      const local = isRealUser ? [] : (acct.reviews[cleanerId] ?? []);
      const seen = new Set<string>();
      const out: Review[] = [];
      for (const r of [...local, ...(dbReviews[cleanerId] ?? []), ...base]) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push(r);
      }
      return out;
    },

    favourites: guest && !loggedIn ? guestData.favourites : acct.favourites ?? [],
    toggleFavourite: (cleanerId) => {
      if (guest && !loggedIn) {
        setGuestData((g) => ({ ...g, favourites: g.favourites.includes(cleanerId) ? g.favourites.filter((x) => x !== cleanerId) : [...g.favourites, cleanerId] }));
        return;
      }
      const cur = acct.favourites ?? [];
      const next = cur.includes(cleanerId) ? cur.filter((x) => x !== cleanerId) : [...cur, cleanerId];
      patchAcct({ favourites: next });
      writeProfile({ favourites: next }); // persist to users.favourites
    },
    guest,
    inApp,
    continueAsGuest: () => {
      setGuest(true);
      setRole("customer");
      // engagement: guest_metric('browsed')
    },
    guestPick: guestData.pick,
    guestCity: guestData.city,
    setGuestCity: (city) => setGuestData((g) => ({ ...g, city })),
    clearPick: () => setGuestData((g) => ({ ...g, pick: null })),
    // first signed-in render still holds the guest list: the reset effect runs after children's
    dataReady: dataReady && !(loggedIn && lastLoadGuestRef.current),
    gateReason,
    requireAccount: (reason, pick) => {
      if (pick) setGuestData((g) => ({ ...g, pick }));
      if (reason === "book") {
        // engagement: guest_metric('tapped_book')
      }
      if (reason === "agent") sessionStorage.setItem("guest-intent", "agent");
      else sessionStorage.removeItem("guest-intent");
      setAccountOpen(false);
      setGateReason(reason);
    },
    closeGate: () => { sessionStorage.removeItem("guest-intent"); setGateReason(null); },

    // Real agents only — mock CLEANERS are hidden from the browsable list for
    // live testing. (The CLEANERS array still backs isRealAgent detection +
    // helper fallbacks; it's just not shown as bookable cleaners.)
    cleaners: [...realCleaners],

    jobs,
    addJob: (j) => { setJobs((p) => [j, ...p]); return dbInsertJobs([j]); },
    patchJobLocal: (id, patch) => setJobs((p) => p.map((j) => (j.id === id ? { ...j, ...patch } : j))),
    addJobs: (js) => { setJobs((p) => [...js, ...p]); return dbInsertJobs(js); },
    dismissJob: (id) => {
      const job = jobs.find((j) => j.id === id);
      setJobs((p) => p.map((j) => (j.id === id ? { ...j, dismissedByAgent: true } : j)));
      if (job?.cleanerUid === currentKey) void agentJobUpdate(id, { dismissed_by_agent: true }, undefined, undefined, null);
      else dbPatchJob(id, { dismissed_by_agent: true });
    },
    // Acknowledge a modified job: restore the status it held before the change
    // (usually "approved") and clear the modification markers.
    acknowledgeJob: (id) => {
      const job = jobs.find((j) => j.id === id);
      if (!job || job.status !== "modified") return;
      const restored = job.prevStatus ?? "approved";
      setJobs((p) => p.map((j) => (j.id === id
        ? { ...j, status: restored, prevStatus: undefined, modifiedAt: undefined,
            modifiedNote: undefined, prevDate: undefined, prevTime: undefined, prevDurationHours: undefined }
        : j)));
      const cols = {
        status: restored, prev_status: null, modified_at: null, modified_note: null,
        prev_date: null, prev_time: null, prev_duration_hours: null,
      };
      if (job.cleanerUid === currentKey) void agentJobUpdate(id, cols, undefined, undefined, null);
      else dbPatchJob(id, cols);
    },
    // New-item alert count. An item counts as NEW until the agent OPENS the job
    // (which flips seenByAgent), no matter what they tap next. The list still
    // shows the pending/modified/cancelled action affordances — the badge purely
    // reflects "haven't looked at this yet". Shown from either side.
    agentBadge: jobs.filter((j) =>
      j.cleanerUid === currentKey && !j.seenByAgent &&
      (j.status === "pending" || j.status === "modified" ||
      (j.status === "approved" && j.autoAccepted) ||
      (j.status === "cancelled" && !j.dismissedByAgent))).length,
    // dbPatchJob filters by customer_uid so it can't write agent-owned rows; use
    // the service-role Edge Function (same path as saveJobPhotos) instead.
    markJobSeen: (id) => { setJobs((p) => p.map((j) => (j.id === id ? { ...j, seenByAgent: true } : j))); void agentJobUpdate(id, { seen_by_agent: true }, undefined, undefined, null); },
    // Persist proof photos onto the job as the cleaner captures them. The cleaner
    // isn't the job's customer, so the write goes through the agent-job-update
    // Edge Function (service role, verifies caller = cleaner_uid).
    saveJobPhotos: (jobId, kind, urls) => {
      const col = kind === "before" ? "beforePhotos" : "afterPhotos";
      setJobs((p) => p.map((j) => (j.id === jobId ? { ...j, [col]: urls } : j)));
      const dbCol = kind === "before" ? "before_photos" : "after_photos";
      const job = jobs.find((j) => j.id === jobId);
      void agentJobUpdate(jobId, { [dbCol]: urls }, job?.bookingId, undefined, null);
    },
    verification,
    submitVerification: async ({ docType, docNumber, expiry, photos }) => {
      if (!isRealUser || !currentKey) return { error: t("Sign in to verify.") };
      const row = {
        user_id: currentKey, doc_type: docType, doc_number: docNumber,
        expiry, photos, status: "submitted", updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from("identity_verifications").upsert(row);
      if (error) return { error: error.message };
      // mirrors the idv_force_submitted / idv_agent_back_to_review triggers (staff are vouched for by their company)
      setVerification({ docType, docNumber, expiry, photos, status: staffAcct && verification?.status === "rejected" ? "rejected" : "submitted" });
      if (agentStatus === "approved" && !staffAcct) patchAcct({ agentStatus: "review" });
      return {};
    },
    taxDetails,
    saveTaxDetails: async (d) => {
      const { error } = await supabase.from("tax_details").upsert({
        user_id: currentKey, legal_name: d.legalName, birth_date: d.birthDate, tin: d.tin, tin_country: d.tinCountry,
        address: d.address, city: d.city, postcode: d.postcode, country: d.country, vat_number: d.vatNumber || null,
        updated_at: new Date().toISOString(),
      });
      if (error) return { error: error.message };
      setTaxDetails(d);
      return {};
    },
    taxHold: !taxDetails && taxHoldDue,
    setJobStatus: (id, status) => {
      const job = jobs.find((j) => j.id === id);
      // Declining a job the agent had ALREADY accepted (approved/modified) is a
      // cancellation, not a rejection — the customer sees "cancelled by cleaner"
      // and gets the same crossed-out row + badge as their own cancellations.
      const cleanerCancel = status === "declined" && (job?.status === "approved" || job?.status === "modified");
      const now = Date.now();
      const jobCancelIso = cleanerCancel ? new Date(now).toISOString() : null;
      // ---- timeline capture ----
      // A response to a still-pending request (accept/decline) stamps respondedAt.
      const isResponse = job?.status === "pending" && (status === "approved" || status === "declined");
      const response: Job["response"] | undefined = isResponse ? (status === "approved" ? "accepted" : "declined") : undefined;
      // A terminal state stamps the outcome.
      const outcome: Job["outcome"] | undefined =
        status === "completed" ? "completed"
        : cleanerCancel ? "cancelled"
        : status === "declined" ? "declined"
        : undefined;
      const timeline: Partial<Job> = {
        ...(isResponse ? { respondedAt: now, response } : {}),
        ...(outcome ? { outcome, outcomeAt: now } : {}),
      };
      setJobs((p) => p.map((j) => (j.id === id
        ? { ...j, status, ...(cleanerCancel ? { cleanerCancelledAt: now } : {}), ...timeline }
        : j)));
      // Is the actor the assigned cleaner (agent side)? Then the plain dbPatch*
      // calls would match nothing (they filter by customer_uid) — route through
      // the service-role Edge Function so the change persists + the customer is
      // updated/notified. Customer-side status changes keep the direct path.
      const isAgentActor = job?.cleanerUid === currentKey || (!!company && !!job?.companyId && job.companyId === company.id);
      const jobCols: Record<string, unknown> = {
        status,
        ...(cleanerCancel ? { cleaner_cancelled_at: jobCancelIso } : {}),
        ...(isResponse ? { responded_at: new Date(now).toISOString(), response } : {}),
        ...(outcome ? { outcome, outcome_at: new Date(now).toISOString() } : {}),
      };
      if (!isAgentActor) {
        // write-through the job status change + timeline (customer-owned path)
        dbPatchJob(id, jobCols);
      }
      // mirror agent decision back onto the linked customer booking + raise a
      // customer-facing notification. Both go in ONE patch — a second patchAcct
      // would read stale `acct` and clobber the first.
      if (job?.bookingId) {
        const map: Record<string, Booking["status"]> = {
          approved: "confirmed", declined: "declined", completed: "completed", pending: "awaiting",
        };
        const bs = cleanerCancel ? "cancelled" : map[status];
        const bk = acct.bookings.find((b) => b.id === job.bookingId);
        const nowConfirm = bs === "confirmed" ? now : undefined;
        const patch: Partial<AccountData> = {};
        if (bs) patch.bookings = acct.bookings.map((b) => (b.id === job.bookingId
          ? { ...b, status: bs,
              ...(nowConfirm ? { confirmedAt: nowConfirm } : {}),
              ...(cleanerCancel ? { cancelledBy: "cleaner" as const, cancelledAt: now } : {}) }
          : b));
        // cleaner-cancel raises a booking_cancelled alert; otherwise the usual
        // accepted/declined/completed notification.
        const notif = cleanerCancel
          ? makeNotif({ audience: "customer", kind: "booking_cancelled", bookingId: job.bookingId,
              title: "Booking cancelled",
              body: `${bk?.cleanerName ?? "Your cleaner"} cancelled your cleaning${bk ? ` on ${fmtDate(bk.date, false, "en-GB")} at ${bk.time}` : ""}. You can book another cleaner.` })
          : buildJobStatusNotif(status, bk, job.bookingId);
        const bookingCols: Record<string, unknown> | undefined = bs ? {
          status: bs,
          ...(nowConfirm ? { confirmed_at: new Date(nowConfirm).toISOString() } : {}),
          ...(cleanerCancel ? { cancelled_by: "cleaner", cancelled_at: jobCancelIso } : {}),
        } : undefined;
        if (isAgentActor) {
          // Agent side: the customer's booking + notification live on the
          // customer's account. Deliver job + booking + notif via the service
          // role. Do NOT add the customer notif to the agent's own account.
          void agentJobUpdate(id, jobCols, job.bookingId, bookingCols, notif ?? null);
        } else {
          // Customer side: local account holds the booking + notification.
          if (notif) patch.notifications = [notif, ...(acct.notifications ?? [])];
          if (Object.keys(patch).length) patchAcct(patch);
          if (notif) firePush(notif);
          if (bookingCols) dbPatchBooking(job.bookingId, bookingCols);
        }
        // branded email to the customer when the cleaner responds
        const who = bk?.cleanerName ?? "Your cleaner";
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const bkRows = bk
          ? [
              { label: "Cleaner", value: bk.cleanerName },
              { label: "Where", value: bk.addressNickname },
              { label: "When", value: `${fmtDate(bk.date, true, "en-GB")} at ${bk.time}` },
              { label: "Order", value: `#${job.bookingId.slice(0, 8).toUpperCase()}` },
            ]
          : [];
        const mail = (payload: EmailPayload) => {
          if (!isAgentActor) void sendEmailToSelf(payload);
          else if (job.customerUid) void sendEmailToUser(job.customerUid, id, payload);
        };
        if (status === "approved")
          mail({
            subject: `Confirmed: ${who} will clean ${bk?.addressNickname ?? "your home"}`,
            heading: "Your cleaning is confirmed",
            intro: `Good news. ${who} accepted your booking and you're all set. We'll send you a reminder before they arrive.`,
            rows: bkRows,
            cta: { label: "View booking", url: `${origin}/bookings` },
            note: "Plans changed? You can message your cleaner or manage the booking from the Bookings tab.",
          });
        else if (cleanerCancel)
          mail({
            subject: "Your cleaning has been cancelled",
            heading: "Your cleaning has been cancelled",
            intro: `Sorry, ${who} had to cancel this cleaning. You have not been charged.\n\nThere are plenty of other reviewed cleaners available, and rebooking only takes a minute.`,
            rows: bkRows,
            cta: { label: "Book another cleaner", url: `${origin}/book` },
          });
        else if (status === "declined")
          mail({
            subject: "Your booking request wasn't accepted",
            heading: "Your request wasn't accepted",
            intro: `${who} isn't able to take this cleaning. You have not been charged.\n\nOther reviewed cleaners are available for the same date, so you can rebook in a minute.`,
            rows: bkRows,
            cta: { label: "Find another cleaner", url: `${origin}/book` },
          });
      }
    },
    agentProfile,
    setAgentProfile: (p) => {
      // mirrors users_agent_status_guard: payout change on a live profile goes back to review
      const payoutChanged = (["payoutType", "payoutName", "payoutNumber"] as const)
        .some((k) => (p[k] ?? "") !== (agentProfile[k] ?? ""));
      patchAcct({ agentProfile: p, ...(agentStatus === "approved" && payoutChanged ? { agentStatus: "review" as const } : {}) });
      writeProfile({ agentProfile: p });
    },
    launchSide: acct.launchSide ?? "customer",
    setLaunchSide: (s) => { patchAcct({ launchSide: s }); writeProfile({ launchSide: s }); },
    customerRep: acct.customerRep ?? { rating: 0, reviewsCount: 0 },
    referralCode: acct.referralCode ?? makeReferralCode(acct.name),
    referredByCode: acct.referredByCode,
    businessCustomer: acct.businessCustomer ?? null,
    setBusinessCustomer: (b) => { patchAcct({ businessCustomer: b }); writeProfile({ businessCustomer: b }); },
    referees: currentKey === DEMO_EMAIL ? demoReferees() : realReferees,
    cleanerStats: isRealUser ? cleanerStats : null,
    achievements: isRealUser ? achievements : [],
    markLevelSeen: () => {
      setCleanerStats((s) => (s ? { ...s, levelSeen: s.level } : s));
      if (isRealUser) supabase.rpc("mark_level_seen").then(() => {});
    },
    markBadgesSeen: (badges?: BadgeId[]) => {
      const now = Date.now();
      setAchievements((list) => list.map((a) => (!a.seenAt && (!badges || badges.includes(a.badge)) ? { ...a, seenAt: now } : a)));
      if (isRealUser) supabase.rpc("mark_badges_seen", { badges: badges ?? null }).then(() => {});
    },
    agentActivated: !!acct.agentActivated,
    activateAgent: () => { patchAcct({ agentActivated: true, agentStatus }); writeProfile({ agentActivated: true }); },
    agentStatus,
    agentReviewNote: acct.agentReviewNote ?? "",
    agentUnlocked,
    agentLivePending: agentStatus === "approved" && !acct.agentLiveSeen && !!acct.agentApprovedAt
      && Date.now() - acct.agentApprovedAt < 14 * 86400e3,
    markAgentLiveSeen: () => patchAcct({ agentLiveSeen: true }),
    submitForReview: async () => {
      if (isRealUser && currentKey) {
        const { error } = await supabase.from("users").update({ agent_status: "review" }).eq("id", currentKey);
        if (error) return { error: error.message };
        patchAcct({ agentStatus: "review" });
        return {};
      }
      // local/demo accounts have no admin: simulate the approval
      patchAcct({ agentStatus: "review" });
      const key = currentKey;
      if (!key) return {};
      setTimeout(() => setAccounts((p) => (p[key]
        ? { ...p, [key]: { ...p[key], agentStatus: "approved", agentReviewNote: undefined, agentApprovedAt: p[key].agentApprovedAt ?? Date.now() } }
        : p)), 2500);
      return {};
    },
    company,
    companyUnlocked,
    registerCompany: async () => {
      if (company) return {};
      if (!isRealUser) {
        patchAcct({ company: { id: "demo-company", legalName: "", displayName: acct.name, cities: [], rateCard: {}, status: "setup", isOwner: true } });
        return {};
      }
      if (!currentKey) return { error: t("Please sign in again.") };
      const { data: existing } = await supabase.from("companies").select("*").eq("owner_id", currentKey).maybeSingle();
      const { data, error } = existing ? { data: existing, error: null } : await supabase.from("companies")
        .insert({ owner_id: currentKey, display_name: acct.businessCustomer?.companyName || acct.name, vat_no: acct.businessCustomer?.vatNo ?? null })
        .select("*").single();
      if (error) return { error: error.message };
      patchAcct({ company: { ...rowToCompany(data as CompanyRow), isOwner: true } });
      return {};
    },
    saveCompany: async (patch) => {
      if (!company) return { error: t("Register your company first.") };
      const idChanged = (["legalName", "regNo", "vatNo"] as const).some((k) => k in patch && (patch[k] ?? "") !== (company[k] ?? ""));
      const next = { ...company, ...patch, ...(idChanged ? { verification: null } : {}) };
      patchAcct({ company: next });
      if (!isRealUser) return {};
      const { error } = await supabase.from("companies").update(companyToRow(patch)).eq("id", company.id);
      if (error) { patchAcct({ company }); return { error: error.message }; }
      if (idChanged || (!next.verification && next.regNo?.trim())) {
        const { data } = await supabase.functions.invoke("verify-company", { body: {} });
        if (data?.verification) patchAcct({ company: { ...next, verification: data.verification } });
      }
      return {};
    },
    submitCompany: async () => {
      if (!company) return { error: t("Register your company first.") };
      if (company.status !== "setup" && company.status !== "changes_requested") return {};
      if (!companyReady(company)) return { error: t("Finish the setup checklist first.") };
      if (!isRealUser) {
        patchAcct({ company: { ...company, status: "review" } });
        const key = currentKey;
        if (!key) return {};
        setTimeout(() => setAccounts((p) => {
          const a = p[key]; if (!a?.company) return p;
          return { ...p, [key]: { ...a, company: { ...a.company, status: "approved", approvedAt: new Date().toISOString() } } };
        }), 2500);
        return {};
      }
      let verification = company.verification ?? null;
      if (!verification) {
        const { data } = await supabase.functions.invoke("verify-company", { body: {} });
        verification = data?.verification ?? null;
        if (verification) patchAcct({ company: { ...company, verification } });
      }
      if (!verificationOk(verification)) {
        return { error: verification?.issues?.[0] ?? t("We couldn't check your company with the Cyprus Registrar. Try again in a minute.") };
      }
      const { error } = await supabase.from("companies").update({ status: "review" }).eq("id", company.id);
      if (error) return { error: error.message };
      patchAcct({ company: { ...company, verification, status: "review", reviewNote: undefined } });
      return {};
    },
    deactivateAgent: () => {
      // decline own pending offers + cancel own accepted jobs, persisted + customer notified
      const open = jobs.filter((j) => j.cleanerUid === currentKey &&
        (j.status === "pending" || j.status === "approved" || j.status === "modified"));
      const now = Date.now();
      const iso = new Date(now).toISOString();
      const openIds = new Set(open.map((j) => j.id));
      setJobs((p) => p.map((j) => {
        if (!openIds.has(j.id)) return j;
        const wasAccepted = j.status !== "pending";
        return { ...j, status: "declined", outcome: wasAccepted ? "cancelled" : "declined", outcomeAt: now,
          ...(wasAccepted ? { cleanerCancelledAt: now } : {}) };
      }));
      for (const j of open) {
        const wasAccepted = j.status !== "pending";
        const notif = j.bookingId ? makeNotif({
          audience: "customer", kind: wasAccepted ? "booking_cancelled" : "booking_declined", bookingId: j.bookingId,
          title: wasAccepted ? "Booking cancelled" : "Booking request declined",
          body: wasAccepted
            ? "Your cleaner is no longer available and cancelled your cleaning. You can book another cleaner."
            : "Your cleaner is no longer taking bookings. Plenty of other cleaners are available.",
        }) : null;
        void agentJobUpdate(j.id,
          { status: "declined", outcome: wasAccepted ? "cancelled" : "declined", outcome_at: iso,
            ...(wasAccepted ? { cleaner_cancelled_at: iso } : {}) },
          j.bookingId,
          j.bookingId ? (wasAccepted
            ? { status: "cancelled", cancelled_by: "cleaner", cancelled_at: iso }
            : { status: "declined" }) : undefined,
          notif);
      }
      patchAcct({ agentActivated: false });
      writeProfile({ agentActivated: false });
      setRole("customer");
    },
    consents: acct.consents ?? [],
    hasAcceptedCurrent: (docIds) => {
      const recs = acct.consents ?? [];
      return docIds.every((id) => {
        const doc = getLegalDoc(id);
        if (!doc) return true; // unknown doc = nothing to accept
        return recs.some((r) => r.docId === id && r.version >= doc.version);
      });
    },
    recordConsent: (docIds) => {
      const recs = (acct.consents ?? []).slice();
      const now = Date.now();
      const rows: { user_id: string; doc_id: string; version: number; accepted_at: string }[] = [];
      for (const id of docIds) {
        const doc = getLegalDoc(id);
        if (!doc) continue;
        const existing = recs.findIndex((r) => r.docId === id);
        const rec: ConsentRecord = { docId: id, version: doc.version, acceptedAt: now };
        if (existing >= 0) recs[existing] = rec; else recs.push(rec);
        if (isRealUser && currentKey) rows.push({ user_id: currentKey, doc_id: id, version: doc.version, accepted_at: new Date(now).toISOString() });
      }
      // Write the consent locally. Use a functional update keyed by whatever the
      // active key is; if for some reason there's no key yet, fall back so the
      // mandatory-consent gate can still clear (never trap the user on this screen).
      if (currentKey) {
        setAccounts((p) => ({ ...p, [currentKey]: { ...(p[currentKey] ?? emptyAccount("New user")), consents: recs } }));
      } else {
        // eslint-disable-next-line no-console
        console.error("recordConsent: no active account key — consent not persisted");
      }
      // write-through consent proof (upsert on the user_id+doc_id unique key)
      if (!rows.length) return Promise.resolve();
      return Promise.resolve(supabase.from("consents").upsert(rows, { onConflict: "user_id,doc_id" })).then(({ error }) => {
        // eslint-disable-next-line no-console
        if (error) console.error("consent write-through failed:", error.message);
      });
    },
    needsCustomerConsent: !CUSTOMER_DOC_IDS.every((id) => {
      const doc = getLegalDoc(id);
      return doc ? (acct.consents ?? []).some((r) => r.docId === id && r.version >= doc.version) : true;
    }),
    needsCleanerConsent: !CLEANER_DOC_IDS.every((id) => {
      const doc = getLegalDoc(id);
      return doc ? (acct.consents ?? []).some((r) => r.docId === id && r.version >= doc.version) : true;
    }),

    showSupplyWarning: (acct.supplyWarningAckVersion ?? 0) < SUPPLY_TERMS_VERSION,
    dismissSupplyWarning: () => { patchAcct({ supplyWarningAckVersion: SUPPLY_TERMS_VERSION }); writeProfile({ supplyWarningAckVersion: SUPPLY_TERMS_VERSION }); },

    // Feed for the side currently being viewed (customer vs agent), newest first.
    // No duplicate alerting: kinds the agent already sees in the Jobs tab
    // (new requests + cancellations) are kept OUT of the agent bell — the bell
    // then carries only what the Jobs list doesn't (reviews, tips, refunds,
    // booking modifications).
    notifications: (acct.notifications ?? [])
      .filter((n) => inFeed(role, n))
      .sort((a, b) => b.createdAt - a.createdAt),
    unreadCount: (acct.notifications ?? [])
      .filter((n) => !n.read && inFeed(role, n)).length,
    // agent-audience alerts tied to a job go to that job's real agent (not our own row)
    notify: (n) => {
      const notif = makeNotif(n);
      if (n.audience === "agent" && n.jobId) alertAgent(jobs.find((j) => j.id === n.jobId), notif);
      else pushNotif(notif);
    },
    sendEmail: (payload) => void sendEmailToSelf(payload),
    // Email verification is PAUSED until a sending domain is bought + verified
    // in Resend (no-domain Resend only delivers to the account owner, so real
    // users never get the mail). Report everyone as verified so the nag banner
    // stays hidden. Re-enable by restoring `isRealUser ? emailVerified : true`.
    emailVerified: true,
    resendVerifyEmail: () => sendWelcomeEmail(acct.name),
    refreshEmailVerified: async () => {
      if (!isRealUser || !currentKey) return;
      const { data } = await supabase.from("users").select("email_verified").eq("id", currentKey).maybeSingle();
      if (data) setEmailVerified(!!(data as { email_verified?: boolean }).email_verified);
    },
    pushEnabled,
    emailNotifications: acct.emailNotifications ?? true,
    setEmailNotifications: (on: boolean) => {
      patchAcct({ emailNotifications: on });
      writeProfile({ emailNotifications: on });
    },
    activityPush: acct.pushNotifications ?? true,
    setActivityPush: (on: boolean) => {
      patchAcct({ pushNotifications: on });
      writeProfile({ pushNotifications: on });
    },
    setLanguage: (l: Lang) => {
      setLang(l);
      if (isRealUser && currentKey) supabase.from("users").update({ lang: l }).eq("id", currentKey).then(() => {});
    },
    marketingOptIn: acct.marketingOptIn ?? true,
    setMarketingOptIn: (on: boolean) => {
      patchAcct({ marketingOptIn: on });
      writeProfile({ marketingOptIn: on });
    },
    promoPush: acct.promoPush ?? true,
    setPromoPush: (on: boolean) => {
      patchAcct({ promoPush: on });
      writeProfile({ promoPush: on });
    },
    recapPush,
    setRecapPush: (on: boolean) => {
      setRecapPushState(on);
      if (isRealUser && currentKey) supabase.from("users").update({ recap_push: on }).eq("id", currentKey).then(() => {});
    },
    confirmPrefs: (promos: boolean) => {
      patchAcct({ marketingOptIn: promos, promoPush: promos, prefsConfirmed: true });
      writeProfile({ marketingOptIn: promos, promoPush: promos, prefsConfirmed: true });
    },
    requestPushPermission: async () => {
      // ask permission, subscribe to Web Push, and persist the subscription so
      // notifications arrive even when the app is closed
      const res = await enablePush();
      setPushEnabled(res.granted);
      return res;
    },
    disablePushNotifications: async () => {
      const res = await disablePush();
      if (!res.error) setPushEnabled(false);
      return res;
    },
    markNotificationsRead: (audience) => {
      patchAcct({
        notifications: (acct.notifications ?? []).map((n) =>
          !audience || n.audience === audience || n.kind === "broadcast" ? { ...n, read: true } : n),
      });
      dbMarkNotifsRead(audience);
    },
    clearNotifications: (audience) => {
      patchAcct({
        notifications: (acct.notifications ?? []).filter((n) =>
          audience ? n.audience !== audience && n.kind !== "broadcast" : false),
      });
      dbClearNotifs(audience);
    },

    dark,
    toggleDark: () => setThemePref(dark ? "light" : "dark"),
    themePref,
    setThemePref,
    accountOpen,
    openAccount: () => setAccountOpen(true),
    closeAccount: () => setAccountOpen(false),
    supportMessages,
    supportUnread: supportUnreadN,
    todoPhone,
    accountTodo: supportUnreadN,
    supportOpen,
    openSupport: () => setSupportOpen(true),
    closeSupport: () => setSupportOpen(false),
    sendSupport,
    markSupportRead,

    biometricEnabled,
    biometricEmail,
    enableBiometric: async (email) => {
      const e = email.trim().toLowerCase();
      // Demo account keeps the old local shortcut (no real credential to store).
      if (e === DEMO_EMAIL) { setBiometricEnabled(true); setBiometricEmail(e); return {}; }
      try {
        const ok = await registerBiometric(); // real Face ID / Touch ID prompt
        if (!ok) return { error: t("Could not enable Face ID.") };
        setBiometricEnabled(true); setBiometricEmail(e);
        return {};
      } catch (err) {
        return { error: (err as Error).message };
      }
    },
    disableBiometric: () => { setBiometricEnabled(false); setBiometricEmail(null); },
    // Real biometric unlock: the demo account uses the local shortcut; a real
    // account verifies via WebAuthn (its Supabase session is already persisted,
    // so a successful Face ID check just clears the lock / restores the session).
    loginWithBiometric: async (onVerified?: () => void) => {
      if (biometricEmail === DEMO_EMAIL) { onVerified?.(); loginDemo(); return {}; }
      if (!biometricEmail) return { error: t("No Face ID account on this device.") };
      const offline = t("Can't reach Cinderella. Check your internet connection and try again.");
      if (typeof navigator !== "undefined" && navigator.onLine === false) return { error: offline };
      try {
        const { verified, tokenHash } = await verifyBiometric(biometricEmail);
        if (!verified) return { error: t("Face ID verification failed.") };
        onVerified?.();
        // Lock screen: the session is still persisted, nothing more to do.
        if (loggedIn) return {};
        // Signed out: exchange the server's one-time token for a fresh session.
        if (!tokenHash) return { error: t("Face ID verification failed.") };
        const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
        if (error || !data.user) return { error: signInError(error) };
        await hydrateProfile(data.user.id, data.user.email ?? biometricEmail);
        return {};
      } catch (err) {
        const e = err as { name?: string; message?: string };
        const msg = e.message ?? "";
        // server no longer has a passkey for this account (or this device's passkey isn't on file)
        if (/no credentials|unknown credential/i.test(msg)) {
          return { error: t("Fingerprint / Face ID isn't set up for this account on this device. Sign in with your password, then turn it on again in Settings."), noPasskey: true };
        }
        // user cancelled, timed out, or the device has no matching passkey
        if (e.name === "NotAllowedError" || e.name === "AbortError") {
          return { error: t("Fingerprint / Face ID was cancelled or no passkey was found on this device. Try again or sign in with your password.") };
        }
        if (/challenge expired/i.test(msg)) return { error: t("That took too long. Please try again.") };
        if (e.name === "TypeError" || /failed to fetch|networkerror|load failed/i.test(msg)) return { error: offline };
        return { error: msg || e.name || t("Face ID verification failed.") };
      }
    },
    offerBiometric,
    dismissBiometricOffer: () => setOfferBiometric(false),
    myUid: currentKey,
    // live counterparty-name resolver for the chat UI (re-resolves at render once
    // jobs/cleaners are loaded, so a name isn't frozen blank from fetch-time).
    nameForUid: (uid: string) => nameFor(uid),
    photoForUid: (uid: string) => photoFor(uid),
    // pull-to-refresh: re-pull this account's data from Supabase (no app restart,
    // no white flash). Only meaningful for a real signed-in user; the demo
    // account has nothing to re-fetch, so resolve immediately.
    errorToast,
    dismissErrorToast: () => setErrorToast(null),
    refresh: async () => {
      if (isRealUser && currentKey && currentEmail) {
        await hydrateProfile(currentKey, currentEmail, false); // keep current side
      } else {
        await new Promise((r) => setTimeout(r, 500)); // demo: brief spinner, then done
      }
    },
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useStore() {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error("useStore must be used within AppStoreProvider");
  return ctx;
}
