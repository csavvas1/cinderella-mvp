import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useStore } from "../context/AppStore";
import { t } from "../lib/i18n";
import { useTeam } from "../screens/business/shared";

// Mounted only for business accounts: other roles have no team to fetch.
function TeamBadge() {
  const n = useTeam().data?.requests.length ?? 0;
  return n > 0 ? <span className="notifbadge notifbadge--ondark">{n > 9 ? "9+" : n}</span> : null;
}

// Clean line icons (Instagram/Facebook style). `filled` renders the active state.
function Icon({ name, filled }: { name: string; filled: boolean }) {
  const s = { fill: filled ? "currentColor" : "none", stroke: "currentColor", strokeWidth: filled ? 0 : 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const P = (d: string) => <path d={d} {...s} />;
  switch (name) {
    case "search": // Book (magnifier)
      return <svg viewBox="0 0 24 24" width="24" height="24"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M20 20l-3.2-3.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>;
    case "search-wolt": // Wolt-style chunky magnifier (bolder rings + thick handle)
      return <svg viewBox="0 0 24 24" width="24" height="24"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.6" /><path d="M19.5 19.5l-4-4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" /></svg>;
    case "earn": // wallet — earnings (work + referral)
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H17a2 2 0 0 1 2 2v.5H5.5A2.5 2.5 0 0 1 3 7.5Z" fill="currentColor" /><rect x="3" y="7" width="18" height="12.5" rx="2.5" fill="currentColor" /><circle cx="16.5" cy="13.5" r="1.6" fill="#fff" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H16a2 2 0 0 1 2 2" /><rect x="3" y="8" width="18" height="12" rx="2.5" /><circle cx="16.5" cy="14" r="1.4" fill="currentColor" stroke="none" /></svg>;
    case "calendar":
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><rect x="3" y="4.5" width="18" height="16" rx="3" fill="currentColor" /><path d="M8 2.5v4M16 2.5v4" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" /><rect x="3" y="8.5" width="18" height="1.6" fill="#fff" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="3" /><path d="M8 2.5v4M16 2.5v4M3 9h18" /></svg>;
    case "messages": // two overlapping chat bubbles
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h9A2.5 2.5 0 0 1 17 6.5v4A2.5 2.5 0 0 1 14.5 13H8l-3.5 3v-3H5.5A2.5 2.5 0 0 1 3 10.5Z" fill="currentColor" /><path d="M9 15.5v.5A2.5 2.5 0 0 0 11.5 18.5H16l3.5 3v-3h.5A2.5 2.5 0 0 0 22.5 16v-4a2.5 2.5 0 0 0-2.5-2.5H19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h9A2.5 2.5 0 0 1 17 6.5v4A2.5 2.5 0 0 1 14.5 13H8l-3.5 3v-3H5.5A2.5 2.5 0 0 1 3 10.5Z" /><path d="M9 16A2.5 2.5 0 0 0 11.5 18.5H16l3.5 3v-3h.5A2.5 2.5 0 0 0 22.5 16v-4a2.5 2.5 0 0 0-2.5-2.5H19.5" /></svg>;
    case "user": // Account
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="8" r="4" fill="currentColor" /><path d="M4 20c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5Z" fill="currentColor" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 20c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5" /></svg>;
    case "jobs": // Agent jobs (briefcase)
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><rect x="3" y="7.5" width="18" height="12" rx="2.5" fill="currentColor" /><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5" fill="none" stroke="currentColor" strokeWidth="1.9" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="7.5" width="18" height="12" rx="2.5" /><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3 12h18" /></svg>;
    case "refer": // Refer (gift)
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><rect x="3.5" y="9" width="17" height="11" rx="2" fill="currentColor" /><path d="M3 8h18v3H3z" fill="currentColor" /><path d="M12 8v12" stroke="#fff" strokeWidth="1.6" /><path d="M12 8c-1.5-3-5-3-5-1s2.5 1 5 1Zm0 0c1.5-3 5-3 5-1s-2.5 1-5 1Z" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="9" width="17" height="11" rx="2" /><path d="M3 9h18v3H3zM12 9v11M12 9c-1.5-3-5-3-5-1s2.5 1 5 1Zm0 0c1.5-3 5-3 5-1s-2.5 1-5 1Z" /></svg>;
    case "team": // Business team (two people)
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><circle cx="9" cy="8" r="3.4" fill="currentColor" /><path d="M2.5 19.5c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6Z" fill="currentColor" /><circle cx="17" cy="8.8" r="2.7" fill="currentColor" /><path d="M16.6 13.4c2.8.2 4.9 2.3 4.9 5.6h-4.3" fill="currentColor" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.4" /><path d="M2.5 19.5c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6Z" /><circle cx="17" cy="8.8" r="2.7" /><path d="M16.6 13.4c2.8.2 4.9 2.3 4.9 5.6h-4.3" /></svg>;
    default:
      return null;
  }
}

// Account is reached via the top-left profile icon (see AppBar), not a bottom
// tab — so both sides show only their core navigation here.
const AGENT_TABS = [
  { to: "/agent/jobs", ic: "jobs", label: "Jobs" },
  { to: "/agent/calendar", ic: "calendar", label: "Calendar" },
  { to: "/agent/referrals", ic: "refer", label: "Refer" },
];

export default function TabBar() {
  const { role, accountOpen, agentBadge, customerBadge, unreadMessages, accountKind } = useStore();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const agent = role === "agent";
  const isActive = (to: string) => pathname === to || pathname.startsWith(to + "/");

  // Rise the island up from the bottom when the account sheet closes (the page
  // behind — Book/Jobs — comes back into view), Wolt-style.
  const [islandAnim, setIslandAnim] = useState(false);
  const prevOpen = useRef(accountOpen);
  useEffect(() => {
    if (prevOpen.current && !accountOpen) {
      setIslandAnim(true);
      const t = setTimeout(() => setIslandAnim(false), 420);
      prevOpen.current = accountOpen;
      return () => clearTimeout(t);
    }
    prevOpen.current = accountOpen;
  }, [accountOpen]);

  // Note: no role-switch animation — the island changes width (Customer has 2
  // buttons, Agent has 3), so any transform-based swap reflows mid-motion and
  // looks janky. An instant swap is cleaner. Account-close rise + tap feedback
  // remain.

  // scroll the current page back to the top (used when tapping the pill for the
  // page you're already on, so the tap isn't a dead no-op)
  function scrollTop() {
    document.querySelector(".screen")?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Icon pop fires ONLY on a real tab tap (not on the account-close rise or any
  // other re-render). `popped` names the button whose icon should pop right now.
  const [popped, setPopped] = useState<string | null>(null);
  function tap(key: string, go: () => void) {
    setPopped(key);
    setTimeout(() => setPopped((k) => (k === key ? null : k)), 400);
    go();
  }
  const popCls = (key: string) => (popped === key ? " wolt__pop" : "");

  function customerContent() {
    const calActive = isActive("/bookings");
    const msgActive = isActive("/messages");
    const bookActive = !calActive && !msgActive;
    // active tab index (Search=0, Calendar=1, Messages=2)
    const activeIdx = msgActive ? 2 : calActive ? 1 : 0;
    const rel = (i: number) => i - activeIdx;
    return (
      <>
        <button data-rel={rel(0)} aria-current={bookActive ? "page" : undefined} className={"wolt__pill" + (bookActive ? " active" : "") + popCls("c-book")}
          onClick={() => tap("c-book", () => (isActive("/book") ? scrollTop() : nav("/book")))}>
          <span className="ic"><Icon name="search-wolt" filled /></span>
          <span>{t("Search")}</span>
        </button>
        <button data-rel={rel(1)} aria-current={calActive ? "page" : undefined} className={"wolt__round wolt__round--badged" + (calActive ? " active" : "") + popCls("c-cal")} onClick={() => tap("c-cal", () => nav("/bookings"))} aria-label={t("Calendar")} title={t("Calendar")}>
          <span className="ic"><Icon name="calendar" filled={false} /></span>
          {customerBadge > 0 && <span className="notifbadge notifbadge--ondark">{customerBadge > 9 ? "9+" : customerBadge}</span>}
        </button>
        <button data-rel={rel(2)} aria-current={msgActive ? "page" : undefined} className={"wolt__round wolt__round--badged" + (msgActive ? " active" : "") + popCls("c-msg")} onClick={() => tap("c-msg", () => nav("/messages"))} aria-label={t("Messages")} title={t("Messages")}>
          <span className="ic"><Icon name="messages" filled={false} /></span>
          {unreadMessages > 0 && <span className="notifbadge notifbadge--ondark">{unreadMessages > 9 ? "9+" : unreadMessages}</span>}
        </button>
      </>
    );
  }

  function agentContent() {
    const jobsActive = isActive("/agent/jobs");
    const calActive = isActive("/agent/calendar");
    const msgActive = isActive("/messages");
    const referActive = isActive("/agent/referrals");
    // active tab index (Jobs=0, Calendar=1, Messages=2, Refer=3). EXACT offset
    // (not clamped) so only the immediate neighbour (rel ±1) fills on a swipe.
    const activeIdx = referActive ? 3 : msgActive ? 2 : calActive ? 1 : 0;
    const rel = (i: number) => i - activeIdx;
    return (
      <>
        <button data-rel={rel(0)} aria-current={jobsActive ? "page" : undefined} className={"wolt__pill wolt__pill--agent wolt__pill--badged" + (jobsActive ? " active" : "") + popCls("a-jobs")}
          onClick={() => tap("a-jobs", () => (jobsActive ? scrollTop() : nav("/agent/jobs")))}>
          <span className="ic"><Icon name="jobs" filled /></span>
          <span>{t("Jobs")}</span>
          {agentBadge > 0 && <span className="notifbadge notifbadge--ondark">{agentBadge > 9 ? "9+" : agentBadge}</span>}
        </button>
        <button data-rel={rel(1)} aria-current={calActive ? "page" : undefined} className={"wolt__round" + (calActive ? " active" : "") + popCls("a-cal")} onClick={() => tap("a-cal", () => nav("/agent/calendar"))} aria-label={t("Calendar")} title={t("Calendar")}>
          <span className="ic"><Icon name="calendar" filled={false} /></span>
        </button>
        <button data-rel={rel(2)} aria-current={msgActive ? "page" : undefined} className={"wolt__round wolt__round--badged" + (msgActive ? " active" : "") + popCls("a-msg")} onClick={() => tap("a-msg", () => nav("/messages"))} aria-label={t("Messages")} title={t("Messages")}>
          <span className="ic"><Icon name="messages" filled={false} /></span>
          {unreadMessages > 0 && <span className="notifbadge notifbadge--ondark">{unreadMessages > 9 ? "9+" : unreadMessages}</span>}
        </button>
        {accountKind !== "staff" && <button data-rel={rel(3)} aria-current={referActive ? "page" : undefined} className={"wolt__round" + (referActive ? " active" : "") + popCls("a-earn")} onClick={() => tap("a-earn", () => nav("/agent/referrals"))} aria-label={t("Earnings")} title={t("Earnings")}>
          <span className="ic"><Icon name="earn" filled={false} /></span>
        </button>}
      </>
    );
  }

  function businessContent() {
    const jobsActive = isActive("/business/jobs");
    const calActive = isActive("/business/calendar");
    const msgActive = isActive("/messages");
    const teamActive = isActive("/business/team");
    // active tab index (Jobs=0, Calendar=1, Messages=2, Team=3)
    const activeIdx = teamActive ? 3 : msgActive ? 2 : calActive ? 1 : 0;
    const rel = (i: number) => i - activeIdx;
    return (
      <>
        <button data-rel={rel(0)} aria-current={jobsActive ? "page" : undefined} className={"wolt__pill wolt__pill--agent" + (jobsActive ? " active" : "") + popCls("b-jobs")}
          onClick={() => tap("b-jobs", () => (jobsActive ? scrollTop() : nav("/business/jobs")))}>
          <span className="ic"><Icon name="jobs" filled /></span>
          <span>{t("Jobs")}</span>
        </button>
        <button data-rel={rel(1)} aria-current={calActive ? "page" : undefined} className={"wolt__round" + (calActive ? " active" : "") + popCls("b-cal")} onClick={() => tap("b-cal", () => nav("/business/calendar"))} aria-label={t("Calendar")} title={t("Calendar")}>
          <span className="ic"><Icon name="calendar" filled={false} /></span>
        </button>
        <button data-rel={rel(2)} aria-current={msgActive ? "page" : undefined} className={"wolt__round wolt__round--badged" + (msgActive ? " active" : "") + popCls("b-msg")} onClick={() => tap("b-msg", () => nav("/messages"))} aria-label={t("Messages")} title={t("Messages")}>
          <span className="ic"><Icon name="messages" filled={false} /></span>
          {unreadMessages > 0 && <span className="notifbadge notifbadge--ondark">{unreadMessages > 9 ? "9+" : unreadMessages}</span>}
        </button>
        <button data-rel={rel(3)} aria-current={teamActive ? "page" : undefined} className={"wolt__round wolt__round--badged" + (teamActive ? " active" : "") + popCls("b-team")} onClick={() => tap("b-team", () => nav("/business/team"))} aria-label={t("Team")} title={t("Team")}>
          <span className="ic"><Icon name="team" filled={false} /></span>
          <TeamBadge />
        </button>
      </>
    );
  }

  // current island: rise up when the account sheet closes
  const enterAnim = islandAnim ? " woltrise" : "";

  if (pathname.startsWith("/cleaner/")) return null;

  return (
    <nav className={"wolt" + enterAnim} aria-label={t("Main")}>
      {agent ? agentContent() : role === "business" ? businessContent() : customerContent()}
    </nav>
  );
}
