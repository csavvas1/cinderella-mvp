import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import PhoneFrame from "./components/PhoneFrame";
import AppBar from "./components/AppBar";
import PromoBanner from "./components/PromoBanner";
import { AgentLiveModal } from "./components/CleanerSetup";
import StaffOnboarding, { staffProfileComplete } from "./components/StaffOnboarding";
import ConsentGate from "./components/ConsentGate";
import { CLEANER_DOC_IDS } from "./data/legal";
import TabBar from "./components/TabBar";
import SupportChat from "./components/SupportChat";
import GuestGate from "./components/GuestGate";
import PullToRefresh from "./components/PullToRefresh";
import SwipePager from "./components/SwipePager";
import Mascot from "./components/Mascot";
import { reducedMotion } from "./lib/feel";
import RiveMascot, { preloadRive } from "./components/RiveMascot";
import WordmarkGreek from "./components/WordmarkGreek";
import { useStore } from "./context/AppStore";
import { pickToDraft } from "./lib/guest";
import { cityFromAddress } from "./data/addressPresets";
import { quietBoot, quietReload } from "./lib/boot";
import { t, useLang } from "./lib/i18n";

// A property-share invite link is ?join=CODE. Capture it as soon as the app
// loads (before any auth redirect strips the query) and stash it so it survives
// the trip through login/signup. Consumed once the user is signed in (see Shell).
function captureJoinCode(): string {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get("join");
    const hash = window.location.hash;
    const qIdx = hash.indexOf("?");
    const fromHash = qIdx >= 0 ? new URLSearchParams(hash.slice(qIdx + 1)).get("join") : null;
    const code = (fromSearch || fromHash || "").trim();
    if (code) sessionStorage.setItem("pendingJoin", code);
  } catch { /* ignore */ }
  return sessionStorage.getItem("pendingJoin") || "";
}
captureJoinCode();

// Walkthrough links (?demo=signup|new|business|staff) and staff invite links
// (?invite=TOKEN). Stashed and stripped so a refresh doesn't replay them.
function captureEntry() {
  try {
    const sp = new URLSearchParams(window.location.search);
    const hash = window.location.hash;
    const qIdx = hash.indexOf("?");
    const hp = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : "");
    const demo = (sp.get("demo") || hp.get("demo") || "").trim();
    const invite = (sp.get("invite") || hp.get("invite") || "").trim();
    if (demo === "invite") sessionStorage.setItem("invite-token", "demo");
    else if (demo) sessionStorage.setItem("demo-variant", demo === "staff-paused" ? "staff" : demo);
    if (invite) sessionStorage.setItem("invite-token", invite);
    if (!demo && !invite) return;
    sp.delete("demo"); sp.delete("invite");
    window.history.replaceState({}, "", window.location.pathname + (sp.toString() ? `?${sp}` : "") + (qIdx >= 0 ? hash.slice(0, qIdx) : hash));
  } catch { /* ignore */ }
}
captureEntry();

// A lazy chunk from an older deploy can vanish before the new service worker
// takes over; reload onto the current build instead of a broken screen.
window.addEventListener("vite:preloadError", (e) => {
  const last = Number(sessionStorage.getItem("chunk-reload") || 0);
  if (Date.now() - last < 30_000) return;
  e.preventDefault();
  sessionStorage.setItem("chunk-reload", String(Date.now()));
  quietReload();
});

// Tab order per side — swipe navigation cycles within the current side only.
const CUSTOMER_TABS = ["/book", "/bookings", "/messages"];
const AGENT_TABS = ["/agent/jobs", "/agent/calendar", "/messages", "/agent/referrals"];
const STAFF_TABS = ["/agent/jobs", "/agent/calendar", "/messages"];
const BUSINESS_TABS = ["/business/jobs", "/business/calendar", "/messages", "/business/team"];

// The page component shown for each swipeable tab path.
const TAB_PAGE: Record<string, () => JSX.Element> = {
  "/book": () => <Book />,
  "/bookings": () => <Bookings />,
  "/messages": () => <Messages />,
  "/agent/jobs": () => <Jobs />,
  "/agent/calendar": () => <Calendar />,
  "/agent/referrals": () => <Referrals />,
  "/business/jobs": () => <BusinessJobs />,
  "/business/calendar": () => <BusinessCalendar />,
  "/business/team": () => <BusinessTeam />,
};

import Login from "./screens/Login";
import InviteAccept from "./screens/InviteAccept";
import ConsentScreen from "./screens/ConsentScreen";
import Book from "./screens/customer/Book";
import Bookings from "./screens/customer/Bookings";
import Account, { startScreenLog, stopScreenLog } from "./screens/customer/Account";
import GuestAccount from "./screens/customer/GuestAccount";
import Messages from "./screens/customer/Messages";

import Jobs from "./screens/agent/Jobs";
import Calendar from "./screens/agent/Calendar";
import Referrals from "./screens/agent/Referrals";
import LevelUpOverlay from "./components/LevelUpOverlay";
import BadgeToast from "./components/BadgeToast";
import BusinessJobs from "./screens/business/Jobs";
import BusinessCalendar from "./screens/business/Calendar";
import BusinessTeam from "./screens/business/Team";

// Detail screens load on demand; Shell warms them once the app is idle so a
// tap rarely waits on the network.
const loadCleanerList = () => import("./screens/customer/CleanerList");
const loadCleanerDetail = () => import("./screens/customer/CleanerDetail");
const loadAllReviews = () => import("./screens/customer/AllReviews");
const loadConfirmed = () => import("./screens/customer/Confirmed");
const loadJobDetail = () => import("./screens/agent/JobDetail");
const CleanerList = lazy(loadCleanerList);
const CleanerDetail = lazy(loadCleanerDetail);
const AllReviews = lazy(loadAllReviews);
const Confirmed = lazy(loadConfirmed);
const JobDetail = lazy(loadJobDetail);
const MascotLab = lazy(() => import("./screens/MascotLab"));
function prefetchScreens() {
  for (const load of [loadCleanerList, loadCleanerDetail, loadAllReviews, loadConfirmed, loadJobDetail]) load().catch(() => {});
}

