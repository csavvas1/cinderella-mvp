import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, Building2, CalendarCheck, Camera, CalendarClock, Check, ChevronLeft, ChevronRight, ClipboardList, Copy, CreditCard, FileText, Globe, Home, Landmark, Lock, LogOut, MessageCircle, MoreHorizontal, Palette, Pencil, Plus, Receipt, Scale, ScanFace, Settings, Share2, ShieldCheck, Smartphone, Sparkles, Star, Tag, Trash2, Vibrate, Volume2, Wallet, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { BrandIcon, cardLabel, cardExpiry, cardAsPayout, payoutCardOf, cardAsCompanyPayout, companyPayoutCard } from "../../components/PaymentPicker";
import AddCardSheet from "../../components/AddCardSheet";
import { ibanValid } from "../../lib/company";
import DetailsModal from "../../components/DetailsModal";
import RegisterCompany from "../business/RegisterCompany";
import TeamStatement from "../business/TeamStatement";
import StaffSection from "../staff/StaffSection";
import ConnectChannelSheet from "../../components/ConnectChannelSheet";
import Listings from "./Listings";
import Dropdown from "../../components/Dropdown";
import Mascot from "../../components/Mascot";
import TimeSelect from "../../components/TimeSelect";
import CameraCapture, { type CapturedPhoto } from "../../components/CameraCapture";
import { APP_VERSION } from "../../data/brand";
import { platformName } from "../../data/ical";
import { LANGUAGES, marketStats } from "../../data/cleaners";
import { cardExpiryStatus, monetisationEnabled } from "../../data/platform";
import { isBiometricAvailable } from "../../lib/webauthn";
import { downloadStatementPdf, monthNumber } from "../../lib/statements";
import { supabase, uploadUserFile } from "../../lib/supabase";
import { lang, t, tn, LOCALE, fmtDate, type Lang, localized } from "../../lib/i18n";
import { canVibrate, getFeelPrefs, setFeelPrefs, type FeelPrefs } from "../../lib/feel";
import { CY_CITIES, cityFromAddress } from "../../data/addressPresets";
import { cityCoords, nearestCity, newPlacesSession, placeDetails, reverseGeocode, searchAddresses, type GeoHit } from "../../lib/geocode";
import LegalDocModal from "../../components/LegalDocModal";
import { LEGAL_DOCS } from "../../data/legal";
import type { Booking, PropertyAddress } from "../../types";
import type { TaxDetails } from "../../context/AppStore";

const EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

// Leaflet is ~150 kB; only the address sheet needs it.
const MapPicker = lazy(() => import("../../components/MapPicker"));

// "done" indicator for a configured agent setup row (rates, payout, etc) — a
// filled green verified-seal, matching the identity-verification badge style.
function DoneTick({ label }: { label?: string }) {
  return (
    <span className="donetick" aria-label={label || t("Done")} title={label}>
      <svg viewBox="0 0 24 24" width="24" height="24" role="img">
        <path d="M12 1.5 15 4l3.7-.3 1.2 3.5L23 9.4l-1.5 3.4L23 16.2l-3.1 2.2-1.2 3.5L15 21.6 12 24l-3-2.4-3.7.3-1.2-3.5L1 16.2l1.5-3.4L1 9.4l3.1-2.2L5.3 3.7 9 4Z" fill="currentColor" />
        <path d="M8.6 12.4 11 14.8l4.6-5.2" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// MONTHS stays English (it feeds monthNumber); this is the localised display list.
const MONTH_LABELS = localized(() => MONTHS.map((_, i) => new Date(2000, i, 1).toLocaleDateString(LOCALE, { month: "long" })));
const YEARS = [0, 1, 2].map((i) => String(new Date().getFullYear() - i));
const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_FULL: Record<string, string> = localized(() => ({
  Mon: t("Monday"), Tue: t("Tuesday"), Wed: t("Wednesday"), Thu: t("Thursday"),
  Fri: t("Friday"), Sat: t("Saturday"), Sun: t("Sunday"),
}));


// Statement pickers default to the PREVIOUS month (last complete period).
function prevMonthDefaults() {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return { month: MONTHS[d.getMonth()], year: String(d.getFullYear()) };
}

// Biometric login is called "Face ID" on Apple devices and "Biometric" (usually
// fingerprint) on Android, so the label matches what the user actually sees.
function biometricLabel(): string {
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return t("Biometric login");
  if (/iPhone|iPad|iPod|Mac/i.test(ua)) return "Face ID";
  return "Face ID";
}
// Each option names itself in its own language so it is findable from either side.
export const LANG_OPTS: { v: Lang; t: string }[] = [
  { v: "el", t: "Ελληνικά" },
  { v: "en", t: "English" },
];

export const THEME_OPTS = localized(() => [
  { v: "system", t: t("System") },
  { v: "light", t: t("Light") },
  { v: "dark", t: t("Dark") },
] as const);

// Temporary admin layout diagnostics; remove together with public.screen_info.
const SCREEN_LOG_KEY = "cind-screen-log";
const SCREEN_LOG_CAP = 150;
let screenLogSent = 0;
let screenLogStop: (() => void) | null = null;

function screenSnapshot(event: string) {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;"
    + "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);"
    + "box-sizing:border-box;width:100vw;height:100dvh";
  document.body.appendChild(probe);
  const pc = getComputedStyle(probe);
  const safe = { top: pc.paddingTop, right: pc.paddingRight, bottom: pc.paddingBottom, left: pc.paddingLeft };
  const dvh = probe.getBoundingClientRect().height;
  probe.style.height = "100svh"; const svh = probe.getBoundingClientRect().height;
  probe.style.height = "100lvh"; const lvh = probe.getBoundingClientRect().height;
  probe.style.height = "100vh"; const vh = probe.getBoundingClientRect().height;
  document.body.removeChild(probe);
  const box = (sel: string) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) };
  };
  const vv = window.visualViewport;
  return {
    event, path: location.hash || "#/",
    ua: navigator.userAgent, ver: APP_VERSION,
    standalone: (navigator as { standalone?: boolean }).standalone ?? null,
    displayMode: ["standalone", "fullscreen", "minimal-ui", "browser"].find((m) => matchMedia(`(display-mode: ${m})`).matches) ?? null,
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    orientation: screen.orientation?.type ?? null,
    dpr: devicePixelRatio,
    screen: { w: screen.width, h: screen.height, availH: screen.availHeight },
    inner: { w: innerWidth, h: innerHeight }, outer: { w: outerWidth, h: outerHeight },
    client: { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight },
    vv: vv ? { w: vv.width, h: vv.height, top: vv.offsetTop } : null,
    units: { vh, dvh, svh, lvh },
    safe,
    shortvp: document.documentElement.hasAttribute("data-shortvp"),
    vars: { t: getComputedStyle(document.documentElement).getPropertyValue("--safe-t").trim(), b: getComputedStyle(document.documentElement).getPropertyValue("--safe-b").trim() },
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? null,
    statusBarStyle: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content") ?? null,
    els: { phone: box(".phone"), appbar: box(".appbar"), screen: box(".screen"), island: box(".wolt") ?? box(".tabbar"), promo: box(".promostrip") },
    bg: { html: getComputedStyle(document.documentElement).backgroundColor, body: getComputedStyle(document.body).backgroundColor },
  };
}

function startScreenLog() {
  if (screenLogStop) return;
  localStorage.setItem(SCREEN_LOG_KEY, "1");
  const events = new Set<string>();
  let timer = 0;
  const queue = (event: string) => {
    events.add(event);
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const event = [...events].join("+");
      events.clear();
      if (screenLogSent >= SCREEN_LOG_CAP) return;
      screenLogSent++;
      supabase.from("screen_info").insert({ data: screenSnapshot(event) }).then(() => {});
    }, 800);
  };
  const onResize = () => queue("resize");
  const onVv = () => queue("viewport");
  const onVis = () => { if (document.visibilityState === "visible") queue("resume"); };
  // HashRouter navigates with pushState, which fires no event, so watch the hash.
  let lastPath = location.hash;
  const routeTimer = window.setInterval(() => {
    if (location.hash !== lastPath) { lastPath = location.hash; queue("route"); }
  }, 500);
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onVv);
  document.addEventListener("visibilitychange", onVis);
  queue("start");
  screenLogStop = () => {
    clearTimeout(timer);
    clearInterval(routeTimer);
    window.removeEventListener("resize", onResize);
    window.visualViewport?.removeEventListener("resize", onVv);
    document.removeEventListener("visibilitychange", onVis);
  };
}

function stopScreenLog() {
  localStorage.removeItem(SCREEN_LOG_KEY);
  screenLogStop?.();
  screenLogStop = null;
}

if (localStorage.getItem(SCREEN_LOG_KEY) === "1") startScreenLog();