function RouteSkeleton() {
  return (
    <div className="pad" aria-busy="true" aria-label={t("Loading")}>
      <div className="skel skel--title" />
      <div className="skel skel--line" style={{ width: "55%" }} />
      <div className="skel skel--card" />
      <div className="skel skel--card" />
      <div className="skel skel--card" />
    </div>
  );
}

// Soft-gate banner shown under the app bar while the account's email is
// unverified. "Resend" re-sends the branded welcome/verify email.
function VerifyBanner({ onResend }: { onResend: () => Promise<{ ok: boolean; error?: string }> }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function resend() {
    setState("sending");
    const r = await onResend();
    setState(r.ok ? "sent" : "error");
    setTimeout(() => setState("idle"), 4000);
  }
  return (
    <div className="verifybar">
      <span className="verifybar__txt">{t("Please verify your email to secure your account.")}</span>
      <button className="verifybar__btn" onClick={resend} disabled={state === "sending" || state === "sent"}>
        {state === "sending" ? t("Sending…") : state === "sent" ? t("Sent") : state === "error" ? t("Try again") : t("Resend")}
      </button>
    </div>
  );
}

function Shell() {
  const { supportOpen, openSupport, closeSupport, openAccount, guest } = useStore();
  const { loggedIn, guestPick, clearPick, cleaners, addresses, dataReady } = useStore();
  const { accountKind, agentProfile, userPhone, needsCleanerConsent, recordConsent } = useStore();
  const { role, setRole, agentUnlocked, companyUnlocked, agentLivePending, markAgentLiveSeen, accountOpen, closeAccount, refresh, joinProperty, notify, emailVerified, resendVerifyEmail, refreshEmailVerified, errorToast, dismissErrorToast, dark } = useStore();
  const { isAdmin, isRealUser } = useStore();
  const nav = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!isAdmin || !isRealUser) return;
    startScreenLog();
    return stopScreenLog;
  }, [isAdmin, isRealUser]);

  // Consume a pending property-share invite (?join=CODE). Runs once now that the
  // user is authenticated: joins the property, then clears the code so a refresh
  // doesn't retry. joinProperty re-hydrates so the shared property appears.
  const joinTried = useRef(false);
  useEffect(() => {
    if (joinTried.current || !loggedIn) return;
    const code = sessionStorage.getItem("pendingJoin");
    if (!code) return;
    joinTried.current = true;
    sessionStorage.removeItem("pendingJoin");
    (async () => {
      const res = await joinProperty(code);
      notify({
        audience: "customer",
        kind: "property_shared",
        title: res.error ? "Couldn't add shared property" : "Property shared with you",
        body: res.error
          ? res.error
          : "You now have access to a property a partner shared. Find it under My properties.",
      });
    })();
  }, [joinProperty, notify, loggedIn]);

  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
    idle(prefetchScreens);
  }, []);

  // scroll container ref — pull-to-refresh only arms when this is at the top.
  const screenRef = useRef<HTMLDivElement | null>(null);

  // Instagram-style swipe pager between the current side's tabs. Only the tab
  // pages (Book/Bookings, Jobs/Calendar/Refer) are swipeable; detail pages
  // (cleaner, job, reviews, confirmed) fall through to the router below.
  const tabs = role === "agent" ? (accountKind === "staff" ? STAFF_TABS : AGENT_TABS) : role === "business" ? BUSINESS_TABS : CUSTOMER_TABS;
  const tabIndex = tabs.indexOf(pathname);
  const onTab = tabIndex !== -1;
  // Play a slide-down exit while keeping the sheet mounted. We flip accountOpen
  // OFF immediately so the island starts rising in sync with the sheet dropping
  // (otherwise the island only animates after the sheet has fully gone).
  const [acctClosing, setAcctClosing] = useState(false);
  // swipe-close drives the sheet's slide-out via an inline transform (continuing
  // from the thumb position), so the sheet must NOT also get the CSS .closing
  // animation (they'd fight). This flag lets the BACKDROP fade + go non-blocking
  // while the sheet slides out under inline control.
  const [swipeClosing, setSwipeClosing] = useState(false);
  function dismissAccount() {
    setAcctClosing(true);
    closeAccount();
    setCloseHidden(false);
    setTimeout(() => setAcctClosing(false), 300);
  }

  // swipe-down-to-dismiss on the account sheet. Driven by DIRECT DOM transform
  // (no React state per frame) so the sheet tracks the thumb 1:1 with no lag.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragStart = useRef<number | null>(null);
  const dragCur = useRef(0);
  function onDragStart(e: React.TouchEvent) {
    dragStart.current = e.touches[0].clientY;
    dragCur.current = 0;
    if (sheetRef.current) sheetRef.current.style.transition = "none"; // follow the finger, no easing
  }
  function onDragMove(e: React.TouchEvent) {
    if (dragStart.current == null || !sheetRef.current) return;
    // clamp to >= 0: dragging back UP past the start just holds at the top
    // (lets the user pull down then change their mind and keep it open).
    const dy = Math.max(0, e.touches[0].clientY - dragStart.current);
    dragCur.current = dy;
    sheetRef.current.style.transform = `translateY(${dy}px)`;
  }
  // stop the browser's own pull-to-refresh / rubber-band fighting the drag.
  // React touch handlers are passive, so this needs a real non-passive listener.
  useEffect(() => {
    const block = (e: TouchEvent) => { if (dragStart.current != null && dragCur.current > 0 && e.cancelable) e.preventDefault(); };
    window.addEventListener("touchmove", block, { passive: false });
    return () => window.removeEventListener("touchmove", block);
  }, []);
  function onDragEnd() {
    if (dragStart.current == null || !sheetRef.current) return;
    dragStart.current = null;
    const el = sheetRef.current;
    const dy = dragCur.current;
    dragCur.current = 0;
    if (dy > 120) {
      // close: glide the sheet out from where the thumb left it, and immediately
      // enter the closing state so the backdrop drops its blur + pointer-events —
      // the screen underneath is usable at once, no wait for the slide to finish.
      el.style.transition = "transform .42s cubic-bezier(.22,.61,.36,1)";
      el.style.transform = "translateY(100%)";
      setSwipeClosing(true);   // fade backdrop + drop pointer-events (screen usable now)
      closeAccount();
      setCloseHidden(false);
      setTimeout(() => { setSwipeClosing(false); el.style.transform = ""; el.style.transition = ""; }, 420);
    } else {
      // cancel / snap back to fully open — gentle settle
      el.style.transition = "transform .34s cubic-bezier(.22,.61,.36,1)";
      el.style.transform = "translateY(0)";
    }
  }

  // Keyboard: focus into the sheet on open, keep Tab inside, Esc closes, focus
  // returns to the opener. Sub-panels (.modal__backdrop) handle their own Tab.
  useEffect(() => {
    if (!accountOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const sheet = sheetRef.current;
      if (!sheet || sheet.querySelector(".modal__backdrop:not(.modal__backdrop--out)")) return;
      if (e.key === "Escape") { e.preventDefault(); dismissAccount(); return; }
      if (e.key !== "Tab") return;
      const items = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const a = document.activeElement;
      if (!sheet.contains(a)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (a === first || a === sheet)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [accountOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Same swipe-down-to-dismiss, but driven from the scrollable body: it only
  // arms when the content is already scrolled to the very top, so a normal
  // scroll still scrolls and only an over-pull at the top closes the sheet.
  const scrollElRef = useRef<HTMLDivElement | null>(null);
  // hide the close arrow once the sheet is scrolled (it overlaps content); show
  // again at the top.
  const [closeHidden, setCloseHidden] = useState(false);
  function onSheetScroll() {
    setCloseHidden((scrollElRef.current?.scrollTop ?? 0) > 8);
  }
  const scrollArmed = useRef(false);
  const scrollY0 = useRef(0);
  function onScrollTouchStart(e: React.TouchEvent) {
    // Only allow swipe-to-close on the main account view. If a sub-panel is open
    // (Rates & availability, Add property, etc. — rendered as .modal__backdrop
    // over the sheet), don't arm the close gesture.
    const subViewOpen = !!document.querySelector(".acctsheet .modal__backdrop:not(.modal__backdrop--out)");
    scrollArmed.current = !subViewOpen && (scrollElRef.current?.scrollTop ?? 0) <= 0;
    scrollY0.current = e.touches[0].clientY;
  }
  function onScrollTouchMove(e: React.TouchEvent) {
    if (!scrollArmed.current) return;
    // if they've scrolled down in the meantime, hand control back to scrolling
    if ((scrollElRef.current?.scrollTop ?? 0) > 0) { scrollArmed.current = false; return; }
    if (dragStart.current == null) {
      // iOS sends every pixel of finger jitter; preventing even one early touchmove
      // cancels native scrolling for the whole gesture, so only take over on a clear pull-down.
      const dy = e.touches[0].clientY - scrollY0.current;
      if (dy < -4) { scrollArmed.current = false; return; }
      if (dy < 10) return;
      onDragStart(e);
    }
    onDragMove(e);
  }
  function onScrollTouchEnd() {
    if (!scrollArmed.current) return;
    scrollArmed.current = false;
    onDragEnd();
  }

  // Hardware/gesture Back closes the top overlay instead of leaving the screen:
  // while any overlay is open we hold one extra history entry (same URL, router
  // state kept so react-router sees no navigation) and pop it to close.
  useEffect(() => {
    const SEL = ".modal__backdrop:not(.modal__backdrop--out), .acctsheet__backdrop:not(.closing), .chatview";
    let held = false;
    const sync = () => {
      const open = !!document.querySelector(SEL);
      if (open && !held) {
        held = true;
        history.pushState({ ...(history.state ?? {}), overlay: true }, "");
      } else if (!open && held) {
        held = false;
        if (history.state?.overlay) history.back();
      }
    };
    const onPop = () => {
      if (!held) return;
      held = false;
      const all = document.querySelectorAll<HTMLElement>(SEL);
      const top = all[all.length - 1];
      if (!top) return;
      if (top.classList.contains("chatview")) top.querySelector<HTMLElement>(".chathead__back")?.click();
      else top.click();
      setTimeout(sync, 0);
    };
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    window.addEventListener("popstate", onPop);
    return () => { mo.disconnect(); window.removeEventListener("popstate", onPop); };
  }, []);

  // On entering the app after login, ALWAYS land on the side's default tab:
  // agents on Jobs, customers (and deactivated agents) on Search. This effect
  // runs once on Shell mount — which only happens on a fresh login/reload, not
  // on a pull-to-refresh re-hydrate (Shell stays mounted there), so it won't
  // yank an in-app user around.
  useEffect(() => {
    nav(role === "agent" ? "/agent/jobs" : role === "business" ? "/business/jobs" : "/book", { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A pick held through sign-up/sign-in: restore the slot and return to that cleaner.
  useEffect(() => {
    // dataReady can come from the splash safety timer before the cleaner list lands
    if (!loggedIn || !guestPick || !dataReady || !cleaners.length) return;
    const base = JSON.parse(sessionStorage.getItem("booking-draft") || "{}");
    const home = addresses[0] ?? null;
    const city = home ? cityFromAddress(home.address) : "";
    sessionStorage.setItem("booking-draft", JSON.stringify(pickToDraft(guestPick, base, home, city)));
    const c = cleaners.find((x) => x.id === guestPick.cleanerId);
    const covers = !c || !city || !c.serviceCities?.length || c.serviceCities.includes(city);
    if (c && !home) sessionStorage.setItem("pick-addhome", "1");
    clearPick();
    // the cleaner profile lives on the customer side; other roles would bounce it
    if (role !== "customer") setRole("customer");
    nav(c && covers ? "/cleaner/" + guestPick.cleanerId : "/cleaners");
  }, [loggedIn, guestPick, dataReady, cleaners.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // agent and business views stay locked until the account is approved
  useEffect(() => {
    if (role === "agent" && !agentUnlocked) setRole("customer");
    if (role === "business" && !companyUnlocked) setRole("customer");
  }, [role, agentUnlocked, companyUnlocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const staffOnboarding = role === "agent" && accountKind === "staff" && agentUnlocked && (needsCleanerConsent || !staffProfileComplete(agentProfile, userPhone));
  // Independent cleaners and company owners re-accept the agreement when its version changes.
  const reconsent = needsCleanerConsent && accountKind !== "staff" &&
    ((role === "agent" && agentUnlocked) || (role === "business" && companyUnlocked));

  function goLive(to: string) {
    markAgentLiveSeen();
    setRole("agent");
    nav(to);
  }

  // Keep the URL on the correct side when the role toggle flips.
  useEffect(() => {
    const onAgent = pathname.startsWith("/agent");
    const onBiz = pathname.startsWith("/business");
    if (role === "agent" && !onAgent) nav("/agent/jobs");
    if (role === "business" && !onBiz && !pathname.startsWith("/messages")) nav("/business/jobs");
    if (role === "customer" && (onAgent || onBiz)) nav("/book");
  }, [role]); // eslint-disable-line react-hooks/exhaustive-deps

  // The Book form draft only lives inside the Book <-> cleaner-list hop. Leaving
  // that flow (any other tab, or switching to the agent side) discards it so the
  // form is fresh next time the customer starts a booking.
  useEffect(() => {
    const inBookFlow = pathname === "/book"
      || pathname.startsWith("/cleaner")   // /cleaners list + /cleaner/:id detail
      || pathname.startsWith("/reviews")   // all-reviews page reached from a cleaner
      || pathname.startsWith("/confirmed"); // post-book confirmation
    if (!inBookFlow) { sessionStorage.removeItem("book-form"); sessionStorage.removeItem("rebook-cleaner"); }
    else if (pathname.startsWith("/confirmed")) sessionStorage.removeItem("rebook-cleaner"); // booking placed
  }, [pathname]);
  // Warm the Rive runtime on a cleaner's page so the booked celebration plays in Rive.
  useEffect(() => { if (pathname.startsWith("/cleaner/") && !reducedMotion()) preloadRive().catch(() => {}); }, [pathname]);
  useEffect(() => {
    if (role !== "customer") { sessionStorage.removeItem("book-form"); sessionStorage.removeItem("rebook-cleaner"); }
  }, [role]);

  // Handle the verify-email redirect (?verified=1|0). On success, refresh the
  // flag (hides the banner) + toast; then strip the param so a refresh is clean.
  const [verifyToast, setVerifyToast] = useState<null | "ok" | "fail">(null);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const v = sp.get("verified");
    if (v == null) return;
    if (v === "1") { void refreshEmailVerified(); setVerifyToast("ok"); }
    else setVerifyToast("fail");
    sp.delete("verified");
    const clean = window.location.pathname + (sp.toString() ? `?${sp}` : "") + window.location.hash;
    window.history.replaceState({}, "", clean);
    const t = setTimeout(() => setVerifyToast(null), 4000);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Support-reply push lands on ?support=1: open the account sheet + the chat.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("support") == null) return;
    openAccount(); openSupport();
    sp.delete("support");
    window.history.replaceState({}, "", window.location.pathname + (sp.toString() ? `?${sp}` : "") + window.location.hash);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!errorToast) return;
    const t = setTimeout(dismissErrorToast, 4000);
    return () => clearTimeout(t);
  }, [errorToast, dismissErrorToast]);

  return (
    <>
      {onTab && role !== "business" && accountKind !== "staff" && <PromoBanner key={role} audience={role === "agent" ? "cleaners" : "customers"} />}
      {onTab ? <AppBar /> : <div className="statusgap" />}
      {!emailVerified && <VerifyBanner onResend={resendVerifyEmail} />}
      {verifyToast && (
        <div className={"verifytoast" + (verifyToast === "ok" ? " verifytoast--ok" : " verifytoast--fail")}
          role={verifyToast === "ok" ? "status" : "alert"}>
          {verifyToast !== "ok" && <FailMascot />}
          {verifyToast === "ok" ? t("Email verified. You're all set.") : t("That verification link is invalid or expired. Tap Resend.")}
        </div>
      )}
      {errorToast && !verifyToast && (
        <div key={errorToast} className="verifytoast verifytoast--fail" role="alert" onClick={dismissErrorToast}><FailMascot />{errorToast}</div>
      )}
      <div className="screen" ref={screenRef}>
        <PullToRefresh onRefresh={refresh} scrollRef={screenRef}>
          {onTab ? (
            // Swipeable tab pages — drag left/right to move between this side's
            // tabs, Instagram-style (finger-tracking, snap on release).
            <SwipePager
              index={tabIndex}
              count={tabs.length}
              onIndexChange={(next) => nav(tabs[next])}
              onProgress={(f) => {
                const r = document.documentElement;
                r.style.setProperty("--swipe", String(f));
                // "dragging" = mid-drag (0 < |f| < 1): suppress the colour
                // transition for 1:1 tracking. At |f|==1 (committed on release)
                // or 0 (rest/cancel) let the transition run so the colour glides
                // to the target in sync with the page settle.
                if (Math.abs(f) > 0 && Math.abs(f) < 1) r.setAttribute("data-dragging", "1");
                else r.removeAttribute("data-dragging");
                // data-swiping = any active swipe incl. the committed settle, used
                // to keep the OLD pill's solid .active background hidden until the
                // route swaps (otherwise it flashes back on for the settle window).
                if (f !== 0) r.setAttribute("data-swiping", "1");
                else r.removeAttribute("data-swiping");
              }}
              renderPage={(i) => TAB_PAGE[tabs[i]]()}
            />
          ) : (
            // Detail / flow pages keep the router + fade transition.
            <div className="fadein" key={pathname}>
              <Suspense fallback={<RouteSkeleton />}>
                <Routes>
                  <Route path="/cleaners" element={<CleanerList />} />
                  <Route path="/cleaner/:id" element={<CleanerDetail />} />
                  <Route path="/reviews/:id" element={<AllReviews />} />
                  <Route path="/confirmed/:id" element={<Confirmed />} />
                  <Route path="/agent/job/:id" element={<JobDetail />} />
                  {/* Messages is a customer swipe-tab, but agents reach a specific
                      thread via this standalone route (e.g. from a JobDetail). */}
                  <Route path="/messages" element={<Messages />} />
                  <Route path="*" element={<Navigate to={role === "agent" ? "/agent/jobs" : role === "business" ? "/business/jobs" : "/book"} replace />} />
                </Routes>
              </Suspense>
            </div>
          )}
        </PullToRefresh>
      </div>
      <TabBar />
      {role === "agent" && !agentLivePending && !reconsent && <><LevelUpOverlay /><BadgeToast /></>}
      {agentLivePending && <AgentLiveModal onJobs={() => goLive("/agent/jobs")} onReferrals={() => goLive("/agent/referrals")} />}
      {staffOnboarding && !supportOpen && <StaffOnboarding onSupport={openSupport} />}
      {reconsent && !agentLivePending && !supportOpen && (
        <ConsentGate
          title={t("Updated Service Provider Agreement")}
          intro={t("We've updated the agreement, including how job alerts work. Please read and accept to keep working.")}
          docIds={CLEANER_DOC_IDS}
          confirmLabel={t("I agree")}
          alertsTick={role === "agent"}
          onCancel={() => setRole("customer")}
          onConfirm={() => recordConsent(CLEANER_DOC_IDS)}
        />
      )}

      {/* Account is a Wolt-style slide-up sheet over the current page, not a
          route, the page you were on stays mounted behind it. */}
      {(accountOpen || acctClosing || swipeClosing) && (
        // Keyed on theme: iOS only re-reads the status-bar colour when a fixed element is added or removed.
        <div key={dark ? "d" : "l"} className="acctsheet__tint" />
      )}
      {(accountOpen || acctClosing || swipeClosing) && (
        <div className={"acctsheet__backdrop" + (acctClosing || swipeClosing ? " closing" : "")} onClick={dismissAccount}>
          <div ref={sheetRef} className={"acctsheet" + (acctClosing ? " closing" : "")} onClick={(e) => e.stopPropagation()}
            role="dialog" aria-modal="true" aria-label={t("Account")} tabIndex={-1}>
            {/* grab handle — drag it down to dismiss (tracks the thumb 1:1) */}
            <div className="acctsheet__grabzone"
              onTouchStart={onDragStart} onTouchMove={onDragMove} onTouchEnd={onDragEnd}>
              <div className={"acctsheet__grab" + (closeHidden ? " hidden" : "")} />
            </div>
            <button className={"acctsheet__close" + (closeHidden ? " hidden" : "")} onClick={dismissAccount} aria-label={t("Close account")}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            <div className="acctsheet__scroll" ref={scrollElRef} onScroll={onSheetScroll}
              onTouchStart={onScrollTouchStart} onTouchMove={onScrollTouchMove} onTouchEnd={onScrollTouchEnd}>
              {guest ? <GuestAccount /> : <Account />}
            </div>
          </div>
        </div>
      )}
      {supportOpen && <SupportChat onClose={closeSupport} />}
      {guest && <GuestGate />}
    </>
  );
}

// One-time offer right after sign-up: register this device for Face ID so the
// next sign-in (after signing out) is a single tap instead of a password.
function BiometricOffer() {
  const { offerBiometric, dismissBiometricOffer, enableBiometric, lastAccount } = useStore();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!offerBiometric || !lastAccount) return null;
  const email = lastAccount.email;
  const label = /Android/i.test(navigator.userAgent || "") ? t("biometric sign-in") : t("Face ID");
  async function turnOn() {
    setErr(""); setBusy(true);
    const res = await enableBiometric(email);
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    dismissBiometricOffer();
  }
  return (
    <div className="modal__backdrop" onClick={() => { if (!busy) dismissBiometricOffer(); }}>
      <div className="modal" onClick={(e) => e.stopPropagation()} aria-labelledby="bio-offer-title" style={{ textAlign: "center" }}>
        <div className="bioscan" style={{ margin: "6px auto 12px", animation: "none" }}>
          <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8" /><path d="M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8" />
            <path d="M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16" /><path d="M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16" />
            <path d="M9 9.5v1" /><path d="M15 9.5v1" /><path d="M9.3 15.2a4 4 0 0 0 5.4 0" />
          </svg>
        </div>
        <h2 id="bio-offer-title" style={{ fontSize: 19, fontWeight: 900, margin: "0 0 6px" }}>{t("Sign in faster next time?")}</h2>
        <p className="sub" style={{ margin: "0 0 16px" }}>
          {t("Turn on {label} to sign back in with one tap after you sign out. You stay signed in when you close the app. You can change this any time in Account.", { label })}
        </p>
        {err && <div className="loginerr" style={{ marginBottom: 12 }}>{err}</div>}
        <button className="btn" onClick={turnOn} disabled={busy}>{busy ? t("Setting up…") : t("Turn on {label}", { label })}</button>
        <div style={{ height: 8 }} />
        <button className="btn secondary" onClick={dismissBiometricOffer} disabled={busy}>{t("Not now")}</button>
      </div>
    </div>
  );
}

function RecoveryScreen() {
  const { finishRecovery } = useStore();
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save() {
    setErr(""); setOk(false);
    if (pw1.length < 6) { setErr(t("Password must be at least 6 characters.")); return; }
    if (pw1 !== pw2) { setErr(t("Passwords don't match.")); return; }
    setBusy(true);
    const res = await finishRecovery(pw1);
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    setOk(true);
  }
  return (
    <div className="screen" style={{ padding: "56px 26px 36px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
      <div style={{ textAlign: "center", marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "center" }}><Mascot mood="idle" size={72} /></div>
        <h1 style={{ fontSize: 22, fontWeight: 900, margin: "12px 0 4px" }}>{t("Set a new password")}</h1>
        <p className="sub">{t("Choose a new password for your account.")}</p>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <label className="flabel" htmlFor="rc-pw1">{t("New password")}</label>
        <div className="pwfield">
          <input id="rc-pw1" className="input" type={show ? "text" : "password"} autoComplete="new-password"
            value={pw1} onChange={(e) => setPw1(e.target.value)} autoFocus />
          <button type="button" className="pwfield__eye" onClick={() => setShow((s) => !s)}>{show ? t("Hide") : t("Show")}</button>
        </div>
        <div style={{ height: 10 }} />
        <label className="flabel" htmlFor="rc-pw2">{t("Confirm new password")}</label>
        <input id="rc-pw2" className="input" type={show ? "text" : "password"} autoComplete="new-password"
          value={pw2} onChange={(e) => setPw2(e.target.value)} />
        {err && <div className="loginerr">{err}</div>}
        {ok && <div className="refapplied" style={{ marginTop: 10 }}>{t("Password updated. Sign in with your new password.")}</div>}
      </div>
      <button className="btn" onClick={save} disabled={busy || ok}>
        {busy ? t("Saving…") : ok ? t("Done") : t("Update password")}
      </button>
    </div>
  );
}

// App-wide modal behaviour, applied to every .modal__backdrop without touching
// each screen: dialog semantics, focus moved in and restored, Tab kept inside,
// and an exit animation (a short-lived inert copy plays the slide-out, since
// React unmounts the real node instantly).
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function useModalBehaviour() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const openers = new WeakMap<Element, Element | null>();
    const live = () => [...document.querySelectorAll<HTMLElement>(".modal__backdrop:not(.modal__backdrop--out)")];
    const onAdded = (bd: HTMLElement) => {
      const dlg = bd.querySelector<HTMLElement>(".modal");
      if (!dlg) return;
      if (!dlg.hasAttribute("role")) dlg.setAttribute("role", "dialog");
      dlg.setAttribute("aria-modal", "true");
      if (!dlg.hasAttribute("tabindex")) dlg.tabIndex = -1;
      // an autoFocus field inside the dialog already has focus — keep it there
      if (dlg.contains(document.activeElement)) return;
      openers.set(bd, document.activeElement);
      dlg.focus({ preventScroll: true });
    };
    const onRemoved = (bd: HTMLElement, parent: Node, next: Node | null) => {
      const prev = openers.get(bd);
      // refocusing a text field would pop the on-screen keyboard back up
      if (prev instanceof HTMLElement && prev.isConnected && !prev.matches("input, textarea, select, [contenteditable]"))
        prev.focus({ preventScroll: true });
      if (reduce.matches || !(parent instanceof HTMLElement) || !parent.isConnected) return;
      const ghost = bd.cloneNode(true) as HTMLElement;
      ghost.classList.add("modal__backdrop--out");
      ghost.setAttribute("inert", "");
      ghost.setAttribute("aria-hidden", "true");
      parent.insertBefore(ghost, next && next.parentNode === parent ? next : null);
      setTimeout(() => ghost.remove(), 240);
    };
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((n) => {
          if (!(n instanceof HTMLElement) || n.classList.contains("modal__backdrop--out")) return;
          if (n.classList.contains("modal__backdrop")) onAdded(n);
          else n.querySelectorAll<HTMLElement>(".modal__backdrop").forEach(onAdded);
        });
        m.removedNodes.forEach((n) => {
          if (n instanceof HTMLElement && n.classList.contains("modal__backdrop") && !n.classList.contains("modal__backdrop--out"))
            onRemoved(n, m.target, m.nextSibling);
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const top = live().pop()?.querySelector<HTMLElement>(".modal");
      if (!top) return;
      const items = [...top.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) { e.preventDefault(); top.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (!top.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === top)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { mo.disconnect(); document.removeEventListener("keydown", onKey); };
  }, []);
}

export default function App() {
  useLang();
  const { loggedIn, guest, inApp, recovering, needsCustomerConsent, splashUp, dark, loginDemo, logout, myUid } = useStore();
  const [invite, setInvite] = useState(() => sessionStorage.getItem("invite-token") || "");
  const [demoSignup, setDemoSignup] = useState(() => sessionStorage.getItem("demo-variant") === "signup");
  useEffect(() => {
    const v = sessionStorage.getItem("demo-variant");
    // signup keeps its flag: a first visit often reloads once when the service worker takes over
    if (v !== "signup") sessionStorage.removeItem("demo-variant");
    if (v === "staff") sessionStorage.removeItem("demo-staff-new");
    if (v === "business" || v === "staff") loginDemo(v);
    else if (v === "new") loginDemo("signup");
    else if ((v === "signup" || invite) && loggedIn) logout();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (loggedIn && demoSignup) { sessionStorage.removeItem("demo-variant"); setDemoSignup(false); } }, [loggedIn, demoSignup]);
  const doneInvite = () => { sessionStorage.removeItem("invite-token"); setInvite(""); };
  const lab = window.location.pathname === "/mascot-lab";
  const branded = (splashUp || !inApp) && !recovering && !lab;
  // Status bar follows the pour: it goes green at once, but only clears once the
  // green layer has drained past the top edge.
  const [barBranded, setBarBranded] = useState(branded);
  useEffect(() => {
    if (branded) { setBarBranded(true); return; }
    const t = setTimeout(() => setBarBranded(false), 620);
    return () => clearTimeout(t);
  }, [branded]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-splash", branded);
  }, [branded]);
  useEffect(() => {
    // iOS paints its solid status bar from the colour it reads at launch, so never brand it green there.
    const ios = "standalone" in navigator;
    const color = barBranded && !ios ? "#073a3b" : dark ? "#0c1619" : "#f6f4ef";
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", color));
  }, [barBranded, dark]);
  useModalBehaviour();
  // Password-reset link landing: show the set-new-password screen above everything.
  if (recovering) return <PhoneFrame><RecoveryScreen /></PhoneFrame>;
  if (lab) return <PhoneFrame><Suspense fallback={null}><MascotLab /></Suspense></PhoneFrame>;

  // The real content tree is ALWAYS mounted; the branded curtain sits on top and
  // slides down to reveal it once the app is ready (splashUp false). Keeping the
  // content mounted under the curtain avoids the unmount/remount flash that used
  // to flicker between the login glide and the app appearing.
  const content = !loggedIn && (invite || !guest)
    ? invite ? <InviteAccept token={invite} onDone={doneInvite} /> : <Login key={demoSignup ? "demo" : "real"} demoSignup={demoSignup} />
    : !loggedIn
      ? <Shell key="guest" />
      : needsCustomerConsent
        ? <ConsentScreen />
        : <><Shell key={myUid ?? ""} /><BiometricOffer /></>;
  return (
    <PhoneFrame>
      {content}
      <UnsubToast />
      <SplashCurtain show={splashUp} toLogin={!loggedIn && !guest && !invite} />
      {/* iOS only re-reads the status-bar colour when a fixed element is added or removed. */}
      {!barBranded && <div key={dark ? "d" : "l"} className="acctsheet__tint" />}
    </PhoneFrame>
  );
}

// Landing from the promo-email unsubscribe link (?unsubscribed=1|0).
function UnsubToast() {
  const [v, setV] = useState(() => new URLSearchParams(window.location.search).get("unsubscribed"));
  useEffect(() => {
    if (v == null) return;
    const sp = new URLSearchParams(window.location.search);
    sp.delete("unsubscribed");
    window.history.replaceState({}, "", window.location.pathname + (sp.toString() ? `?${sp}` : "") + window.location.hash);
    const id = setTimeout(() => setV(null), 6000);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (v == null) return null;
  return (
    <div className={"verifytoast" + (v === "1" ? " verifytoast--ok" : " verifytoast--fail")} onClick={() => setV(null)}>
      {v !== "1" && <FailMascot />}
      {v === "1" ? t("You're unsubscribed from offers and promotions.") : t("That unsubscribe link is invalid.")}
    </div>
  );
}

function FailMascot() {
  return <RiveMascot act="wrongShake" size={34} late={1500} className="verifytoast__msc" fallback={<Mascot mood="sad" size={34} shadow={false} />} />;
}

// The cold-open intro (wave, hop back, name fades in) plays once per page load;
// later raises (sign-in, sign-out) show the settled layout straight away.
let splashIntroPlayed = quietBoot;

const SplashWave = ({ color }: { color: string }) => (
  <svg className="splash__wave" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true">
    <path fill={color} d="M0 0H1200V60Q1050 120 900 60T600 60T300 60T0 60Z" />
  </svg>
);

// Unified full-cover branded curtain. Always mounted on top of the app. It
// appears INSTANTLY (no slide-in — that read as a weird transition) and only
// animates on EXIT: the green curtain pours upward with teal and gold waves
// trailing it, revealing the app. Covers cold-open, sign-in and post-login.
// Lifting onto the sign-in screen uses a different exit (no pour): the green
// dissolves into the identical login backdrop while the sponge and the name
// glide into the spots they hold there, so a signed-out open doesn't show the
// same pour that follows signing in.
function measureMorph(hero: HTMLElement | null, mark: HTMLElement | null, bub: HTMLElement | null) {
  const root = document.querySelector<HTMLElement>(".sx");
  const buddy = root?.querySelector<HTMLElement>(".sx__buddy > .msc");
  const word = root?.querySelector<SVGElement>(".sx__hero > svg");
  const sheet = root?.querySelector<HTMLElement>(".sx__wrap");
  const srcM = hero?.querySelector<HTMLElement>(".msc");
  const srcW = mark?.querySelector<SVGElement>("svg");
  if (!root || !word || !sheet || !mark || !srcW) return false;
  if (hero && (!buddy || !srcM)) return false;
  // measure the login layout at rest, not mid-entrance
  root.classList.add("sx--still");
  const tW = word.getBoundingClientRect(), sr = sheet.getBoundingClientRect(), sheetTop = sr.top;
  const tM = buddy?.getBoundingClientRect();
  root.classList.remove("sx--still");
  root.classList.add("sx--enter");
  if (!hero) root.classList.add("sx--calm");
  // bubbles stay behind the rising sheet: clip their layer at its top edge
  if (bub) {
    const bottom = bub.getBoundingClientRect().bottom;
    bub.style.setProperty("--b0", Math.max(0, bottom - sheetTop - sr.height) + "px");
    bub.style.setProperty("--b1", Math.max(0, bottom - sheetTop) + "px");
  }
  const place = (fly: HTMLElement, src: DOMRect, dst: DOMRect) => {
    const box = fly.getBoundingClientRect();
    const ox = box.left + box.width / 2, oy = box.top + box.height / 2;
    const s = dst.width / src.width;
    const fx = dst.left + dst.width / 2 - ox - s * (src.left + src.width / 2 - ox);
    const fy = dst.top + dst.height / 2 - oy - s * (src.top + src.height / 2 - oy);
    fly.style.setProperty("--fx", fx + "px");
    fly.style.setProperty("--fy", fy + "px");
    fly.style.setProperty("--fs", String(s));
    return { box, oy, fy, s };
  };
  place(mark, srcW.getBoundingClientRect(), tW);
  if (hero && srcM && tM) {
    const h = place(hero, srcM.getBoundingClientRect(), tM);
    // tuck the sponge's lower body behind the sheet edge as it lands, like the buddy
    const cut = h.oy + (sheetTop - h.oy - h.fy) / h.s;
    hero.style.setProperty("--fc", Math.max(0, h.box.bottom - cut) + "px");
  }
  return true;
}

// Signed-out cold open: soap bubbles drift up behind the name instead of the
// mascot waving, so the wave is saved for after signing in.
const bubRnd = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const BUB_N = 16, BUB_PRE = 7;
const BUB = Array.from({ length: BUB_N }, (_, i) => {
  const s = 12 + bubRnd(i, 11) * 30;
  const l = (((i * 7) % BUB_N) + 0.2 + bubRnd(i, 12) * 0.6) / BUB_N * 100;
  const du = 3.4 - ((s - 12) / 30) * 0.7 + bubRnd(i, 14) * 0.5; // bigger bubbles rise a little faster
  // the first few are already on their way up when the curtain appears
  const d = i < BUB_PRE ? -du * (0.15 + bubRnd(i, 18) * 0.55) : ((i - BUB_PRE) / (BUB_N - BUB_PRE)) * 1.3 + bubRnd(i, 13) * 0.1;
  const span = 14 + s * 0.6;
  const x = (k: number) => `${((bubRnd(i, k) - 0.5) * 2 * span).toFixed(0)}px`;
  const sd = 1.1 + bubRnd(i, 16) * 0.8;
  return { s, l, du, d, x1: x(21), x2: x(22), x3: x(23), sw: 3 + bubRnd(i, 15) * 4, sd, sp: -bubRnd(i, 17) * sd };
});
const SPLASH_BUB_END_MS = Math.max(...BUB.map((b) => b.d + b.du)) * 1000;
const SPLASH_BUBBLES = BUB.map((b, i) => (
  <i key={i} className="splash__bw" style={{
    left: `calc(${b.l.toFixed(1)}% - ${(b.s / 2).toFixed(0)}px)`,
    "--d": `${b.d.toFixed(2)}s`, "--du": `${b.du.toFixed(2)}s`,
    "--x1": b.x1, "--x2": b.x2, "--x3": b.x3,
  } as CSSProperties}>
    <i className="splash__bq" style={{
      width: b.s, height: b.s,
      "--sw": `${b.sw.toFixed(1)}px`, "--sd": `${b.sd.toFixed(2)}s`, "--sp": `${b.sp.toFixed(2)}s`,
    } as CSSProperties} />
  </i>
));

function SplashCurtain({ show, toLogin }: { show: boolean; toLogin: boolean }) {
  const [render, setRender] = useState(show);
  const [down, setDown] = useState(!show); // true only during the exit slide
  const [morph, setMorph] = useState(false);
  const [intro] = useState(() => !splashIntroPlayed);
  const [calm, setCalm] = useState(() => intro && toLogin);
  const mountAt = useRef(performance.now());
  const hidOnce = useRef(false);
  const [mood, setMood] = useState<"wave" | "scrub" | "glad">(intro ? "wave" : "scrub");
  const toLoginRef = useRef(toLogin);
  toLoginRef.current = toLogin;
  const heroFly = useRef<HTMLSpanElement>(null);
  const markFly = useRef<HTMLSpanElement>(null);
  const bubFly = useRef<HTMLDivElement>(null);
  useEffect(() => {
    splashIntroPlayed = true;
    document.getElementById("boot-splash")?.remove();
    if (!intro || calm || down) return;
    // Settle into scrub only if the app is still loading; never swap pose mid-exit.
    const t = setTimeout(() => setMood("scrub"), 1700);
    return () => clearTimeout(t);
  }, [intro, calm, down]);
  useEffect(() => {
    if (show) {
      // appear instantly, fully covering — no slide-in transition
      setRender(true);
      setDown(false);
      setMorph(false);
      // bubbles are only for the signed-out cold open; later raises get the mascot
      if (hidOnce.current) setCalm(false);
      return;
    }
    hidOnce.current = true;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (toLoginRef.current && !still && measureMorph(heroFly.current, markFly.current, bubFly.current)) {
      setMorph(true);
      setMood("glad");
      window.dispatchEvent(new CustomEvent("splash-morph", { detail: { calm } }));
    }
    setDown(true);
    // Unmount once the wave pour has finished. Cleanup must clear it, and
    // re-running must re-arm it: a ref latch here used to skip re-arming under
    // StrictMode and left the curtain mounted.
    // calm open: stay mounted (click-through) until the last bubble has risen off screen
    const hold = calm && !still ? Math.max(1000, SPLASH_BUB_END_MS - (performance.now() - mountAt.current) + 100) : 1000;
    const t = setTimeout(() => setRender(false), hold);
    return () => clearTimeout(t);
  }, [show]);
  if (!render) return null;
  return (
    <div
      aria-hidden={down}
      className={"splash" + (intro ? " splash--intro" : "") + (calm ? " splash--calm" : "") + (down ? (morph ? " splash--morph" : " splash--out") : "")}
      style={{ pointerEvents: down ? "none" : "auto" }}
    >
      <div className="splash__layer splash__layer--sun"><SplashWave color="#ffc94d" /></div>
      <div className="splash__layer splash__layer--teal"><SplashWave color="#0e7c7b" /></div>
      {/* flat colour + centred icon mirror Android's native PWA launch screen,
          so the OS splash → curtain handoff is invisible */}
      <div className="splash__layer splash__layer--main"><SplashWave color="#073a3b" />
      <div className="splash__content">
      {calm ? (
        <>
          <div ref={bubFly} className="splash__bubbles" aria-hidden="true">{SPLASH_BUBBLES}</div>
          <div role="status" aria-label={t("Loading")} style={{
            position: "absolute", left: 0, right: 0, top: "50%", transform: "translateY(-50%)",
            display: "flex", justifyContent: "center",
          }}>
            <span ref={markFly} className="splash__fly splash__fly--mark"><span className="splash__mark"><WordmarkGreek height={40} /></span></span>
          </div>
        </>
      ) : <>
      <div aria-hidden="true" style={{
        position: "absolute", left: 0, right: 0, top: "50%",
        // sponge sized/offset to sit exactly where it is inside the 112px launch icon
        transform: "translateY(calc(-50% - 4px))",
        display: "flex", justifyContent: "center", pointerEvents: "none", zIndex: 1,
      }}>
        <span ref={heroFly} className="splash__fly splash__fly--hero"><span className="splash__hero"><Mascot mood={mood} size={97} shadow={false} /></span></span>
      </div>
      <div role="status" aria-label={t("Loading")} style={{
        position: "absolute", left: 0, right: 0, top: "50%",
        transform: "translateY(76px)",
        textAlign: "center", display: "flex", flexDirection: "column",
        alignItems: "center",
      }}>
        <span ref={markFly} className="splash__fly splash__fly--mark"><span className="splash__mark"><WordmarkGreek height={40} /></span></span>
      </div>
      </>}
      </div>
      </div>
    </div>
  );
}