export default function Account() {
  const {
    userName, userEmail, userPhone, setUserPhone, businessCustomer, setBusinessCustomer, accountNo,
    addresses, addAddress, updateAddress, deleteAddress, revokePropertyMember, joinProperty,
    cards, deleteCard, logout, themePref, setThemePref,
    agentActivated, deactivateAgent, bookings, updateBooking, notify,
    launchSide, setLaunchSide, changePassword,
    biometricEnabled, biometricEmail, enableBiometric, disableBiometric, lastAccount,
    connectedListings, disconnectPropertyFromBeds24,
    consents,
    agentProfile, setAgentProfile,
    pushEnabled, requestPushPermission, disablePushNotifications, emailNotifications, setEmailNotifications, marketingOptIn, setMarketingOptIn, activityPush, setActivityPush, promoPush, setPromoPush, setLanguage,
    verification, submitVerification, taxDetails, saveTaxDetails, taxHold,
    reviewsFor, myUid, role, isAdmin, agentStatus,
    supportUnread, todoPhone, openSupport, company, companyUnlocked, accountKind, saveCompany,
  } = useStore();
  const isStaff = accountKind === "staff";

  const [pushBusy, setPushBusy] = useState(false);
  const [pushErr, setPushErr] = useState("");
  async function togglePush() {
    setPushErr(""); setPushBusy(true);
    if (pushEnabled) {
      const res = await disablePushNotifications();
      setPushBusy(false);
      if (res.error) setPushErr(res.error);
      return;
    }
    const res = await requestPushPermission();
    setPushBusy(false);
    if (!res.granted && res.error) setPushErr(res.error);
  }

  const bioOn = biometricEnabled && biometricEmail === lastAccount?.email;
  const [bioBusy, setBioBusy] = useState(false);
  const [bioErr, setBioErr] = useState("");
  const [bioAvail, setBioAvail] = useState(true);
  useEffect(() => { isBiometricAvailable().then(setBioAvail); }, []);
  async function toggleBio() {
    setBioErr("");
    if (bioOn) { disableBiometric(); return; }
    if (!lastAccount) return;
    setBioBusy(true);
    const res = await enableBiometric(lastAccount.email); // real Face ID prompt
    setBioBusy(false);
    if (res.error) setBioErr(res.error);
  }

  // shared profile
  const [editProfile, setEditProfile] = useState(false);

  // customer: properties + payment
  const [propSheet, setPropSheet] = useState<{ editing: PropertyAddress | null } | null>(null);
  const [addChoice, setAddChoice] = useState(false);       // manual vs connect chooser
  const [connectNew, setConnectNew] = useState(false);     // connect-accounts view (no property yet)
  const [showListings, setShowListings] = useState(false); // full-screen My Listings view
  const [showReviews, setShowReviews] = useState(false); // full-screen customer reviews of me
  const [showAddCard, setShowAddCard] = useState(false);
  const [showPayments, setShowPayments] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [feelPrefs, setFeelPrefsState] = useState<FeelPrefs>(getFeelPrefs);
  function toggleFeel(k: keyof FeelPrefs) {
    const next = { ...feelPrefs, [k]: !feelPrefs[k] };
    setFeelPrefs(next);
    setFeelPrefsState(next);
  }
  const [showProps, setShowProps] = useState(false);
  const [companyOpen, setCompanyOpen] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  // Beds24 channel-manager connect/disconnect: which property is busy + last error
  const [beds24Busy, setBeds24Busy] = useState<string | null>(null);
  const [beds24Err, setBeds24Err] = useState<string | null>(null);

  const handleDisconnectBeds24 = async (listingId: string, addressId: string) => {
    setBeds24Err(null); setBeds24Busy(addressId);
    try { await disconnectPropertyFromBeds24(listingId); }
    catch (e) { setBeds24Err((e as Error).message); }
    finally { setBeds24Busy(null); }
  };
  const [removeProp, setRemoveProp] = useState<PropertyAddress | null>(null);
  const [revokingUid, setRevokingUid] = useState<string | null>(null); // partner being removed
  const [confirmRevoke, setConfirmRevoke] = useState<{ addressId: string; userId: string; name: string } | null>(null);
  const [revokeErr, setRevokeErr] = useState<string | null>(null);
  const [showExp, setShowExp] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showTeamStmt, setShowTeamStmt] = useState(false);
  const [historySel, setHistorySel] = useState<Booking | null>(null);
  const [histFilter, setHistFilter] = useState<"all" | "approved" | "awaiting" | "completed" | "declined" | "cancelled" | "refunded">("all");
  const [histDay, setHistDay] = useState("");
  const [copiedRef, setCopiedRef] = useState(false);
  const _pm = prevMonthDefaults();
  const [expMonth, setExpMonth] = useState(_pm.month);
  const [expYear, setExpYear] = useState(_pm.year);
  const [expYearAnnual, setExpYearAnnual] = useState(String(new Date().getFullYear() - 1));
  const [dlBusy, setDlBusy] = useState<string | null>(null); // which download is in flight
  const [dlErr, setDlErr] = useState("");
  async function downloadExpenses(key: string, period: Parameters<typeof downloadStatementPdf>[1]) {
    setDlErr(""); setDlBusy(key);
    const res = await downloadStatementPdf("expenses", period);
    setDlBusy(null);
    if (res.error) setDlErr(res.error);
  }

  // cleaner activation + legal
  const [showOff, setShowOff] = useState(false);
  const [viewDoc, setViewDoc] = useState<string | null>(null);
  const [showLegal, setShowLegal] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [screenLive, setScreenLive] = useState(() => !!screenLogStop);
  function toggleScreenLog() {
    if (screenLogStop) stopScreenLog(); else startScreenLog();
    setScreenLive(!!screenLogStop);
  }
  const [deleting, setDeleting] = useState(false);
  const [deleteErr, setDeleteErr] = useState("");

  async function deleteMyAccount() {
    setDeleting(true);
    setDeleteErr("");
    const { data, error } = await supabase.rpc("delete_my_account");
    if (error) {
      setDeleting(false);
      const m = error.message || "";
      setDeleteErr(
        m.includes("active_bookings") ? t("Cancel or complete your upcoming bookings and jobs first.")
        : m.includes("active_subscription") ? t("Cancel your active subscription first.")
        : m.includes("company_has_staff") ? t("Remove your company's staff first.")
        : m.includes("company_active_jobs") ? t("Cancel or move your company's upcoming jobs first.")
        : m.includes("is_admin") ? t("Admin accounts can't be deleted here.")
        : t("Could not delete your account. Please try again.")
      );
      return;
    }
    const byBucket: Record<string, string[]> = {};
    for (const f of (data as { bucket: string; path: string }[]) || []) (byBucket[f.bucket] ||= []).push(f.path);
    await Promise.all(Object.entries(byBucket).map(([b, paths]) => supabase.storage.from(b).remove(paths)));
    setDeleting(false);
    setShowDelete(false);
    logout({ forget: true });
  }

  // cleaner: earnings / payout / rates / disputes / verification
  const [showPayout, setShowPayout] = useState(false);
  const [payType, setPayType] = useState<"bank" | "card">(agentProfile.payoutType || "bank");
  const [payName, setPayName] = useState(agentProfile.payoutName || "");
  const [payNum, setPayNum] = useState("");
  const [payExp, setPayExp] = useState(agentProfile.payoutExpiry || "");
  const [payCvc, setPayCvc] = useState("");
  const [showRates, setShowRates] = useState(false);
  const [editDay, setEditDay] = useState<string | null>(null);
  const [showDisputes, setShowDisputes] = useState(false);
  const [disputeFor, setDisputeFor] = useState<Booking | null>(null);
  const [showVerify, setShowVerify] = useState(false);
  // DAC7 seller tax details, entered by the cleaner
  const [showTax, setShowTax] = useState(false);
  const [tax, setTax] = useState<TaxDetails>({ legalName: "", birthDate: "", tin: "", tinCountry: "CY", address: "", city: "", postcode: "", country: "CY", vatNumber: "" });
  const [taxBusy, setTaxBusy] = useState(false);
  const [taxErr, setTaxErr] = useState("");
  const regionNames = new Intl.DisplayNames([LOCALE], { type: "region" });
  const euOptions = EU_COUNTRIES.map((c) => ({ c, n: regionNames.of(c) || c })).sort((a, b) => a.n.localeCompare(b.n, LOCALE));
  const countryName = (c: string) => euOptions.find((o) => o.c === c)?.n || c;
  const countryCode = (n: string) => euOptions.find((o) => o.n === n)?.c || "CY";
  function openTax() {
    setTaxErr("");
    setTax(taxDetails ? { ...taxDetails, vatNumber: taxDetails.vatNumber || "" }
      : { legalName: agentProfile.displayName || userName || "", birthDate: "", tin: "", tinCountry: "CY", address: "", city: "", postcode: "", country: "CY", vatNumber: "" });
    setShowTax(true);
  }
  async function submitTax() {
    setTaxErr("");
    const tin = tax.tin.replace(/[\s-]/g, "").toUpperCase();
    if (tax.tinCountry === "CY" && !/^\d{8}[A-Z]$/.test(tin)) { setTaxErr(t("A Cyprus tax ID has 8 digits and a letter, e.g. 12345678A.")); return; }
    if (tin.length < 5) { setTaxErr(t("Enter a valid tax ID.")); return; }
    setTaxBusy(true);
    const res = await saveTaxDetails({
      legalName: tax.legalName.trim(), birthDate: tax.birthDate, tin, tinCountry: tax.tinCountry,
      address: tax.address.trim(), city: tax.city.trim(), postcode: tax.postcode.trim(), country: tax.country,
      vatNumber: (tax.vatNumber || "").replace(/\s/g, "").toUpperCase() || undefined,
    });
    setTaxBusy(false);
    if (res.error) { setTaxErr(res.error); return; }
    setShowTax(false);
  }
  // verification status is server-backed (store); "none" when no submission
  const verifyStatus: "none" | "submitted" | "verified" =
    verification?.status === "verified" ? "verified" : verification?.status === "submitted" ? "submitted" : "none";
  const [idUp, setIdUp] = useState(false);
  const [idPhotos, setIdPhotos] = useState<string[]>([]);   // uploaded doc photo URLs
  const [idName, setIdName] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [idExpiry, setIdExpiry] = useState("");
  const [idBusy, setIdBusy] = useState(false);
  const [idErr, setIdErr] = useState("");
  const [docType, setDocType] = useState<"id" | "passport">("id");
  const idInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  // upload a profile face photo -> Supabase Storage -> save publicUrl to profile
  async function uploadPhoto(f: File) {
    try {
      const { url } = await uploadUserFile("profile", f, f.name);
      setAgentProfile({ ...agentProfile, photoUrl: url });
    } catch { /* ignore upload failure */ }
  }
  const [idCam, setIdCam] = useState(false);
  const verified = verifyStatus === "verified";

  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const doneThisMonth = bookings.filter((b) => b.status === "completed" && b.date?.startsWith(monthPrefix));
  const spentThisMonth = doneThisMonth.reduce((s, b) => s + (b.total ?? 0), 0);
  const spentCount = doneThisMonth.length;

  // Connect sheet: which property is being connected (null = closed)
  const [connectProp, setConnectProp] = useState<PropertyAddress | null>(null);
  // share a property with a partner (co-manage). Holds the property being shared.
  const [shareProp, setShareProp] = useState<PropertyAddress | null>(null);
  const [propMenu, setPropMenu] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinErr, setJoinErr] = useState<string | null>(null);
  async function doJoin() {
    const raw = joinCode.trim();
    const code = raw.match(/[?&]join=([^&#\s]+)/)?.[1] ?? raw;
    if (!code) return;
    setJoinBusy(true); setJoinErr(null);
    const res = await joinProperty(decodeURIComponent(code));
    setJoinBusy(false);
    if (res.error) { setJoinErr(res.error); return; }
    setJoinOpen(false); setJoinCode("");
  }
  // Build the invite link. A co-worker opening it is sent to login/signup and the
  // property is auto-added to their profile once authenticated (see Login ?join).
  function shareLink(code: string) {
    return `${window.location.origin}/?join=${code}`;
  }
  async function doShare(a: PropertyAddress) {
    // Ensure a share code exists (mock/linked properties may not have one yet) so
    // the native share sheet can always fire.
    let code = a.shareCode;
    if (!code) {
      code = crypto.randomUUID().slice(0, 8);
      updateAddress({ ...a, shareCode: code });
    }
    const url = shareLink(code);
    const text = t("Help me co-manage \"{name}\" on Cinderella. Open this link to get access to its calendar and cleaning schedule: {url}", { name: a.nickname, url });
    if (navigator.share) {
      try { await navigator.share({ title: t("Co-manage a property"), text, url }); return; } catch { /* cancelled → fall through to copy */ }
    }
    try { await navigator.clipboard?.writeText(url); setShareCopied(true); setTimeout(() => setShareCopied(false), 1500); } catch { /* ignore */ }
  }
  // ---- cleaner-side derived data + helpers ----
  const wkdayStats = marketStats("weekday");
  const wkendStats = marketStats("weekend");
  function position(rate: number, s: ReturnType<typeof marketStats>) {
    if (rate <= s.min) return { label: t("Cheapest"), cls: "green" };
    if (rate >= s.max) return { label: t("Premium"), cls: "amber" };
    return { label: t("Around average"), cls: "sky" };
  }
  const posWkday = position(agentProfile.rateWeekday, wkdayStats);
  const posWkend = position(agentProfile.rateWeekend, wkendStats);

  const serviceCities = agentProfile.serviceCities ?? [];
  function toggleCity(city: string) {
    const next = serviceCities.includes(city) ? serviceCities.filter((c) => c !== city) : [...serviceCities, city];
    setAgentProfile({ ...agentProfile, serviceCities: next });
  }

  const languages = agentProfile.languages ?? [];
  function toggleLanguage(lang: string) {
    const next = languages.includes(lang) ? languages.filter((l) => l !== lang) : [...languages, lang];
    setAgentProfile({ ...agentProfile, languages: next });
  }

  const sched = agentProfile.daySchedule ?? {};
  function setSched(next: Record<string, { start: string; end: string }[]>) {
    setAgentProfile({ ...agentProfile, daySchedule: next });
  }
  function toggleDay(d: string) {
    const next = { ...sched };
    if (next[d] && next[d].length) delete next[d];
    else next[d] = [{ start: "09:00", end: "17:00" }];
    setSched(next);
  }
  function setDaySlot(d: string, i: number, key: "start" | "end", v: string) {
    const slots = (sched[d] ?? []).map((s, k) => {
      if (k !== i) return s;
      const next = { ...s, [key]: v };
      if (key === "start" && next.end <= v) {
        const [h, m] = v.split(":").map(Number);
        const t = h * 60 + m + 30;
        next.end = `${String(Math.min(23, Math.floor(t / 60))).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
      }
      return next;
    });
    setSched({ ...sched, [d]: slots });
  }
  function addDaySlot(d: string) {
    const slots = sched[d] ?? [];
    const last = slots[slots.length - 1];
    setSched({ ...sched, [d]: [...slots, { start: last?.end || "14:00", end: "18:00" }] });
  }
  function removeDaySlot(d: string, i: number) {
    setSched({ ...sched, [d]: (sched[d] ?? []).filter((_, k) => k !== i) });
  }

  const orderRef = (b: Booking) => `#${b.id.slice(0, 8).toUpperCase()}`;
  const history = [...bookings].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  const historyBadge = (b: Booking) =>
    b.refund?.status === "approved" ? <span className="badge">{t("Refunded")}</span>
    : b.status === "completed" ? <span className="badge green">{t("Completed")}</span>
    : b.status === "cancelled" ? <span className="badge">{t("Cancelled")}</span>
    : b.status === "declined" ? <span className="badge">{t("Declined")}</span>
    : b.status === "awaiting" ? <span className="badge amber">{t("Awaiting confirmation")}</span>
    : <span className="badge">{t("Confirmed")}</span>;
  async function copyOrderRef(b: Booking) {
    try { await navigator.clipboard.writeText(orderRef(b)); setCopiedRef(true); setTimeout(() => setCopiedRef(false), 1500); } catch { /* clipboard blocked */ }
  }
  const closeHistory = () => { setShowHistory(false); setHistorySel(null); setCopiedRef(false); setHistFilter("all"); setHistDay(""); };
  const histMatch = (b: Booking) =>
    histFilter === "all" ? true
    : histFilter === "approved" ? (b.status === "confirmed" || b.status === "upcoming")
    : histFilter === "refunded" ? b.refund?.status === "approved"
    : b.status === histFilter;
  const historyShown = history.filter((b) => histMatch(b) && (!histDay || b.date === histDay));
  const HIST_FILTERS = [
    ["all", "All"], ["approved", "Approved"], ["awaiting", "Awaiting"], ["completed", "Completed"],
    ["declined", "Declined"], ["cancelled", "Cancelled"], ["refunded", "Refunded"],
  ] as const;

  const disputes = bookings.filter((b) => b.refund);
  const disputesActionNeeded = disputes.filter((b) => b.refund!.status === "pending" && !b.refund!.agentResponse).length;

  const channelsOf = (addrId: string) => [...new Set(connectedListings
    .filter((l) => l.addressId === addrId && l.beds24PropertyId).map((l) => platformName(l.platform)))];

  // On the cleaner side the cleaner section leads; customers see theirs first.
  const customerSection = (
    <>
      {/* MY PROPERTIES — opened from the first row of the general group */}
      {showProps && (
      <div className="modal__backdrop" onClick={() => { setShowProps(false); setPropMenu(null); }}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
      <div className="between" style={{ marginBottom: 14 }}>
        <b style={{ fontSize: 16 }}>{t("My properties")}</b>
        <div className="row" style={{ gap: 8 }}>
          <button className="acct-h__add" onClick={() => setAddChoice(true)}><Plus size={15} strokeWidth={2.6} /> {t("Add")}</button>
          <button className="iconbtn" onClick={() => { setShowProps(false); setPropMenu(null); }} aria-label={t("Close")}><X size={16} /></button>
        </div>
      </div>

      {addresses.length === 0 && (
        <button className="propempty" onClick={() => setAddChoice(true)}>
          <span className="propempty__ic"><Plus size={18} strokeWidth={2.4} /></span>
          <span className="acct-launch__txt">
            <span>{t("Add your first property")}</span>
            <span className="acct-launch__sub">{t("Save it once, then book a clean in two taps.")}</span>
          </span>
        </button>
      )}

      {addresses.map((a) => {
        const channels = channelsOf(a.id);
        const facts = [
          a.propertyType === "house" ? t("House") : t("Apartment"),
          a.bedrooms ? t("{n} bed", { n: a.bedrooms }) : null,
          a.bathrooms ? t("{n} bath", { n: a.bathrooms }) : null,
        ].filter(Boolean).join(" · ");
        return (
        <div key={a.id} className="propcard">
          <div className="propcard__top">
            {/* tint the house icon (sky) whenever the property is shared; a small
                count badge on the icon corner shows how many co-workers have access */}
            <span className={"propcard__ic" + (a.isShared || (a.memberCount ?? 0) > 0 ? " propcard__ic--shared" : "")}
              title={a.isShared ? t("Shared with you by a partner") : ((a.memberCount ?? 0) > 0 ? tn(a.memberCount ?? 0, "Shared with {n} person", "Shared with {n} people") : undefined)}>
              {a.propertyType === "house"
                ? <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 11 12 4l8 7" /><path d="M6 10v9h12v-9" /><path d="M10 19v-5h4v5" /></svg>
                : <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="3" width="12" height="18" rx="1.5" /><path d="M9.5 7h1M13.5 7h1M9.5 11h1M13.5 11h1M9.5 15h1M13.5 15h1" /></svg>}
              {(a.memberCount ?? 0) > 0 && (
                <span className="propcard__count">
                  <svg viewBox="0 0 24 24" width="9" height="9" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 20c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5Z" /></svg>
                  {a.memberCount}
                </span>
              )}
            </span>
            <div className="grow" style={{ minWidth: 0 }}>
              <b style={{ fontSize: 14 }}>{a.nickname}</b>
              {a.nickname !== a.address && (
                <div className="tiny muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.address}</div>
              )}
              <div className="propcard__meta">
                <span>{facts}</span>
                {channels.length > 0 && (
                  <button className="propcard__sync" onClick={() => setShowListings(true)}>
                    <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
                    {channels.join(", ")}
                  </button>
                )}
              </div>
            </div>
            <button className="iconbtn" aria-label={t("Actions for {name}", { name: a.nickname })} aria-expanded={propMenu === a.id}
              onClick={() => setPropMenu(propMenu === a.id ? null : a.id)}>
              <MoreHorizontal size={18} />
            </button>
          </div>
          {propMenu === a.id && (
            <div className="propactions">
              {!a.isShared && (
                <button className="propactions__btn" onClick={() => { setPropMenu(null); setShareCopied(false); setShareProp(a); }}>
                  <Share2 size={15} /> {t("Share")}
                </button>
              )}
              <button className="propactions__btn" onClick={() => { setPropMenu(null); setPropSheet({ editing: a }); }}>
                <Pencil size={15} /> {t("Edit")}
              </button>
              {channels.length > 0 ? (
                <button className="propactions__btn" onClick={() => { setPropMenu(null); setShowListings(true); }}>
                  <Globe size={15} /> {t("Booking sites")}
                </button>
              ) : (
                <button className="propactions__btn propactions__btn--danger" onClick={() => { setPropMenu(null); setRemoveProp(a); }}>
                  <Trash2 size={15} /> {a.isShared ? t("Leave") : t("Remove")}
                </button>
              )}
            </div>
          )}

          {/* Access list — owner only. Each partner can be removed (revoke). */}
          {!a.isShared && (a.members?.length ?? 0) > 0 && (
            <div className="propmembers">
              <div className="propmembers__label">{t("People with access")}</div>
              {a.members!.map((m) => (
                <div key={m.userId} className="propmember">
                  <span className="propmember__avatar">{(m.name || "P").trim().charAt(0).toUpperCase()}</span>
                  <span className="propmember__name">{m.name}</span>
                  <button className="propmember__remove"
                    disabled={revokingUid === m.userId}
                    onClick={() => setConfirmRevoke({ addressId: a.id, userId: m.userId, name: m.name })}>
                    {revokingUid === m.userId ? t("Removing…") : t("Remove")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        );
      })}
      </div>
      </div>
      )}

      {/* ADD CHOICE — small centered popup: link accounts (auto) or add manually */}
      {addChoice && (
        <div className="modal__backdrop center" onClick={() => setAddChoice(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{t("Add a property")}</b>
              <button className="iconbtn" onClick={() => setAddChoice(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="addchoice">
              {isAdmin && <button className="addchoice__opt" onClick={() => { setAddChoice(false); setConnectNew(true); }}>
                <span className="addchoice__ic addchoice__ic--brand">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
                </span>
                <span className="addchoice__t">{t("Connect accounts")}</span>
                <span className="addchoice__s">{t("Import from Airbnb & more")}</span>
              </button>}
              <button className="addchoice__opt" onClick={() => { setAddChoice(false); setPropSheet({ editing: null }); }}>
                <span className="addchoice__ic">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                </span>
                <span className="addchoice__t">{t("Add manually")}</span>
                <span className="addchoice__s">{t("Enter property details")}</span>
              </button>
            </div>
            <button className="btn secondary sm" style={{ marginTop: 12, width: "100%" }}
              onClick={() => { setAddChoice(false); setJoinErr(null); setJoinOpen(true); }}>
              <Share2 size={14} style={{ verticalAlign: "-2px" }} /> {t("Have an invite code? Join a shared property")}
            </button>
          </div>
        </div>
      )}

      {/* JOIN SHARED — paste a partner's invite code or link */}
      {joinOpen && (
        <div className="modal__backdrop center" onClick={() => !joinBusy && setJoinOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{t("Join a shared property")}</b>
              <button className="iconbtn" onClick={() => setJoinOpen(false)} aria-label={t("Close")} disabled={joinBusy}><X size={16} /></button>
            </div>
            <input className="input" placeholder={t("Invite code or link")} value={joinCode} autoFocus
              onChange={(e) => { setJoinCode(e.target.value); setJoinErr(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") void doJoin(); }} />
            {joinErr && <div className="note amber" style={{ marginTop: 8 }}>{joinErr}</div>}
            <div style={{ height: 12 }} />
            <button className="btn" disabled={joinBusy || !joinCode.trim()} onClick={() => void doJoin()}>
              {joinBusy ? t("Joining…") : t("Join")}
            </button>
          </div>
        </div>
      )}

      {/* CONNECT ACCOUNTS (no property yet) — reuses the multi-platform view */}
      {connectNew && isAdmin && (
        <ConnectChannelSheet
          property={{ id: "new", nickname: t("your listings"), address: "", propertyType: "apartment", bedrooms: 1, bathrooms: 1, kitchens: 1, commonRooms: 1 } as PropertyAddress}
          onClose={() => setConnectNew(false)}
          onConnected={() => { setConnectNew(false); setShowListings(true); }}
        />
      )}

      {/* MY PROPERTIES — full-screen sub-view: all properties + channel logos */}
      {showListings && (
        <Listings
          onClose={() => setShowListings(false)}
          onRemove={(a) => setRemoveProp(a)}
          onShare={(a) => doShare(a)}
        />
      )}

      {showReviews && (() => {
        const myReviews = myUid ? reviewsFor(myUid) : [];
        const count = myReviews.length;
        const avg = count ? myReviews.reduce((s, r) => s + (r.rating || 0), 0) / count : 0;
        return (
          <div className="modal__backdrop" onClick={() => setShowReviews(false)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="between" style={{ marginBottom: 14 }}>
                <b style={{ fontSize: 16 }}>{t("Your reviews")}</b>
                <button className="iconbtn" onClick={() => setShowReviews(false)} aria-label={t("Close")}><X size={16} /></button>
              </div>
              <div className="row between" style={{ alignItems: "center", marginBottom: 14 }}>
                <span className="ratesum">
                  <span className="ratesum__stars">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} size={16} fill={n <= Math.round(avg) ? "currentColor" : "none"} />
                    ))}
                  </span>
                  <b className="ratesum__avg" style={{ fontSize: 16 }}>{avg.toFixed(1)}</b>
                </span>
                <span className="tiny muted">{tn(count, "{n} review", "{n} reviews")}</span>
              </div>
              {count === 0 && (
                <div className="emptyjobs">
                  <Mascot mood="wave" size={72} style={{ marginBottom: 10 }} />
                  <b style={{ fontSize: 15 }}>{t("No reviews yet")}</b>
                  <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("Complete cleanings and your customer ratings will appear here.")}</p>
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {myReviews.map((r) => (
                  <div key={r.id} className="reviewcard">
                    <div className="reviewcard__head">
                      <span className="reviewcard__avatar">{(r.author || "C").trim().charAt(0).toUpperCase()}</span>
                      <div className="reviewcard__id">
                        <b className="reviewcard__name">{r.author}</b>
                        <span className="reviewcard__date">{fmtDate(r.date, true)}</span>
                      </div>
                      <span className="reviewcard__stars">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star key={n} size={13} fill={n <= (r.rating || 0) ? "currentColor" : "none"} />
                        ))}
                      </span>
                    </div>
                    {r.text && <p className="reviewcard__text">{r.text}</p>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}


      {propSheet && <PropertySheet editing={propSheet.editing} onClose={() => setPropSheet(null)} />}

      {/* CONNECT A CHANNEL — link Airbnb / Booking.com to a property. Behind the
          scenes this syncs the calendar + registers the property with the channel
          manager and starts billing. */}
      {connectProp && (
        <ConnectChannelSheet
          property={connectProp}
          onClose={() => setConnectProp(null)}
          onConnected={() => { setConnectProp(null); setShowListings(true); }}
        />
      )}

      {/* SHARE A PROPERTY — send a co-worker an invite link. They open it, sign
          in, and the property is auto-added to their profile (see Login ?join). */}
      {shareProp && (
        <div className="modal__backdrop" onClick={() => setShareProp(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 8 }}>
              <b style={{ fontSize: 18 }}>{t("Share this property")}</b>
              <button className="iconbtn" onClick={() => setShareProp(null)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <p className="sub" style={{ marginTop: 0 }}>
              {t("Give a co-worker access to")} <b>{shareProp.nickname}</b>. {t("They'll be able to see and edit its calendar, cleaning schedule and bookings. Anyone opening the link and signing in gets access automatically.")}
            </p>
            {(shareProp.memberCount ?? 0) > 0 && (
              <div className="tiny muted" style={{ marginBottom: 10 }}>
                {tn(shareProp.memberCount ?? 0, "{n} person has access.", "{n} people have access.")}
              </div>
            )}
            <div className="label">{t("Invite link")}</div>
            <input className="input" readOnly value={shareProp.shareCode ? shareLink(shareProp.shareCode) : ""} onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 12 }} />
            <div style={{ height: 12 }} />
            <button className="btn" onClick={() => doShare(shareProp)}>
              {shareCopied ? t("Link copied") : (typeof navigator !== "undefined" && "share" in navigator ? t("Share via message, email…") : t("Copy invite link"))}
            </button>
          </div>
        </div>
      )}

      {removeProp?.isShared && (
        <div className="modal__backdrop" onClick={() => setRemoveProp(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ textAlign: "center", marginBottom: 6 }}><b style={{ fontSize: 18 }}>{t("Leave property?")}</b></div>
            <p className="sub" style={{ textAlign: "center" }}>{t("You'll lose access to")} <b>{removeProp.nickname}</b>. {t("The owner's bookings aren't affected, and they can invite you again.")}</p>
            <div style={{ height: 12 }} />
            <button className="btn danger" onClick={() => { deleteAddress(removeProp.id); setRemoveProp(null); }}>{t("Leave property")}</button>
            <div style={{ height: 8 }} />
            <button className="btn secondary" onClick={() => setRemoveProp(null)}>{t("Stay")}</button>
          </div>
        </div>
      )}
      {removeProp && !removeProp.isShared && (() => {
        const affected = bookings.filter(
          (b) => b.addressNickname === removeProp.nickname && b.status !== "completed" && b.status !== "cancelled" && b.status !== "declined"
        ).length;
        return (
          <div className="modal__backdrop" onClick={() => setRemoveProp(null)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div style={{ textAlign: "center", marginBottom: 6 }}><b style={{ fontSize: 18 }}>{t("Remove property?")}</b></div>
              <p className="sub" style={{ textAlign: "center" }}>{t("Remove")} <b>{removeProp.nickname}</b> {t("from your saved properties? This can't be undone.")}</p>
              {affected > 0 && (
                <div className="note amber" style={{ marginTop: 4 }}>
                  {t("This property has")} <b>{tn(affected, "{n} active booking", "{n} active bookings")}</b> {t("(including any recurring schedule). Removing it will")} <b>{t("cancel them all")}</b> {t("and clear them from your calendar.")}
                </div>
              )}
              <div style={{ height: 12 }} />
              <button className="btn danger" onClick={() => { deleteAddress(removeProp.id); setRemoveProp(null); }}>
                {affected > 0 ? tn(affected, "Remove & cancel {n} booking", "Remove & cancel {n} bookings") : t("Remove property")}
              </button>
              <div style={{ height: 8 }} />
              <button className="btn secondary" onClick={() => setRemoveProp(null)}>{t("Keep")}</button>
            </div>
          </div>
        );
      })()}

      {/* CONFIRM REVOKE — owner removing a partner's access */}
      {confirmRevoke && (
        <div className="modal__backdrop center" onClick={() => { setConfirmRevoke(null); setRevokeErr(null); }}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ textAlign: "center", marginBottom: 6 }}><b style={{ fontSize: 18 }}>{t("Remove access?")}</b></div>
            <p className="sub" style={{ textAlign: "center" }}>
              <b>{confirmRevoke.name}</b> {t("will lose access to this property and its cleaning schedule. You can re-share the invite link anytime.")}
            </p>
            {revokeErr && <div role="alert" style={{ textAlign: "center", marginTop: 8, color: "var(--red)", fontSize: 14, fontWeight: 600 }}>{revokeErr}</div>}
            <div style={{ height: 12 }} />
            <button className="btn danger"
              disabled={revokingUid === confirmRevoke.userId}
              onClick={async () => {
                const target = confirmRevoke;
                setRevokingUid(target.userId);
                const res = await revokePropertyMember(target.addressId, target.userId);
                setRevokingUid(null);
                if (res.error) { setRevokeErr(res.error); return; }
                setRevokeErr(null);
                setConfirmRevoke(null);
              }}>
              {revokingUid === confirmRevoke.userId ? t("Removing…") : t("Remove {name}", { name: confirmRevoke.name })}
            </button>
            <div style={{ height: 8 }} />
            <button className="btn secondary" onClick={() => { setConfirmRevoke(null); setRevokeErr(null); }}>{t("Cancel")}</button>
          </div>
        </div>
      )}

      {showHistory && (
        <div className="modal__backdrop" onClick={closeHistory}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              {historySel
                ? <button className="iconbtn" onClick={() => { setHistorySel(null); setCopiedRef(false); }} aria-label={t("Back")}><ChevronLeft size={16} /></button>
                : <b style={{ fontSize: 16 }}>{t("Booking history")}</b>}
              <button className="iconbtn" onClick={closeHistory} aria-label={t("Close")}><X size={16} /></button>
            </div>
            {historySel ? (() => {
              const b = historySel;
              const card = monetisationEnabled() && b.cardId ? cards.find((c) => c.id === b.cardId) : undefined;
              const r = b.refund;
              return (
                <>
                  <div className="card row between">
                    <div>
                      <div className="tiny muted">{t("Order")}</div>
                      <b style={{ fontFamily: "monospace", fontSize: 16 }}>{orderRef(b)}</b>
                    </div>
                    <button className="iconbtn" onClick={() => copyOrderRef(b)} aria-label={t("Copy")}>
                      {copiedRef ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                  <div className="card" style={{ marginTop: 12 }}>
                    <div className="between"><span className="muted tiny">{t("Date")}</span><b>{fmtDate(b.date)} · {b.time}</b></div>
                    <div className="between" style={{ marginTop: 8 }}><span className="muted tiny">{t("Duration")}</span><b>{t("{n}h", { n: b.durationHours })}</b></div>
                    <div className="between" style={{ marginTop: 8 }}><span className="muted tiny">{t("Cleaner")}</span><b>{b.cleanerName}</b></div>
                    <div className="between" style={{ marginTop: 8 }}><span className="muted tiny">{t("Property")}</span><b>{b.addressNickname}</b></div>
                    <div className="between" style={{ marginTop: 8 }}><span className="muted tiny">{t("Status")}</span>{historyBadge(b)}</div>
                    <div className="divider" />
                    <div className="between"><b>{t("Total")}</b><span className="price">€{(b.total ?? 0).toFixed(2)}</span></div>
                    {card && <div className="between" style={{ marginTop: 8 }}><span className="muted tiny">{t("Card")}</span><b>{cardLabel(card)}</b></div>}
                  </div>
                  {r && (
                    <div className="card" style={{ marginTop: 12 }}>
                      <div className="between">
                        <b style={{ fontSize: 14 }}>{r.status === "approved" ? t("Refund approved") : r.status === "declined" ? t("Refund declined") : t("Refund under review")}</b>
                        <span className="tiny muted">{fmtDate(r.date)}</span>
                      </div>
                      {r.reason && <div className="tiny muted" style={{ marginTop: 4 }}>{t(r.reason)}</div>}
                    </div>
                  )}
                </>
              );
            })() : history.length === 0 ? (
              <div className="emptyjobs" style={{ paddingTop: 24 }}>
                <Mascot mood="wave" size={72} style={{ marginBottom: 10 }} />
                <b style={{ fontSize: 15 }}>{t("No bookings yet")}</b>
              </div>
            ) : (
              <>
                <div className="bhfilters">
                  {HIST_FILTERS.map(([k, label]) => (
                    <button key={k} className={`chip${histFilter === k ? " active" : ""}`} onClick={() => setHistFilter(k)}>{t(label)}</button>
                  ))}
                </div>
                <div className="row" style={{ gap: 8, marginBottom: 10 }}>
                  <input className="input" type="date" value={histDay} onChange={(e) => setHistDay(e.target.value)} aria-label={t("Filter by day")} style={{ flex: 1, padding: "8px 10px", fontSize: 13 }} />
                  {histDay && <button className="btn secondary sm" style={{ width: "auto" }} onClick={() => setHistDay("")}>{t("Any day")}</button>}
                </div>
                {historyShown.length === 0 ? (
                  <p className="sub" style={{ textAlign: "center", padding: "18px 0" }}>{t("No bookings match these filters")}</p>
                ) : historyShown.map((b) => (
                  <button key={b.id} className="bhrow" onClick={() => setHistorySel(b)}>
                    <div className="bhrow__main">
                      <b>{b.addressNickname}</b>
                      <div className="tiny muted">{fmtDate(b.date)} · {b.time} · <span style={{ fontFamily: "monospace" }}>{orderRef(b)}</span></div>
                    </div>
                    {historyBadge(b)}
                    <span className="bhrow__amt">€{(b.total ?? 0).toFixed(2)}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {showExp && (
        <div className="modal__backdrop" onClick={() => setShowExp(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 4 }}>
              <b style={{ fontSize: 16 }}>{t("Expense statements")}</b>
              <button className="iconbtn" onClick={() => setShowExp(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="card row between" style={{ marginBottom: 14 }}>
              <div>
                <div className="earnmonth__name">{t("This month")}</div>
                <div className="earnmonth__total" style={{ marginTop: 2 }}>€{spentThisMonth.toFixed(0)}</div>
                <div className="tiny muted">{tn(spentCount, "{n} cleaning", "{n} cleanings")}</div>
              </div>
              <button className="dl" disabled={dlBusy === "cur"} onClick={() => downloadExpenses("cur", { kind: "current" })}>{dlBusy === "cur" ? "…" : t("PDF")}</button>
            </div>
            {dlErr && <div className="loginerr" style={{ marginBottom: 12 }}>{dlErr}</div>}
            <div className="label" style={{ marginTop: 0 }}>{t("Monthly statement")}</div>
            <div className="card">
              <div className="row" style={{ gap: 8 }}>
                <Dropdown value={MONTH_LABELS[MONTHS.indexOf(expMonth)] ?? expMonth} options={MONTH_LABELS}
                  onChange={(v) => setExpMonth(MONTHS[MONTH_LABELS.indexOf(v)] ?? v)} />
                <div style={{ width: 110 }}><Dropdown value={expYear} options={YEARS} onChange={setExpYear} /></div>
              </div>
              <button className="btn" style={{ marginTop: 12 }} disabled={dlBusy === "mon"}
                onClick={() => downloadExpenses("mon", { kind: "month", month: monthNumber(expMonth), year: Number(expYear) })}>
                {dlBusy === "mon" ? t("Preparing…") : t("Download")}
              </button>
            </div>
            <div className="label">{t("Yearly statement")}</div>
            <div className="card">
              <p className="sub" style={{ marginTop: 0 }}>{t("Full-year expense summary.")}</p>
              <Dropdown value={expYearAnnual} options={YEARS} onChange={setExpYearAnnual} />
              <button className="btn" style={{ marginTop: 12 }} disabled={dlBusy === "yr"}
                onClick={() => downloadExpenses("yr", { kind: "year", year: Number(expYearAnnual) })}>
                {dlBusy === "yr" ? t("Preparing…") : t("Download")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  const setupSteps = [
    agentProfile.rateWeekday > 0 && agentProfile.rateWeekend > 0
      && Object.values(sched).some((s) => s && s.length) && serviceCities.length > 0,
    !!agentProfile.payoutType,
    !!taxDetails,
    verified,
  ];
  const setupDone = setupSteps.filter(Boolean).length;

  const cleanerSection = (
    <>
      {/* ===================== CLEANER (only when activated) ===================== */}
      {agentActivated && (
        <>
          <div className="acct-sec acct-sec--agent acct-sec--row">
            <span>{t("Cleaner")}</span>
            {setupDone < setupSteps.length && (
              <span className="setupprog" aria-label={t("{done} of {total} set up", { done: setupDone, total: setupSteps.length })}>
                <span className="setupprog__bar"><i style={{ width: `${(setupDone / setupSteps.length) * 100}%` }} /></span>
                <span className="setupprog__t">{t("{done}/{total} set up", { done: setupDone, total: setupSteps.length })}</span>
              </span>
            )}
          </div>

          <div className="card setgroup">
          {/* RATING — a button opening the full reviews view. Shows stars, the
              average and the review count; details live in the sub-view. */}
          {(() => {
            const myReviews = myUid ? reviewsFor(myUid) : [];
            const count = myReviews.length;
            const avg = count ? myReviews.reduce((s, r) => s + (r.rating || 0), 0) / count : 0;
            return (
              <div className="setrow setrow--tap" role="button" onClick={() => setShowReviews(true)}>
                <div className="setrow__main">
                  <span className="setrow__ic setrow__ic--agent"><Star size={17} /></span>
                  <span className="setrow__label">{t("Rating")}</span>
                </div>
                <span className="ratesum">
                  {count > 0 ? (
                    <>
                      <span className="ratesum__stars">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star key={n} size={15} fill={n <= Math.round(avg) ? "currentColor" : "none"} />
                        ))}
                      </span>
                      <b className="ratesum__avg">{avg.toFixed(1)}</b>
                      <span className="tiny muted">({count})</span>
                    </>
                  ) : (
                    <span className="tiny muted">{t("No reviews yet")}</span>
                  )}
                </span>
              </div>
            );
          })()}

            <div className="setrow setrow--tap" onClick={() => setShowRates(true)}>
              <div className="setrow__main">
                <span className="setrow__ic setrow__ic--agent"><CalendarClock size={17} /></span>
                <span className="setrow__label">{t("Rates & availability")}</span>
              </div>
              {(() => {
                const rateSet = agentProfile.rateWeekday > 0 && agentProfile.rateWeekend > 0;
                const schedSet = Object.values(sched).some((s) => s && s.length);
                const citySet = serviceCities.length > 0;
                return rateSet && schedSet && citySet
                  ? <DoneTick label={t("Rates & availability set")} />
                  : <span className="statuspill statuspill--warn">{t("Set up")}</span>;
              })()}
            </div>
            <div className="setrow setrow--tap" onClick={() => setShowPayments(true)}>
              <div className="setrow__main">
                <span className="setrow__ic setrow__ic--agent"><Wallet size={17} /></span>
                <span className="setrow__label">{t("Payments")}</span>
              </div>
              {(() => {
                if (!agentProfile.payoutType) return <span className="statuspill statuspill--warn">{t("Add payout")}</span>;
                if (agentProfile.payoutType === "card") {
                  const st = cardExpiryStatus(agentProfile.payoutExpiry);
                  if (st === "expired") return <span className="statuspill statuspill--warn">{t("Card expired")}</span>;
                  if (st === "soon") return <span className="statuspill statuspill--warn">{t("Expires {date}", { date: agentProfile.payoutExpiry ?? "" })}</span>;
                  return <DoneTick label={t("Payout method set")} />;
                }
                return <DoneTick label={t("Payout method set")} />;
              })()}
            </div>
            {/* TAX DETAILS (DAC7) */}
            <div className="setrow setrow--tap" onClick={openTax}>
              <div className="setrow__main">
                <span className="setrow__ic setrow__ic--agent"><FileText size={17} /></span>
                <span className="setrow__label">{t("Tax details")}</span>
              </div>
              {taxDetails
                ? <DoneTick label={t("Tax details added")} />
                : <span className="statuspill statuspill--warn">{taxHold ? t("Payouts on hold") : t("Add")}</span>}
            </div>
            <div className="setrow setrow--tap" onClick={() => setShowDisputes(true)}>
              <div className="setrow__main">
                <span className="setrow__ic setrow__ic--agent"><Scale size={17} /></span>
                <span className="setrow__label">{t("Disputes")}</span>
              </div>
              {disputesActionNeeded > 0
                ? <span className="statuspill statuspill--warn">{t("{n} to review", { n: disputesActionNeeded })}</span>
                : <DoneTick label={t("No pending disputes")} />}
            </div>
            <div className="setrow setrow--tap" onClick={() => setShowVerify(true)}>
              <div className="setrow__main">
                <span className="setrow__ic setrow__ic--agent"><ShieldCheck size={17} /></span>
                <span className="setrow__label">{t("Identity verification")}</span>
              </div>
              {verified
                ? <DoneTick label={t("Identity verified")} />
                : verifyStatus === "submitted"
                  ? <span className="statuspill statuspill--warn">{t("Under review")}</span>
                  : <span className="statuspill statuspill--warn">{t("Verify")}</span>}
            </div>
          </div>

          {/* Warn the agent when their profile is incomplete. To appear in
              customer search they need ALL of: rates, a service city, a work
              schedule, a payout method, AND a verified identity (this mirrors
              the server-side public_agents gate). */}
          {(() => {
            const rateSet = agentProfile.rateWeekday > 0 && agentProfile.rateWeekend > 0;
            const schedSet = Object.values(sched).some((s) => s && s.length);
            const citySet = serviceCities.length > 0;
            const payoutSet = !!agentProfile.payoutType;
            const idVerified = verified;
            if (rateSet && schedSet && citySet && payoutSet && idVerified) return null;
            const missing = [
              !rateSet && t("your rates"),
              !citySet && t("at least one city you work in"),
              !schedSet && t("a work schedule"),
              !payoutSet && t("a payout method (Payments)"),
              !idVerified && t("identity verification"),
            ].filter(Boolean);
            return (
              <div className="note amber" style={{ marginTop: 8 }}>
                {t("You won't appear to customers yet. To be listed and bookable, add {items}.", { items: missing.join(", ") })}
              </div>
            );
          })()}
        </>
      )}
    </>
  );

  // A company's logo is its face across the app.
  const bizLogo = !agentActivated && !isStaff ? company?.logoUrl : undefined;
  return (
    <div className="pad">
      {/* ===================== PROFILE ===================== */}
      <div className="acct-hero">
        <input ref={photoInput} type="file" accept="image/*" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadPhoto(f); e.target.value = ""; }} />
        <button type="button" className="acct-hero__av"
          onClick={() => (bizLogo ? setCompanyOpen(true) : photoInput.current?.click())}
          title={bizLogo ? t("Change logo") : t("Change photo")} aria-label={bizLogo ? t("Change logo") : t("Change photo")}>
          {bizLogo || agentProfile.photoUrl
            ? <img src={bizLogo || agentProfile.photoUrl} alt={t("Profile")} />
            : (agentProfile.displayName || userName || userEmail || "U").trim().charAt(0).toUpperCase()}
          <span className="acct-hero__cam"><Camera size={13} strokeWidth={2.4} /></span>
        </button>
        <div className="acct-hero__name">{(bizLogo && company?.displayName) || agentProfile.displayName || userName || t("Your account")}</div>
        {userEmail && <div className="acct-hero__email">{userEmail}</div>}
        <div className="acct-hero__chips">
          {accountNo && <span className="acct-hero__chip">{t("Member #{n}", { n: accountNo })}</span>}
          <button type="button" className="acct-hero__edit" onClick={() => setEditProfile(true)}>
            <Pencil size={13} strokeWidth={2.4} /> {t("Edit profile")}
          </button>
        </div>
      </div>

      {todoPhone > 0 && (
        <div className="phonebanner" onClick={() => setEditProfile(true)}>
          <span className="phonebanner__ic">!</span>
          <span className="phonebanner__t">
            <b>{userPhone.trim() ? t("Check your phone number") : t("Add your phone number")}</b>
            <span>{t("Cleaners need it to reach you on the day of the cleaning.")}</span>
          </span>
          <button type="button" className="phonebanner__btn">{userPhone.trim() ? t("Edit") : t("Add")}</button>
        </div>
      )}

      {editProfile && (
        <DetailsModal email={userEmail} phone={userPhone} business={businessCustomer} onSaveBusiness={setBusinessCustomer}
          onClose={() => setEditProfile(false)} onSavePhone={setUserPhone} onChangePassword={changePassword} />
      )}


      {companyOpen && <RegisterCompany onClose={() => setCompanyOpen(false)} />}
      {showTeamStmt && <TeamStatement onClose={() => setShowTeamStmt(false)} />}

      {isStaff ? <>
        <StaffSection />
        <div className="card setgroup acct-grp">
          <div className="setrow setrow--tap" onClick={() => setShowVerify(true)}>
            <div className="setrow__main">
              <span className="setrow__ic setrow__ic--agent"><ShieldCheck size={17} /></span>
              <span className="setrow__label">{t("Identity verification")}</span>
            </div>
            {verification?.status === "rejected"
              ? <span className="statuspill statuspill--warn">{t("Blocked")}</span>
              : verified
                ? <DoneTick label={t("Identity verified")} />
                : verifyStatus === "submitted"
                  ? <span className="statuspill">{t("Sent")}</span>
                  : <span className="statuspill">{t("Add ID")}</span>}
          </div>
        </div>
        {verification?.status === "rejected" && (
          <div className="note amber" style={{ marginTop: 8 }}>
            {t("Your ID check didn't pass, so you can't take bookings. Send a clear photo of your ID or contact support.")}
          </div>
        )}
      </> : role === "agent" ? <>{cleanerSection}{customerSection}</> : <>{customerSection}{cleanerSection}</>}

      {/* Pro lives in the profile box (My details → Plan). No separate section. */}

      <div className="card setgroup acct-grp" data-tour="account-menu">
        {/* COMPANY — business accounts only; personal accounts never get one */}
        {(company || businessCustomer) && !agentActivated && !isStaff && (
          <div className="setrow setrow--tap" onClick={() => setCompanyOpen(true)}>
            <div className="setrow__main">
              <span className="setrow__ic"><Building2 size={17} /></span>
              {company ? (
                <div style={{ minWidth: 0 }}>
                  <div className="setrow__label">{company.displayName || t("Your company")}</div>
                  <div className="setrow__sub">
                    {company.status === "approved" ? t("Approved")
                      : company.status === "review" ? t("Under review")
                      : company.status === "changes_requested" ? t("Changes requested")
                      : company.status === "suspended" ? t("Suspended")
                      : t("Setup not finished")}
                  </div>
                </div>
              ) : (
                <span className="setrow__label">{businessCustomer ? t("Turn on your Business tab") : t("Register your cleaning company")}</span>
              )}
            </div>
            <span className="dayrow__chev"><ChevronRight size={16} /></span>
          </div>
        )}
        {!isStaff && (
        <div className="setrow setrow--tap" onClick={() => setShowProps(true)}>
          <div className="setrow__main">
            <span className="setrow__ic"><Home size={17} /></span>
            <span className="setrow__label">{t("My properties")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        )}
        {/* CARDS — hidden during the free launch; with cleaner mode on it merges into "Payments" */}
        {monetisationEnabled() && !agentActivated && !isStaff && (
          <div className="setrow setrow--tap" onClick={() => setShowPayments(true)}>
            <div className="setrow__main">
              <span className="setrow__ic"><CreditCard size={17} /></span>
              <span className="setrow__label">{t("Cards")}</span>
            </div>
            <span className="dayrow__chev"><ChevronRight size={16} /></span>
          </div>
        )}
        {companyUnlocked && company && !isStaff && (
        <div className="setrow setrow--tap" onClick={() => setShowTeamStmt(true)}>
          <div className="setrow__main">
            <span className="setrow__ic"><Wallet size={17} /></span>
            <div style={{ minWidth: 0 }}>
              <div className="setrow__label">{t("Team statement")}</div>
              <div className="setrow__sub">{t("Jobs your team completed and what you earned")}</div>
            </div>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        )}
        {!isStaff && role !== "business" && (
        <div className="setrow setrow--tap" onClick={() => setShowHistory(true)}>
          <div className="setrow__main">
            <span className="setrow__ic"><ClipboardList size={17} /></span>
            <span className="setrow__label">{t("Booking history")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        )}
        {/* EXPENSE STATEMENTS — only relevant once payments exist */}
        {monetisationEnabled() && !isStaff && (
          <div className="setrow setrow--tap" onClick={() => setShowExp(true)}>
            <div className="setrow__main">
              <span className="setrow__ic"><Receipt size={17} /></span>
              <span className="setrow__label">{t("Expense statements")}</span>
            </div>
            <span className="dayrow__chev"><ChevronRight size={16} /></span>
          </div>
        )}
        <div className="setrow setrow--tap" onClick={() => setShowNotifs(true)}>
          <div className="setrow__main">
            <span className="setrow__ic"><Bell size={17} /></span>
            <span className="setrow__label">{t("Notifications")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        <div className="setrow setrow--tap" onClick={() => setShowSettings(true)}>
          <div className="setrow__main">
            <span className="setrow__ic"><Settings size={17} /></span>
            <span className="setrow__label">{t("Settings")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        <div className="setrow setrow--tap" onClick={openSupport}>
          <div className="setrow__main">
            <span className="setrow__ic"><MessageCircle size={17} /></span>
            <span className="setrow__label">{t("Chat with support")}</span>
          </div>
          {supportUnread > 0 && <span className="setrow__badge">{supportUnread > 9 ? "9+" : supportUnread}</span>}
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
        {isAdmin && myUid && (
          <div className="setrow setrow--tap" onClick={toggleScreenLog}>
            <div className="setrow__main">
              <span className="setrow__ic"><Smartphone size={17} /></span>
              <span className="setrow__label">{t("Screen info")}</span>
            </div>
            <div className={"switch" + (screenLive ? " on" : "")}><div className="switch__dot" /></div>
          </div>
        )}
        <div className="setrow setrow--tap" onClick={() => setShowPrivacy(true)}>
          <div className="setrow__main">
            <span className="setrow__ic"><ShieldCheck size={17} /></span>
            <span className="setrow__label">{t("Privacy")}</span>
          </div>
          <span className="dayrow__chev"><ChevronRight size={16} /></span>
        </div>
      </div>

      <button type="button" className="signout" onClick={() => logout()}>
        <LogOut size={17} strokeWidth={2.4} /> {t("Sign out")}
      </button>

      {showNotifs && (
        <div className="modal__backdrop" onClick={() => setShowNotifs(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Notifications")}</b>
              <button className="iconbtn" onClick={() => setShowNotifs(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            {role !== "agent" && (() => {
              // Service alerts can't be switched off. Agents' job alerts are enforced by the push gate.
              const lockedLabel = company ? t("Business alerts — always on") : t("Booking alerts — always on");
              const lockedSub = t("Booking updates come by push and/or email while you have an active booking.");
              return (
                <div className="card setgroup" style={{ marginBottom: 12 }}>
                  <div className="setrow">
                    <div className="setrow__main">
                      <span className="setrow__ic"><Lock size={17} /></span>
                      <span className="setrow__label">{lockedLabel}<span className="sub" style={{ display: "block", fontSize: 12, fontWeight: 400 }}>{lockedSub}</span></span>
                    </div>
                    {pushEnabled
                      ? <span className="badge green" style={{ whiteSpace: "nowrap" }}>{t("On")}</span>
                      : <button className="btn sm" style={{ whiteSpace: "nowrap" }} disabled={pushBusy} onClick={() => togglePush()}>{pushBusy ? t("Turning on…") : t("Turn on")}</button>}
                  </div>
                </div>
              );
            })()}
            <div className="card setgroup">
              {role !== "agent" && (
              <div className="setrow setrow--tap" style={{ cursor: pushBusy ? "default" : "pointer", opacity: pushBusy ? 0.6 : 1 }}
                onClick={() => { if (!pushBusy) togglePush(); }}>
                <div className="setrow__main">
                  <span className="setrow__ic"><Bell size={17} /></span>
                  <span className="setrow__label">{pushBusy ? (pushEnabled ? t("Disabling…") : t("Enabling…")) : t("Push notifications on this device")}</span>
                </div>
                <div className={"switch" + (pushEnabled ? " on" : "")}><div className="switch__dot" /></div>
              </div>
              )}
              <div className="setrow setrow--head">
                <span />
                <div className="setrow__cols"><span>{t("Push")}</span><span>{t("Email")}</span></div>
              </div>
              <div className="setrow">
                <div className="setrow__main">
                  <span className="setrow__ic"><CalendarCheck size={17} /></span>
                  <span className="setrow__label">{t("Messages and other updates")}</span>
                </div>
                <div className="setrow__cols">
                  {role === "agent"
                    ? <div role="switch" aria-checked aria-disabled aria-label={t("Push")} className={"switch is-disabled" + (pushEnabled ? " on" : "")}><div className="switch__dot" /></div>
                    : <div role="switch" aria-checked={activityPush} aria-label={t("Push")} aria-disabled={!pushEnabled} className={"switch" + (activityPush && pushEnabled ? " on" : "") + (pushEnabled ? "" : " is-disabled")} onClick={() => pushEnabled && setActivityPush(!activityPush)}><div className="switch__dot" /></div>}
                  <div role="switch" aria-checked={emailNotifications} aria-label={t("Email")} className={"switch" + (emailNotifications ? " on" : "")} onClick={() => setEmailNotifications(!emailNotifications)}><div className="switch__dot" /></div>
                </div>
              </div>
              <div className="setrow">
                <div className="setrow__main">
                  <span className="setrow__ic"><Tag size={17} /></span>
                  <span className="setrow__label">{t("Offers and promotions")}</span>
                </div>
                <div className="setrow__cols">
                  <div role="switch" aria-checked={promoPush} aria-label={t("Push")} aria-disabled={!pushEnabled} className={"switch" + (promoPush && pushEnabled ? " on" : "") + (pushEnabled ? "" : " is-disabled")} onClick={() => pushEnabled && setPromoPush(!promoPush)}><div className="switch__dot" /></div>
                  <div role="switch" aria-checked={marketingOptIn} aria-label={t("Email")} className={"switch" + (marketingOptIn ? " on" : "")} onClick={() => setMarketingOptIn(!marketingOptIn)}><div className="switch__dot" /></div>
                </div>
              </div>
            </div>
            {pushErr && <div className="loginerr" style={{ marginTop: 8 }}>{pushErr}</div>}
            {typeof Notification !== "undefined" && Notification.permission === "denied" && (
              <div className="note amber" style={{ marginTop: 8 }}>
                {t("Notifications are blocked in your browser. Click the lock/site icon in the address bar → allow Notifications, then try again.")}
              </div>
            )}
            {(() => {
              // iOS only allows Web Push once the app is INSTALLED to the home screen
              // (not in a Safari tab). Tell the user instead of failing silently.
              const ua = navigator.userAgent || "";
              const isIOS = /iPhone|iPad|iPod/i.test(ua);
              const standalone = window.matchMedia?.("(display-mode: standalone)").matches
                || (navigator as unknown as { standalone?: boolean }).standalone === true;
              if (isIOS && !standalone) {
                return (
                  <div className="note amber" style={{ marginTop: 8 }}>
                    {t("On iPhone, notifications work only after you add the app to your Home Screen: tap")} <b>{t("Share")}</b> → <b>{t("Add to Home Screen")}</b>, {t("then open it from the icon and turn this on.")}
                  </div>
                );
              }
              return null;
            })()}
          </div>
        </div>
      )}
      {showSettings && (
        <div className="modal__backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Settings")}</b>
              <button className="iconbtn" onClick={() => setShowSettings(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="card setgroup">
              {(agentActivated || companyUnlocked) && (
                <div className="setrow">
                  <div className="setrow__main">
                    <span className="setrow__ic"><Smartphone size={17} /></span>
                    <span className="setrow__label">{t("Open on launch")}</span>
                  </div>
                  <div className="segmini">
                    {([
                      { v: "customer", t: t("Customer") },
                      agentActivated ? { v: "agent" as const, t: t("Cleaner") } : { v: "business" as const, t: t("Business") },
                    ] as const).map((o) => (
                      <button key={o.v} className={launchSide === o.v ? "active" : ""} onClick={() => setLaunchSide(o.v)}>{o.t}</button>
                    ))}
                  </div>
                </div>
              )}
              {agentActivated && (
                <div className="setrow setrow--tap" onClick={() => setShowOff(true)}>
                  <div className="setrow__main">
                    <span className="setrow__ic"><Sparkles size={17} /></span>
                    <span className="setrow__label">{t("Deactivate cleaner mode")}</span>
                  </div>
                  <span className="dayrow__chev"><ChevronRight size={16} /></span>
                </div>
              )}
              {bioAvail && (
                <div className="setrow setrow--tap" style={{ cursor: bioBusy ? "default" : "pointer", opacity: bioBusy ? 0.6 : 1 }}
                  onClick={() => { if (!bioBusy) toggleBio(); }}>
                  <div className="setrow__main">
                    <span className="setrow__ic"><ScanFace size={17} /></span>
                    <span className="setrow__label">{bioBusy ? t("Waiting for Face ID…") : biometricLabel()}</span>
                  </div>
                  <div className={"switch" + (bioOn ? " on" : "")}><div className="switch__dot" /></div>
                </div>
              )}
              <div className="setrow">
                <div className="setrow__main">
                  <span className="setrow__ic"><Palette size={17} /></span>
                  <span className="setrow__label">{t("Appearance")}</span>
                </div>
                <div className="segmini">
                  {THEME_OPTS.map((o) => (
                    <button key={o.v} className={themePref === o.v ? "active" : ""} onClick={() => setThemePref(o.v)}>{o.t}</button>
                  ))}
                </div>
              </div>
              <div className="setrow">
                <div className="setrow__main">
                  <span className="setrow__ic"><Globe size={17} /></span>
                  <span className="setrow__label">{t("Language")}</span>
                </div>
                <div className="segmini">
                  {LANG_OPTS.map((o) => (
                    <button key={o.v} className={lang === o.v ? "active" : ""} onClick={() => { if (o.v !== lang) setLanguage(o.v); }}>{o.t}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="label">{t("Feel")}</div>
            <div className="card setgroup">
              <div className="setrow setrow--tap" onClick={() => toggleFeel("sound")}>
                <div className="setrow__main">
                  <span className="setrow__ic"><Volume2 size={17} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="setrow__label">{t("Sounds")}</div>
                    <div className="setrow__sub">{t("Soft chime when a booking is confirmed or a cleaning is done")}</div>
                  </div>
                </div>
                <div role="switch" aria-checked={feelPrefs.sound} aria-label={t("Sounds")} className={"switch" + (feelPrefs.sound ? " on" : "")}><div className="switch__dot" /></div>
              </div>
              {canVibrate && (
                <div className="setrow setrow--tap" onClick={() => toggleFeel("vibrate")}>
                  <div className="setrow__main">
                    <span className="setrow__ic"><Vibrate size={17} /></span>
                    <div style={{ minWidth: 0 }}>
                      <div className="setrow__label">{t("Vibration")}</div>
                      <div className="setrow__sub">{t("Short buzz on important moments")}</div>
                    </div>
                  </div>
                  <div role="switch" aria-checked={feelPrefs.vibrate} aria-label={t("Vibration")} className={"switch" + (feelPrefs.vibrate ? " on" : "")}><div className="switch__dot" /></div>
                </div>
              )}
            </div>
            {bioErr && <div className="loginerr" style={{ marginTop: 8 }}>{bioErr}</div>}
          </div>
        </div>
      )}
      {showPrivacy && (
        <div className="modal__backdrop" onClick={() => setShowPrivacy(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Privacy")}</b>
              <button className="iconbtn" onClick={() => setShowPrivacy(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="card setgroup">
              <div className="setrow setrow--tap" onClick={() => setShowLegal(true)}>
                <div className="setrow__main">
                  <span className="setrow__ic"><Scale size={17} /></span>
                  <span className="setrow__label">{t("Legal & policies")}</span>
                </div>
                <span className="dayrow__chev"><ChevronRight size={16} /></span>
              </div>
              <div className="setrow setrow--tap" onClick={() => { setDeleteErr(""); setShowDelete(true); }}>
                <div className="setrow__main">
                  <span className="setrow__ic setrow__ic--red"><Trash2 size={17} /></span>
                  <span className="setrow__label" style={{ color: "var(--red)" }}>{t("Delete account")}</span>
                </div>
                <span className="dayrow__chev"><ChevronRight size={16} /></span>
              </div>
            </div>
          </div>
        </div>
      )}

      {showDelete && (
        <div className="modal__backdrop" onClick={() => !deleting && setShowDelete(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ textAlign: "center", marginBottom: 6 }}><b style={{ fontSize: 18 }}>{t("Delete account?")}</b></div>
            <p className="sub" style={{ textAlign: "center" }}>{t("Your profile, properties, cards and ID documents are removed and you can't sign in again. Booking, payment and tax records are kept as required by law. This can't be undone.")}</p>
            {company && !isStaff && <p className="sub" style={{ textAlign: "center" }}>{t("Your company is closed too. Remove your staff and cancel its upcoming jobs first.")}</p>}
            {deleteErr && <p className="sub" style={{ textAlign: "center", color: "var(--red)" }}>{deleteErr}</p>}
            <div style={{ height: 12 }} />
            <button className="btn danger" disabled={deleting} onClick={deleteMyAccount}>{deleting ? t("Deleting…") : t("Delete account")}</button>
            <div style={{ height: 8 }} />
            <button className="btn secondary" disabled={deleting} onClick={() => setShowDelete(false)}>{t("Cancel")}</button>
          </div>
        </div>
      )}

      {/* ===================== MODALS ===================== */}


      {showOff && (
        <div className="modal__backdrop" onClick={() => setShowOff(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ textAlign: "center", marginBottom: 6 }}><b style={{ fontSize: 18 }}>{t("Deactivate cleaner mode?")}</b></div>
            <p className="sub" style={{ textAlign: "center" }}>{t("You'll stop receiving jobs and return to the customer app.")} <b>{t("Any pending offers and accepted jobs will be cancelled.")}</b> {t("Your rate, schedule and reviews are kept, reactivate anytime.")}</p>
            <div style={{ height: 8 }} />
            <button className="btn danger" onClick={() => { deactivateAgent(); setShowOff(false); }}>{t("Deactivate")}</button>
            <div style={{ height: 8 }} />
            <button className="btn secondary" onClick={() => setShowOff(false)}>{t("Keep active")}</button>
          </div>
        </div>
      )}

      {/* earnings statements */}
      {/* rates & availability */}
      {showRates && (
        <div className="modal__backdrop" onClick={() => setShowRates(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Rates & availability")}</b>
              <button className="iconbtn" onClick={() => setShowRates(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>

            <div className="label" style={{ marginTop: 0 }}>{t("Your rate")}</div>
            <RateCard title={t("Weekday")} rate={agentProfile.rateWeekday} stats={wkdayStats} pos={posWkday}
              onChange={(r) => setAgentProfile({ ...agentProfile, rateWeekday: r })} />
            <RateCard title={t("Weekend")} rate={agentProfile.rateWeekend} stats={wkendStats} pos={posWkend}
              onChange={(r) => setAgentProfile({ ...agentProfile, rateWeekend: r })} />

            <div className="label" style={{ marginTop: 16 }}>{t("Cities you work in")}</div>
            <div className="citychips">
              {CY_CITIES.map((city) => (
                <button key={city} type="button"
                  className={"citychip" + (serviceCities.includes(city) ? " active" : "")}
                  onClick={() => toggleCity(city)}>
                  {t(city)}
                </button>
              ))}
            </div>
            {serviceCities.length === 0 && (
              <div className="note amber" style={{ marginTop: 8 }}>{t("Pick at least one city, or customers won't find you.")}</div>
            )}

            <div className="label" style={{ marginTop: 16 }}>{t("Languages you speak")}</div>
            <div className="citychips">
              {LANGUAGES.map((lang) => (
                <button key={lang} type="button"
                  className={"citychip" + (languages.includes(lang) ? " active" : "")}
                  onClick={() => toggleLanguage(lang)}>
                  {t(lang)}
                </button>
              ))}
            </div>

            <div className="label" style={{ marginTop: 16 }}>{t("Work schedule")}</div>
            <div className="card" style={{ padding: "2px 0" }}>
              {WEEKDAYS.map((d, idx) => {
                const on = !!(sched[d] && sched[d].length);
                const summary = on ? sched[d].map((s) => `${s.start}–${s.end}`).join(", ") : t("Day off");
                return (
                  <div key={d} className="dayrow" style={{ borderTop: idx ? "1px solid var(--border)" : "none" }}>
                    <div className={"switch sm" + (on ? " on" : "")} onClick={() => toggleDay(d)}><div className="switch__dot" /></div>
                    <span className="dayrow__name">{t(d)}</span>
                    <button className="dayrow__sum" disabled={!on} onClick={() => on && setEditDay(d)}>
                      <span className={on ? "" : "muted"}>{summary}</span>
                      {on && <span className="dayrow__chev"><ChevronRight size={16} /></span>}
                    </button>
                  </div>
                );
              })}
            </div>

            <div style={{ height: 14 }} />
            <button className="btn" onClick={() => setShowRates(false)}>{t("Done")}</button>
          </div>
        </div>
      )}

      {editDay && (
        <div className="modal__backdrop" onClick={() => setEditDay(null)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{t("{day} hours", { day: DAY_FULL[editDay] })}</b>
              <button className="iconbtn" onClick={() => setEditDay(null)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            {(sched[editDay] ?? []).map((s, i) => {
              const prevEnd = i > 0 ? (sched[editDay] ?? [])[i - 1].end : undefined;
              return (
                <div key={i} className="slotrow">
                  <div className="grow"><TimeSelect value={s.start} min={prevEnd} onChange={(v) => setDaySlot(editDay, i, "start", v)} /></div>
                  <span className="slotdash">–</span>
                  <div className="grow"><TimeSelect value={s.end} min={s.start} onChange={(v) => setDaySlot(editDay, i, "end", v)} /></div>
                  {(sched[editDay] ?? []).length > 1 && (
                    <button className="iconbtn" title={t("Remove")} onClick={() => removeDaySlot(editDay, i)}><X size={16} /></button>
                  )}
                </div>
              );
            })}
            <button className="addslot" onClick={() => addDaySlot(editDay)}><Plus size={14} style={{ verticalAlign: "-2px" }} /> {t("Add another time range")}</button>
            <div style={{ height: 14 }} />
            <button className="btn" onClick={() => setEditDay(null)}>{t("Done")}</button>
          </div>
        </div>
      )}

      {/* payments: "Cards" for customers; with cleaner mode on, cards + payout in one screen */}
      {showPayments && (() => {
        const showCards = monetisationEnabled();
        const sameCard = payoutCardOf(cards, agentProfile);
        const canShare = showCards && cards.length > 0;
        const payoutSt = agentProfile.payoutType === "card" ? cardExpiryStatus(agentProfile.payoutExpiry) : "none";
        return (
          <div className="modal__backdrop" onClick={() => setShowPayments(false)}>
            <div className="modal tall" onClick={(e) => e.stopPropagation()}>
              <div className="between" style={{ marginBottom: 14 }}>
                <b style={{ fontSize: 16 }}>{agentActivated ? t("Payments") : t("Cards")}</b>
                <button className="iconbtn" onClick={() => setShowPayments(false)} aria-label={t("Close")}><X size={16} /></button>
              </div>

              {showCards && (
                <>
                  {agentActivated && <div className="acct-sec">{t("You pay with")}</div>}
                  <div className="card setgroup">
                    {cards.map((c) => (
                      <div key={c.id} className="setrow">
                        <div className="setrow__main">
                          <BrandIcon brand={c.brand} />
                          <div style={{ minWidth: 0 }}>
                            <div className="setrow__label paycard__name">{cardLabel(c)}</div>
                            {cardExpiry(c) && <div className="setrow__sub">{cardExpiry(c)}</div>}
                          </div>
                        </div>
                        <button className="setrow__x" title={t("Remove")} aria-label={t("Remove")} onClick={() => deleteCard(c.id)}><X size={16} /></button>
                      </div>
                    ))}
                    <div className="setrow setrow--tap" onClick={() => setShowAddCard(true)}>
                      <div className="setrow__main">
                        <span className="setrow__ic"><Plus size={17} /></span>
                        <span className="setrow__label" style={{ color: "var(--indigo-ink)" }}>{t("Add card")}</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {showCards && company && !agentActivated && cards.length > 0 && (() => {
                const bizCard = companyPayoutCard(cards, company.payout);
                const name = company.displayName || t("Your company");
                return (
                  <>
                    <div className="acct-sec">{t("{name} payouts", { name })}</div>
                    <div className="card setgroup">
                      <div className="setrow setrow--tap"
                        onClick={() => {
                          if (bizCard) {
                            if (ibanValid(company.payout?.iban ?? "")) void saveCompany({ payout: { ...company.payout!, type: "bank" } });
                            else setCompanyOpen(true);
                          } else void saveCompany({ payout: cardAsCompanyPayout(cards[0], company.payout, company.legalName) });
                        }}>
                        <div className="setrow__main">
                          <span className="setrow__ic setrow__ic--agent"><Copy size={17} /></span>
                          <span className="setrow__label">{t("Same card I pay with")}</span>
                        </div>
                        <div className={"switch" + (bizCard ? " on" : "")}><div className="switch__dot" /></div>
                      </div>
                      {bizCard && cards.length > 1 && cards.map((c) => (
                        <div key={c.id} className="setrow setrow--tap"
                          onClick={() => void saveCompany({ payout: cardAsCompanyPayout(c, company.payout, company.legalName) })}>
                          <div className="setrow__main">
                            <BrandIcon brand={c.brand} />
                            <span className="setrow__label paycard__name">{cardLabel(c)}</span>
                          </div>
                          {c.id === bizCard.id && <Check size={17} style={{ color: "var(--indigo-ink)" }} />}
                        </div>
                      ))}
                    </div>
                    <div className="note" style={{ marginTop: 10 }}>
                      {bizCard
                        ? t("{name}'s earnings are sent to {card} every week.", { name, card: cardLabel(bizCard) })
                        : company.payout?.iban
                          ? t("{name}'s earnings go to the bank account ending {last4}. Turn this on to use a saved card instead.", { name, last4: company.payout.iban.slice(-4) })
                          : t("Turn this on to receive {name}'s earnings on a saved card.", { name })}
                    </div>
                  </>
                );
              })()}

              {agentActivated && (
                <>
                  <div className="acct-sec">{t("Your earnings go to")}</div>
                  <div className="card setgroup">
                    {canShare && (
                      <div className="setrow setrow--tap"
                        onClick={() => {
                          if (sameCard) setShowPayout(true);
                          else setAgentProfile({ ...agentProfile, ...cardAsPayout(cards[0], agentProfile.payoutName || userName) });
                        }}>
                        <div className="setrow__main">
                          <span className="setrow__ic setrow__ic--agent"><Copy size={17} /></span>
                          <span className="setrow__label">{t("Same card I pay with")}</span>
                        </div>
                        <div className={"switch" + (sameCard ? " on" : "")}><div className="switch__dot" /></div>
                      </div>
                    )}
                    {sameCard && cards.length > 1 && cards.map((c) => (
                      <div key={c.id} className="setrow setrow--tap"
                        onClick={() => setAgentProfile({ ...agentProfile, ...cardAsPayout(c, agentProfile.payoutName || userName) })}>
                        <div className="setrow__main">
                          <BrandIcon brand={c.brand} />
                          <span className="setrow__label paycard__name">{cardLabel(c)}</span>
                        </div>
                        {c.id === sameCard.id && <Check size={17} style={{ color: "var(--indigo-ink)" }} />}
                      </div>
                    ))}
                    {!sameCard && (agentProfile.payoutType ? (
                      <div className="setrow setrow--tap" onClick={() => setShowPayout(true)}>
                        <div className="setrow__main">
                          <span className="setrow__ic setrow__ic--agent">{agentProfile.payoutType === "card" ? <CreditCard size={17} /> : <Landmark size={17} />}</span>
                          <div style={{ minWidth: 0 }}>
                            <div className="setrow__label paycard__name">{agentProfile.payoutNumber}</div>
                            <div className="setrow__sub">
                              {agentProfile.payoutName}
                              {agentProfile.payoutType === "card" && agentProfile.payoutExpiry ? ` · ${t("Exp {date}", { date: agentProfile.payoutExpiry })}` : ""}
                            </div>
                          </div>
                        </div>
                        {payoutSt === "expired"
                          ? <span className="statuspill statuspill--warn">{t("Card expired")}</span>
                          : <span className="tiny" style={{ color: "var(--indigo-ink)", fontWeight: 600 }}>{t("Change")}</span>}
                      </div>
                    ) : (
                      <div className="setrow setrow--tap" onClick={() => setShowPayout(true)}>
                        <div className="setrow__main">
                          <span className="setrow__ic"><Plus size={17} /></span>
                          <span className="setrow__label" style={{ color: "var(--indigo-ink)" }}>{t("Add bank account or card")}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="note" style={{ marginTop: 10 }}>
                    {sameCard
                      ? t("Your earnings are sent to {card}. Payouts transfer a few days after each job.", { card: cardLabel(sameCard) })
                      : t("Used only to send you your earnings. Payouts transfer a few days after each job.")}
                  </div>
                  {agentStatus === "approved" && (
                    <div className="tiny muted" style={{ marginTop: 8 }}>{t("Changing where you get paid sends your profile for a quick re-check.")}</div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {showAddCard && <AddCardSheet onClose={() => setShowAddCard(false)} />}

      {/* payout */}
      {showPayout && (
        <div className="modal__backdrop" onClick={() => setShowPayout(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{t("Payout method")}</b>
              <button className="iconbtn" onClick={() => setShowPayout(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="seg" style={{ marginBottom: 12 }}>
              <button className={payType === "bank" ? "active" : ""} onClick={() => setPayType("bank")}>{t("Bank")}</button>
              <button className={payType === "card" ? "active" : ""} onClick={() => setPayType("card")}>{t("Card")}</button>
            </div>
            <div className="label">{payType === "card" ? t("Cardholder name") : t("Account holder name")}</div>
            <input className="input" value={payName} onChange={(e) => setPayName(e.target.value)} placeholder={t("Full name")} />
            <div className="label">{payType === "card" ? t("Card number") : "IBAN"}</div>
            <input className="input" value={payNum} onChange={(e) => setPayNum(e.target.value)} inputMode="numeric"
              placeholder={payType === "card" ? "•••• •••• •••• ••••" : "CY00 0000 0000 0000 0000 0000 0000"} />
            {payType === "card" && (
              <div className="row" style={{ gap: 10 }}>
                <div className="grow">
                  <div className="label">{t("Expiry (MM/YY)")}</div>
                  <input className="input" value={payExp} inputMode="numeric" placeholder={t("MM/YY")}
                    onChange={(e) => { let v = e.target.value.replace(/[^\d]/g, "").slice(0, 4); if (v.length >= 3) v = v.slice(0, 2) + "/" + v.slice(2); setPayExp(v); }} />
                </div>
                <div className="grow">
                  <div className="label">CVC</div>
                  <input className="input" value={payCvc} inputMode="numeric" placeholder="•••" onChange={(e) => setPayCvc(e.target.value.replace(/[^\d]/g, "").slice(0, 4))} />
                </div>
              </div>
            )}
            <div className="note" style={{ marginTop: 12 }}>{t("Used only to send you your earnings. Payouts transfer a few days after each job.")}</div>
            <div style={{ height: 14 }} />
            {(() => {
              const cardValid = payName && payNum && /^\d{2}\/\d{2}$/.test(payExp) && payCvc.length >= 3;
              const bankValid = payName && payNum;
              const valid = payType === "card" ? cardValid : bankValid;
              return (
                <button className="btn" disabled={!valid} style={{ opacity: valid ? 1 : 0.5 }}
                  onClick={() => {
                    const masked = payType === "card"
                      ? "•••• " + payNum.replace(/\s/g, "").slice(-4)
                      : payNum.replace(/\s/g, "").replace(/.(?=.{4})/g, "•").replace(/(.{4})/g, "$1 ").trim();
                    setAgentProfile({ ...agentProfile, payoutType: payType, payoutName: payName, payoutNumber: masked, payoutExpiry: payType === "card" ? payExp : "" });
                    setShowPayout(false);
                  }}>
                  {payType === "card" ? t("Save card") : t("Save bank account")}
                </button>
              );
            })()}
            {agentProfile.payoutType && (
              <>
                <div style={{ height: 8 }} />
                <button className="btn danger" onClick={() => { setAgentProfile({ ...agentProfile, payoutType: "", payoutName: "", payoutNumber: "", payoutExpiry: "" }); setShowPayout(false); }}>{t("Remove")}</button>
              </>
            )}
          </div>
        </div>
      )}

      {/* tax details (DAC7) */}
      {showTax && (() => {
        const d = new Date(); d.setFullYear(d.getFullYear() - 16);
        const maxBirth = d.toISOString().slice(0, 10);
        const valid = tax.legalName.trim() && tax.birthDate && tax.tin.trim() && tax.address.trim() && tax.city.trim() && tax.postcode.trim();
        const names = euOptions.map((o) => o.n);
        return (
          <div className="modal__backdrop" onClick={() => setShowTax(false)}>
            <div className="modal tall" onClick={(e) => e.stopPropagation()}>
              <div className="between" style={{ marginBottom: 12 }}>
                <b style={{ fontSize: 16 }}>{t("Tax details")}</b>
                <button className="iconbtn" onClick={() => setShowTax(false)} aria-label={t("Close")}><X size={16} /></button>
              </div>
              <div className="note">{t("EU law (DAC7) requires the platform to report the payments you receive here to the tax authorities once a year. We do not file any tax return for you.")}</div>
              <div className="label">{t("Full legal name")}</div>
              <input className="input" value={tax.legalName} onChange={(e) => setTax({ ...tax, legalName: e.target.value })} />
              <div className="label">{t("Date of birth")}</div>
              <input className="input" type="date" max={maxBirth} value={tax.birthDate} onChange={(e) => setTax({ ...tax, birthDate: e.target.value })} />
              <div className="label">{t("Tax ID (TIN)")}</div>
              <input className="input" value={tax.tin} autoCapitalize="characters" placeholder={tax.tinCountry === "CY" ? "12345678A" : ""}
                onChange={(e) => setTax({ ...tax, tin: e.target.value })} />
              <div className="label">{t("Country that issued your tax ID")}</div>
              <Dropdown value={countryName(tax.tinCountry)} options={names} onChange={(v) => setTax({ ...tax, tinCountry: countryCode(v) })} />
              <div className="label">{t("Home address")}</div>
              <input className="input" value={tax.address} onChange={(e) => setTax({ ...tax, address: e.target.value })} />
              <div className="row" style={{ gap: 10 }}>
                <div className="grow">
                  <div className="label">{t("City")}</div>
                  <input className="input" value={tax.city} onChange={(e) => setTax({ ...tax, city: e.target.value })} />
                </div>
                <div style={{ width: 120 }}>
                  <div className="label">{t("Postcode")}</div>
                  <input className="input" value={tax.postcode} inputMode="numeric" onChange={(e) => setTax({ ...tax, postcode: e.target.value })} />
                </div>
              </div>
              <div className="label">{t("Country")}</div>
              <Dropdown value={countryName(tax.country)} options={names} onChange={(v) => setTax({ ...tax, country: countryCode(v) })} />
              <div className="label">{t("VAT number (only if registered)")}</div>
              <input className="input" value={tax.vatNumber || ""} autoCapitalize="characters" onChange={(e) => setTax({ ...tax, vatNumber: e.target.value })} />
              {taxErr && <div className="loginerr" style={{ marginTop: 10 }}>{taxErr}</div>}
              <div style={{ height: 14 }} />
              <button className="btn" disabled={!valid || taxBusy} style={{ opacity: valid && !taxBusy ? 1 : 0.5 }} onClick={submitTax}>
                {taxBusy ? t("Saving…") : t("Save")}
              </button>
            </div>
          </div>
        );
      })()}

      {/* disputes list */}
      {showDisputes && (
        <div className="modal__backdrop" onClick={() => setShowDisputes(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Disputes")}</b>
              <button className="iconbtn" onClick={() => setShowDisputes(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            {disputes.length === 0 ? (
              <div className="emptyjobs">
                <Mascot mood="happy" size={72} style={{ marginBottom: 10 }} />
                <b style={{ fontSize: 15 }}>{t("No refund requests right now.")}</b>
                <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>{t("If a customer asks for a refund, it shows up here for your response.")}</p>
              </div>
            ) : (
              disputes.map((b) => {
                const r = b.refund!;
                return (
                  <div key={b.id} className="card" style={{ cursor: "pointer", borderColor: r.status === "pending" && !r.agentResponse ? "var(--amber)" : "var(--border)" }}
                    onClick={() => { setShowDisputes(false); setDisputeFor(b); }}>
                    <div className="between">
                      <b style={{ fontSize: 14 }}>{b.addressNickname}</b>
                      <span className={"badge " + (r.status === "approved" ? "green" : r.status === "declined" ? "" : "amber")}>
                        {r.agentResponse ? (r.agentResponse.stance === "dispute" ? t("You disputed") : t("You accepted")) : t("Action needed")}
                      </span>
                    </div>
                    <div className="tiny muted" style={{ marginTop: 4 }}>{t(r.reason)} · €{(b.total ?? 0).toFixed(2)} · {fmtDate(r.date, true)} · <span style={{ fontFamily: "monospace" }}>{orderRef(b)}</span></div>
                    <div className="tiny" style={{ marginTop: 4 }}>“{r.note}”</div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {disputeFor && disputeFor.refund && (
        <DisputeModal
          booking={disputeFor}
          onClose={() => setDisputeFor(null)}
          onRespond={(stance, note, proofPhotos) => {
            updateBooking(disputeFor.id, {
              refund: { ...disputeFor.refund!, agentResponse: { stance, note, hasProof: proofPhotos.length > 0, proofPhotos, date: localISO() } },
            });
            notify({
              audience: "customer", kind: "refund_resolved", bookingId: disputeFor.id,
              title: stance === "accept" ? "Cleaner accepted your refund" : "Cleaner disputed your refund",
              body: stance === "accept"
                ? `${disputeFor.cleanerName} accepted your refund for ${disputeFor.addressNickname}. Our team will finalise it.`
                : `${disputeFor.cleanerName} disputed your refund for ${disputeFor.addressNickname}. Our team will review both sides.`,
            });
            setDisputeFor(null);
          }}
        />
      )}

      {/* verification */}
      {showVerify && (
        <div className="modal__backdrop" onClick={() => setShowVerify(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 14 }}>
              <b style={{ fontSize: 16 }}>{t("Identity verification")}</b>
              <button className="iconbtn" onClick={() => setShowVerify(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            {verified ? (
              <div style={{ textAlign: "center", padding: "16px 0 6px" }}>
                <span className="verbadge verbadge--lg">
                  <svg viewBox="0 0 24 24" width="52" height="52"><path d="M12 2 14.9 4.1 18.5 4 19.6 7.4 22.5 9.5 21 12.8 22.5 16.1 19.6 18.2 18.5 21.6 14.9 21.5 12 23.6 9.1 21.5 5.5 21.6 4.4 18.2 1.5 16.1 3 12.8 1.5 9.5 4.4 7.4 5.5 4 9.1 4.1Z" fill="#1d9bf0" /><path d="M9.6 12.4 11.3 14.1 14.8 10.2" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
                <b style={{ display: "block", marginTop: 12, fontSize: 16 }}>{t("Verified")}</b>
                <p className="sub" style={{ marginTop: 4 }}>{t("Your identity is confirmed.")}</p>
                <div style={{ height: 14 }} />
                <button className="btn secondary" onClick={() => setShowVerify(false)}>{t("Close")}</button>
              </div>
            ) : verifyStatus === "submitted" ? (
              <div style={{ textAlign: "center", padding: "16px 0 6px" }}>
                <div className="reviewspin" />
                <b style={{ display: "block", marginTop: 14, fontSize: 16 }}>{t("Submitted for review")}</b>
                <p className="sub" style={{ marginTop: 4, maxWidth: 280, margin: "4px auto 0" }}>{t("We're checking your document. This usually takes up to 24 hours, you'll be notified once approved.")}</p>
                <div style={{ height: 16 }} />
                <button className="btn secondary" onClick={() => setShowVerify(false)}>{t("Close")}</button>
              </div>
            ) : (
              <>
                <div className="label" style={{ marginTop: 0 }}>{t("Profile photo")}</div>
                <div className="vdoc" style={{ marginBottom: 12 }}>
                  <div className="row" style={{ gap: 12, alignItems: "center" }}>
                    <div className="vdoc__photo">
                      {agentProfile.photoUrl
                        ? <img src={agentProfile.photoUrl} alt={t("Profile")} />
                        : <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="var(--muted)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 20c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5" /></svg>}
                    </div>
                    <div className="grow">
                      <b style={{ fontSize: 14 }}>{t("Your face photo")}</b>
                      <div className="tiny muted" style={{ marginTop: 2 }}>{t("Shown to customers browsing cleaners.")}</div>
                    </div>
                    <button className="btn sm secondary" onClick={() => photoInput.current?.click()}>{agentProfile.photoUrl ? t("Change") : t("Add photo")}</button>
                  </div>
                </div>

                <div className="label" style={{ marginTop: 0 }}>{t("Document type")}</div>
                <div className="seg" style={{ marginBottom: 12 }}>
                  <button className={docType === "id" ? "active" : ""} onClick={() => { if (docType !== "id") { setDocType("id"); setIdUp(false); setIdName(""); } }}>{t("ID card")}</button>
                  <button className={docType === "passport" ? "active" : ""} onClick={() => { if (docType !== "passport") { setDocType("passport"); setIdUp(false); setIdName(""); } }}>{t("Passport")}</button>
                </div>
                <input ref={idInput} type="file" accept="image/*,application/pdf" hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    setIdErr(""); setIdBusy(true);
                    try {
                      const { url } = await uploadUserFile("id", f, f.name);
                      setIdPhotos([url]); setIdUp(true); setIdName(f.name);
                    } catch (err) { setIdErr((err as Error).message || t("Upload failed.")); }
                    finally { setIdBusy(false); }
                  }} />
                <div className="vdoc">
                  <div className="between">
                    <b style={{ fontSize: 14 }}>{docType === "passport" ? t("Passport photo page") : t("ID card (front & back)")}</b>
                    {idUp && <span className="statuspill statuspill--ok">{t("Added")}</span>}
                  </div>
                  <div className="row" style={{ gap: 8, marginTop: 12 }}>
                    <button className="btn sm secondary grow" onClick={() => idInput.current?.click()}>{idUp ? t("Re-upload document") : t("Upload document")}</button>
                  </div>
                </div>
                <div className="label" style={{ marginTop: 14 }}>{docType === "passport" ? t("Passport number") : t("ID number")}</div>
                <input className="input" value={idNumber} onChange={(e) => setIdNumber(e.target.value.toUpperCase())} />
                <div className="label">{t("Expiry date")}</div>
                <input className="input expiryinput" value={idExpiry} inputMode="numeric" placeholder={t("MM / YY")} maxLength={5}
                  onChange={(e) => { let v = e.target.value.replace(/[^\d]/g, "").slice(0, 4); if (v.length >= 3) v = v.slice(0, 2) + "/" + v.slice(2); setIdExpiry(v); }} />
                {idErr && <div className="note amber" style={{ marginTop: 12 }}>{idErr}</div>}
                <div style={{ height: 16 }} />
                {(() => {
                  const ok = idUp && idPhotos.length > 0 && idNumber.trim() && /^\d{2}\/\d{2}$/.test(idExpiry);
                  return (
                    <button className="btn" disabled={!ok || idBusy} style={{ opacity: ok && !idBusy ? 1 : .5 }}
                      onClick={async () => {
                        setIdErr(""); setIdBusy(true);
                        const res = await submitVerification({ docType, docNumber: idNumber.trim(), expiry: idExpiry, photos: idPhotos });
                        setIdBusy(false);
                        if (res.error) setIdErr(res.error);
                      }}>
                      {idBusy ? t("Submitting…") : t("Submit for review")}
                    </button>
                  );
                })()}
              </>
            )}
          </div>
        </div>
      )}

      {idCam && (
        <CameraCapture
          title={docType === "passport" ? t("Photograph your passport") : t("Photograph your ID")}
          steps={docType === "passport" ? ["Photo page"] : ["Front", "Back"]}
          folder="id"
          onClose={() => setIdCam(false)}
          onDone={(p) => {
            const urls = p.map((x) => x.url).filter((u): u is string => !!u);
            setIdPhotos(urls); setIdUp(urls.length > 0); setIdName(""); setIdCam(false);
          }}
        />
      )}


      {/* legal document list */}
      {showLegal && (
        <div className="modal__backdrop" onClick={() => setShowLegal(false)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <div className="between" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>{t("Legal & policies")}</b>
              <button className="iconbtn" onClick={() => setShowLegal(false)} aria-label={t("Close")}><X size={16} /></button>
            </div>
            <div className="card" style={{ padding: 0, overflow: "hidden" }}>
              {LEGAL_DOCS.map((d, i) => {
                const rec = consents.find((r) => r.docId === d.id);
                const accepted = !!rec && rec.version >= d.version;
                return (
                  <button key={d.id} className="legalrow" onClick={() => setViewDoc(d.id)}
                    style={{ borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
                    <span className="legalrow__txt">
                      <b>{d.title}</b>
                      <span className="tiny muted">
                        {accepted
                          ? t("Accepted · {date}", { date: new Date(rec!.acceptedAt).toLocaleDateString(LOCALE) })
                          : t("Not yet accepted")}
                      </span>
                    </span>
                    <span className="tiny muted">{t("View")} <ChevronRight size={12} style={{ verticalAlign: "-2px" }} /></span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {viewDoc && <LegalDocModal docId={viewDoc} onClose={() => setViewDoc(null)} />}
    </div>
  );
}

function DisputeModal({ booking, onClose, onRespond }: {
  booking: Booking;
  onClose: () => void;
  onRespond: (stance: "accept" | "dispute", note: string, proofPhotos: string[]) => void;
}) {
  const r = booking.refund!;
  const [note, setNote] = useState(r.agentResponse?.note ?? "");
  const [proof, setProof] = useState<CapturedPhoto[]>([]);
  const [cam, setCam] = useState(false);

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16 }}>{t("Refund request")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="between"><b style={{ fontSize: 14 }}>{booking.addressNickname}</b><span className="tiny muted">{fmtDate(r.date, true)}</span></div>
          <div className="tiny muted" style={{ marginTop: 4 }}>{t("Reason:")} <b>{t(r.reason)}</b> · €{(booking.total ?? 0).toFixed(2)}</div>
          <div className="tiny muted" style={{ marginTop: 4, fontFamily: "monospace" }}>{t("Order")} #{booking.id.slice(0, 8).toUpperCase()}</div>
          <div className="tiny" style={{ marginTop: 6 }}>“{r.note}”</div>
          {r.photos && r.photos.length > 0 ? (
            <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 10 }}>
              {r.photos.map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer" style={{ flexShrink: 0 }}>
                  <img src={u} alt={t("evidence")}style={{ width: 60, height: 60, objectFit: "cover", borderRadius: 9, border: "1px solid var(--border)" }} />
                </a>
              ))}
            </div>
          ) : (
            <div className="tiny muted" style={{ marginTop: 6 }}>{t("No customer photos")}</div>
          )}
        </div>
        {r.agentResponse ? (
          <div className={"note" + (r.agentResponse.stance === "dispute" ? " amber" : "")}>
            {r.agentResponse.stance === "dispute"
              ? t("You disputed this on {date}.", { date: fmtDate(r.agentResponse.date, true) })
              : t("You accepted this on {date}.", { date: fmtDate(r.agentResponse.date, true) })}
            {r.agentResponse.note && <> “{r.agentResponse.note}”</>}
          </div>
        ) : (
          <>
            <div className="label">{t("Your response")}</div>
            <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Explain your side…")} />
            <button className={"proofbtn" + (proof.length ? " done" : "")} style={{ width: "100%", marginTop: 10 }} onClick={() => setCam(true)}>
              {proof.length ? tn(proof.length, "{n} proof photo added", "{n} proof photos added") : t("Add your before/after proof")}
            </button>
            <div className="note" style={{ marginTop: 12 }}>{t("Our team weighs both sides + the time-stamped photos, then decides.")}</div>
            <div className="row" style={{ gap: 8, marginTop: 14 }}>
              <button className="btn secondary grow" onClick={() => onRespond("accept", note, proof.map((p) => p.url).filter((u): u is string => !!u))}>{t("Accept refund")}</button>
              <button className="btn agent grow" disabled={!note.trim()} style={{ opacity: !note.trim() ? 0.5 : 1 }} onClick={() => onRespond("dispute", note, proof.map((p) => p.url).filter((u): u is string => !!u))}>{t("Dispute it")}</button>
            </div>
          </>
        )}
      </div>
      {cam && <CameraCapture title={t("Your proof photos")} folder="dispute" onClose={() => setCam(false)} onDone={(p) => { setProof(p); setCam(false); }} />}
    </div>
  );
}

function RateCard({ title, rate, stats, pos, onChange }: {
  title: string;
  rate: number;
  stats: { min: number; max: number; avg: number };
  pos: { label: string; cls: string };
  onChange: (r: number) => void;
}) {
  const span = Math.max(1, stats.max - stats.min);
  const clamp = Math.min(stats.max, Math.max(stats.min, rate));
  const pct = ((clamp - stats.min) / span) * 100;
  const avgPct = ((stats.avg - stats.min) / span) * 100;
  const dec = (v: number) => onChange(Math.max(1, +(v - 0.5).toFixed(2)));
  const inc = (v: number) => onChange(Math.min(50, +(v + 0.5).toFixed(2)));
  const unset = rate <= 0;
  return (
    <div className="ratecard ratecard--mini">
      <div className="ratecard__head">
        <span className="ratecard__title">{title}</span>
        <div className="ratestep">
          <button className="stepbtn sm" onClick={() => dec(rate)}>−</button>
          {unset
            ? <span className="ratecard__amt sm" style={{ color: "var(--muted)" }}>{t("Set")}</span>
            : <span className="ratecard__amt sm">€{rate % 1 === 0 ? rate.toFixed(0) : rate.toFixed(1)}</span>}
          <button className="stepbtn sm" onClick={() => inc(rate)}>+</button>
        </div>
        {unset
          ? <span className="badge amber">{t("Not set")}</span>
          : <span className={"badge " + pos.cls}>{pos.label}</span>}
      </div>
      <div className="rangebar" style={{ marginTop: 8 }}>
        <div className="rangebar__track">
          <div className="rangebar__avg" style={{ left: `${avgPct}%` }} />
          {!unset && <div className="rangebar__you" style={{ left: `${pct}%` }} />}
        </div>
        <div className="rangebar__labels">
          <span>€{stats.min}</span>
          <span className="rangebar__avglbl">{t("avg €{n}", { n: stats.avg })}</span>
          <span>€{stats.max}</span>
        </div>
      </div>
    </div>
  );
}

type PropForm = { nickname: string; address: string; photoUrl: string; propertyType: "apartment" | "house"; apartmentNumber: string; floor: string; bedrooms: number; bathrooms: number; kitchens: number; commonRooms: number };
const EMPTY_PROP: PropForm = { nickname: "", address: "", photoUrl: "", propertyType: "apartment", apartmentNumber: "", floor: "", bedrooms: 1, bathrooms: 1, kitchens: 1, commonRooms: 1 };
const ROOMS = localized(() => [
  { k: "bedrooms", t: t("Bedrooms") },
  { k: "bathrooms", t: t("Bathrooms") },
  { k: "kitchens", t: t("Kitchens") },
  { k: "commonRooms", t: t("Living rooms") },
] as const);

export function PropertySheet({ editing, onClose, onSaved, portal }: {
  editing: PropertyAddress | null;
  portal?: boolean;
  onClose: () => void;
  onSaved?: (a: PropertyAddress) => void;
}) {
  const { addAddress, updateAddress } = useStore();
  const [form, setForm] = useState<PropForm>(() => editing ? {
    nickname: editing.nickname === editing.address ? "" : editing.nickname,
    address: editing.address, photoUrl: editing.photoUrl ?? "", propertyType: editing.propertyType,
    apartmentNumber: editing.apartmentNumber ?? "", floor: editing.floor ?? "",
    bedrooms: editing.bedrooms, bathrooms: editing.bathrooms, kitchens: editing.kitchens, commonRooms: editing.commonRooms,
  } : EMPTY_PROP);
  const savedPin = editing && editing.lat != null && editing.lng != null ? { lat: editing.lat, lng: editing.lng } : undefined;
  const [pin, setPin] = useState<{ lat: number; lng: number } | undefined>(savedPin);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | undefined>(savedPin);
  const [addrFocus, setAddrFocus] = useState(false);

  const [suggestions, setSuggestions] = useState<GeoHit[]>([]);
  const [acLoading, setAcLoading] = useState(false);
  const [acEmpty, setAcEmpty] = useState(false);
  const acSeq = useRef(0);
  const picked = useRef<string | null>(editing?.address ?? null);
  // one Google billing session per typing-then-pick sequence
  const session = useRef(newPlacesSession());
  useEffect(() => {
    const q = form.address.trim();
    setAcEmpty(false);
    if (q.length < 3 || q === picked.current) { setSuggestions([]); setAcLoading(false); return; }
    const seq = ++acSeq.current;
    setAcLoading(true);
    const t = setTimeout(async () => {
      try {
        const hits = await searchAddresses(q, session.current, pin ?? cityCoords(q));
        if (seq !== acSeq.current) return;
        setSuggestions(hits);
        setAcEmpty(hits.length === 0);
      } catch {
        if (seq === acSeq.current) { setSuggestions([]); setAcEmpty(true); }
      } finally {
        if (seq === acSeq.current) setAcLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [form.address]);

  async function pickSuggestion(s: GeoHit) {
    const draft = s.sub ? `${s.label}, ${s.sub}` : s.label;
    const apply = (label: string, p: { lat: number; lng: number }) => {
      picked.current = label;
      setForm((f) => ({ ...f, address: label }));
      setPin(p); setMapCenter(p);
    };
    picked.current = draft;
    setForm((f) => ({ ...f, address: draft }));
    setSuggestions([]); setAddrFocus(false);
    if (s.placeId) {
      setPinLoading(true);
      const d = await placeDetails(s.placeId, session.current);
      session.current = newPlacesSession();
      if (d) apply(d.label || draft, { lat: d.lat, lng: d.lng });
      else setPinLoading(false);
    } else if (s.lat != null && s.lng != null) {
      apply(draft, { lat: s.lat, lng: s.lng });
    }
  }

  // no pin yet: pan to a city as soon as one is typed, so tapping the right spot is easy
  const typedCity = pin ? undefined : cityCoords(form.address);

  const [pinInfo, setPinInfo] = useState<{ label: string; city: string } | null>(null);
  const [pinLoading, setPinLoading] = useState(false);
  useEffect(() => {
    if (!pin) { setPinInfo(null); return; }
    let live = true;
    setPinLoading(true);
    const t = setTimeout(async () => {
      try {
        const info = await reverseGeocode(pin);
        if (live) setPinInfo(info);
      } catch {
        if (live) setPinInfo({ label: "", city: nearestCity(pin) });
      } finally {
        if (live) setPinLoading(false);
      }
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [pin?.lat, pin?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const [locating, setLocating] = useState(false);
  const [locErr, setLocErr] = useState("");
  function locateMe() {
    if (!navigator.geolocation) { setLocErr(t("Location isn't available on this device.")); return; }
    setLocating(true); setLocErr("");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        const c = { lat: p.coords.latitude, lng: p.coords.longitude };
        setPin(c); setMapCenter(c);
      },
      () => { setLocating(false); setLocErr(t("Couldn't get your location. Tap the map instead.")); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  const apt = form.propertyType === "apartment";
  const missing = !form.address.trim() ? t("Enter the address")
    : !pin ? t("Pin the property on the map")
    : apt && !form.apartmentNumber.trim() ? t("Add the apartment number")
    : "";
  const blocked = !!missing;

  function save() {
    if (blocked || !pin) return;
    const typed = form.address.trim();
    const city = pinInfo?.city ?? nearestCity(pin);
    // cleaner matching reads the city out of the address text
    const address = cityFromAddress(typed) ? typed : `${typed}, ${city}`;
    const a: PropertyAddress = {
      ...(editing ?? {}),
      id: editing?.id ?? crypto.randomUUID(), ...form,
      address,
      photoUrl: form.photoUrl || undefined,
      nickname: form.nickname.trim() || address,
      apartmentNumber: apt ? form.apartmentNumber.trim() : undefined,
      floor: apt ? (form.floor.trim() || undefined) : undefined,
      lat: pin.lat,
      lng: pin.lng,
    };
    if (editing) updateAddress(a); else addAddress(a);
    onSaved?.(a);
    onClose();
  }

  const ui = (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall propsheet" onClick={(e) => e.stopPropagation()}>
        <div className="propsheet__head">
          <b>{editing ? t("Edit property") : t("Add a property")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>

        <div className="label">{t("Address")}</div>
        <div className="ac">
          <input className="input" value={form.address} placeholder={t("Start typing your address")} autoComplete="off"
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            onFocus={() => setAddrFocus(true)}
            onBlur={() => setTimeout(() => setAddrFocus(false), 150)} />
          {addrFocus && (acLoading || suggestions.length > 0 || acEmpty) && (
            <div className="ac__list">
              {acLoading && suggestions.length === 0 && (
                <div className="ac__item" style={{ color: "var(--muted)" }}><span className="ac__addr">{t("Searching…")}</span></div>
              )}
              {suggestions.map((s) => (
                <button key={s.placeId ?? s.label + s.sub} className="ac__item" onMouseDown={() => pickSuggestion(s)}>
                  <span className="ac__addr">
                    {s.label}
                    {s.sub && <span className="ac__sub">{s.sub}</span>}
                  </span>
                </button>
              ))}
              {!acLoading && (
                <div className="ac__hint">
                  {acEmpty ? t("Not listed? No problem.") : t("Don't see it?")} {t("Type the full address and tap the map below to pin it.")}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pinhead">
          <div className="label" style={{ margin: 0 }}>{t("Pin the exact spot")}</div>
          <button type="button" className="pinhead__loc" onClick={locateMe} disabled={locating}>
            {locating ? t("Locating…") : t("Use my location")}
          </button>
        </div>
        <p className="sub" style={{ margin: "0 0 8px", fontSize: 12 }}>
          {pin ? t("Drag the marker or tap the map to adjust. Your cleaner navigates to this pin.")
            : t("Tap the map on your building's entrance. Your cleaner navigates to this pin.")}
        </p>
        <Suspense fallback={<div className="skel" style={{ height: 220, borderRadius: 12 }} />}>
          <MapPicker value={pin} center={mapCenter} view={typedCity} onChange={setPin} />
        </Suspense>
        {locErr && <div className="tiny" style={{ color: "var(--red)", marginTop: 6 }}>{locErr}</div>}
        <div className={"pinstat" + (pin ? " pinstat--ok" : "")}>
          {pin ? (
            <>
              <Check size={16} className="pinstat__ic" />
              <span>
                <b>{t("Pin set")}{pinInfo ? ` · ${t(pinInfo.city)}` : ""}</b>
                <span className="pinstat__sub">{pinLoading && !pinInfo ? t("Checking location…") : pinInfo?.label || t("Location saved")}</span>
              </span>
            </>
          ) : (
            <span>{t("No pin yet. Search above or tap the map.")}</span>
          )}
        </div>

        <div className="label" style={{ marginTop: 12 }}>{t("Nickname")} <span className="propsheet__opt">{t("optional")}</span></div>
        <input className="input" value={form.nickname} placeholder={t("e.g. Seaside Apartment")} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />

        <div className="label" style={{ marginTop: 12 }}>{t("Property type")}</div>
        <div className="ptype">
          {[{ v: "apartment" as const, t: t("Apartment") }, { v: "house" as const, t: t("House") }].map((o) => (
            <button key={o.v} type="button" className={"ptype__opt" + (form.propertyType === o.v ? " sel" : "")}
              onClick={() => setForm({ ...form, propertyType: o.v })}>
              <span className="ptype__ic">
                {o.v === "house"
                  ? <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 11 12 4l8 7" /><path d="M6 10v9h12v-9" /><path d="M10 19v-5h4v5" /></svg>
                  : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="3" width="12" height="18" rx="1.5" /><path d="M9.5 7h1M13.5 7h1M9.5 11h1M13.5 11h1M9.5 15h1M13.5 15h1" /></svg>}
              </span>
              <span className="ptype__t">{o.t}</span>
              <span className="ptype__check">{form.propertyType === o.v ? <Check size={16} /> : null}</span>
            </button>
          ))}
        </div>

        {apt && (
          <>
            <div className="row" style={{ gap: 10 }}>
              <div className="grow">
                <div className="label">{t("Apartment no.")}</div>
                <input className="input" value={form.apartmentNumber} placeholder={t("e.g. 3B")} onChange={(e) => setForm({ ...form, apartmentNumber: e.target.value })} />
              </div>
              <div className="grow">
                <div className="label">{t("Floor")}</div>
                <input className="input" value={form.floor} placeholder={t("e.g. 2nd")} onChange={(e) => setForm({ ...form, floor: e.target.value })} />
              </div>
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>{t("So your cleaner knows exactly which unit to go to.")}</div>
          </>
        )}

        <div className="label" style={{ marginTop: 14 }}>{t("Rooms")}</div>
        <div className="rooms">
          {ROOMS.map(({ k, t: label }) => (
            <div key={k} className="rooms__row">
              <span className="rooms__t">{label}</span>
              <div className="rooms__step">
                <button type="button" className="rooms__btn" aria-label={t("Fewer {rooms}", { rooms: label.toLocaleLowerCase(LOCALE) })} disabled={form[k] <= 0}
                  onClick={() => setForm({ ...form, [k]: Math.max(0, form[k] - 1) })}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 12h12" /></svg>
                </button>
                <span className="rooms__val">{form[k]}</span>
                <button type="button" className="rooms__btn" aria-label={t("More {rooms}", { rooms: label.toLocaleLowerCase(LOCALE) })} disabled={form[k] >= 20}
                  onClick={() => setForm({ ...form, [k]: Math.min(20, form[k] + 1) })}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 6v12M6 12h12" /></svg>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div style={{ height: 16 }} />
        {missing && <div className="tiny muted" style={{ textAlign: "center", marginBottom: 8 }}>{t("{missing} to continue", { missing })}</div>}
        <button className="btn" disabled={blocked} onClick={save}>
          {editing ? t("Save changes") : t("Save property")}
        </button>
      </div>
    </div>
  );
  // tab pages are taller than the viewport, so anchor to the phone frame instead
  const host = portal ? document.querySelector(".phone") : null;
  return host ? createPortal(ui, host) : ui;
}
