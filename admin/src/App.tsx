import { useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import type { LucideIcon } from "lucide-react";
import { Activity, Building2, CalendarCheck, Flag, LayoutDashboard, LifeBuoy, LogOut, Mail, Megaphone, Menu, Search as SearchIcon, Users, Wallet, X } from "lucide-react";
import { call, setOnAuthFail, supabase } from "./api";
import SearchBox from "./SearchBox";
import Login from "./screens/Login";
import Overview from "./screens/Overview";
import Bookings from "./screens/Bookings";
import BookingDetail from "./screens/BookingDetail";
import UsersList from "./screens/Users";
import UserDetail from "./screens/UserDetail";
import Search from "./screens/Search";
import Reports from "./screens/Reports";
import Support from "./screens/Support";
import GuestSupport from "./screens/GuestSupport";
import System from "./screens/System";
import Announcements from "./screens/Announcements";
import Finance from "./screens/Finance";
import Companies from "./screens/Companies";
import CompanyDetail from "./screens/CompanyDetail";

type Counts = { support: number; refunds: number; reports: number; applications: number; companies: number };

function chime() {
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      const t = ctx.currentTime + i * 0.18;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch { /* audio blocked until first click on the page */ }
}

function useNavCounts(): Counts | null {
  const [c, setC] = useState<Counts | null>(null);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    let live = true;
    const tick = () => call<Counts>("navCounts").then((r) => {
      if (!live) return;
      const total = r.support + r.refunds + r.reports;
      if (prev.current !== null && total > prev.current) chime();
      prev.current = total;
      document.title = total ? `(${total}) Cinderella Admin` : "Cinderella Admin";
      setC(r);
    }).catch(() => {});
    tick();
    const id = setInterval(tick, 15_000);
    return () => { live = false; clearInterval(id); };
  }, []);
  return c;
}

const Badge = ({ n }: { n?: number }) => (n ? <span className="navbadge">{n > 99 ? "99+" : n}</span> : null);

// Thin outline when idle, bolder when active.
const TabIcon = ({ Icon, on }: { Icon: LucideIcon; on: boolean }) => <Icon size={22} strokeWidth={on ? 2.5 : 1.6} />;

const MORE: { to: string; label: string; Icon: LucideIcon; n?: (c: Counts) => number }[] = [
  { to: "/users", label: "Users", Icon: Users, n: (c) => c.applications },
  { to: "/companies", label: "Companies", Icon: Building2, n: (c) => c.companies },
  { to: "/finance", label: "Company finance", Icon: Wallet },
  { to: "/reports", label: "Reports", Icon: Flag, n: (c) => c.reports },
  { to: "/guest-support", label: "Guest support", Icon: Mail },
  { to: "/announcements", label: "Announcements", Icon: Megaphone },
  { to: "/system", label: "System", Icon: Activity },
];

function TabBar({ c, email }: { c: Counts | null; email?: string }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const inMore = MORE.some((m) => pathname.startsWith(m.to));
  const moreN = c ? MORE.reduce((s, m) => s + (m.n?.(c) ?? 0), 0) : 0;
  return (
    <>
      <nav className="tabbar">
        <NavLink to="/" end>{({ isActive }) => <><TabIcon Icon={LayoutDashboard} on={isActive} />Overview<Badge n={c ? c.support + c.refunds + c.reports : 0} /></>}</NavLink>
        <NavLink to="/support">{({ isActive }) => <><TabIcon Icon={LifeBuoy} on={isActive} />Support<Badge n={c?.support} /></>}</NavLink>
        <NavLink to="/bookings">{({ isActive }) => <><TabIcon Icon={CalendarCheck} on={isActive} />Bookings<Badge n={c?.refunds} /></>}</NavLink>
        <NavLink to="/search">{({ isActive }) => <><TabIcon Icon={SearchIcon} on={isActive} />Search</>}</NavLink>
        <button type="button" className={inMore || open ? "active" : ""} onClick={() => setOpen(true)}>
          <TabIcon Icon={Menu} on={inMore || open} />More<Badge n={moreN} />
        </button>
      </nav>
      {open && (
        <div className="modal-bg" onClick={() => setOpen(false)}>
          <div className="modal more" onClick={(e) => e.stopPropagation()}>
            <div className="between mb">
              <h2 style={{ margin: 0 }}>More</h2>
              <button type="button" className="iconbtn" aria-label="Close" onClick={() => setOpen(false)}><X size={20} /></button>
            </div>
            <nav className="morelist">
              {MORE.map(({ to, label, Icon, n }) => (
                <NavLink key={to} to={to}><Icon size={19} /> {label}<Badge n={c && n ? n(c) : 0} /></NavLink>
              ))}
            </nav>
            <div className="between more__foot">
              <span className="muted small">{email}</span>
              <button type="button" className="btn" onClick={signOut}><LogOut size={16} /> Sign out</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// Phone tables turn into cards; each cell gets its column name so CSS can show it as a label.
function useCardTables() {
  useEffect(() => {
    let raf = 0;
    const label = () => {
      raf = 0;
      document.querySelectorAll<HTMLTableElement>(".main table").forEach((t) => {
        const heads = t.tHead?.rows[0]?.cells;
        if (!heads) return;
        const names = Array.from(heads, (h) => h.textContent?.trim() ?? "");
        t.classList.add("cards");
        for (const body of Array.from(t.tBodies)) {
          for (const row of Array.from(body.rows)) {
            let i = 0;
            for (const cell of Array.from(row.cells)) {
              const full = cell.colSpan > 1;
              const name = full ? "" : names[i] ?? "";
              if (name) { if (cell.dataset.label !== name) cell.dataset.label = name; } else delete cell.dataset.label;
              cell.toggleAttribute("data-full", full);
              i += cell.colSpan;
            }
          }
        }
      });
    };
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(label); });
    mo.observe(document.body, { childList: true, subtree: true });
    label();
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
}

function SideNav({ c, email }: { c: Counts | null; email?: string }) {
  return (
    <nav className="side">
      <div className="brand">Cinderella<small>Admin</small></div>
      <SearchBox />
      <NavLink to="/" end><LayoutDashboard size={17} /> Overview<Badge n={c ? c.support + c.refunds + c.reports : 0} /></NavLink>
      <NavLink to="/bookings"><CalendarCheck size={17} /> Bookings<Badge n={c?.refunds} /></NavLink>
      <NavLink to="/users"><Users size={17} /> Users<Badge n={c?.applications} /></NavLink>
      <NavLink to="/companies"><Building2 size={17} /> Companies<Badge n={c?.companies} /></NavLink>
      <NavLink to="/finance"><Wallet size={17} /> Company finance</NavLink>
      <NavLink to="/reports"><Flag size={17} /> Reports<Badge n={c?.reports} /></NavLink>
      <NavLink to="/support"><LifeBuoy size={17} /> Support<Badge n={c?.support} /></NavLink>
      <NavLink to="/guest-support"><Mail size={17} /> Guest support</NavLink>
      <NavLink to="/announcements"><Megaphone size={17} /> Announcements</NavLink>
      <NavLink to="/system"><Activity size={17} /> System</NavLink>
      <div className="spacer" />
      <div className="who">{email}</div>
      <a href="#" onClick={(e) => { e.preventDefault(); signOut(); }}><LogOut size={17} /> Sign out</a>
    </nav>
  );
}

const NO_ACCESS = "This account has no access to the admin dashboard.";
const SESSION_ENDED = "Your session ended. Sign in again.";

// Local scope: leaving the dashboard must not end the same account's app sessions.
const signOut = () => supabase.auth.signOut({ scope: "local" });

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [access, setAccess] = useState<"checking" | "ok" | "error">("checking");
  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const uid = session?.user.id;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    setOnAuthFail((status) => { setNotice(status === 403 ? NO_ACCESS : SESSION_ENDED); signOut(); });
    return () => { data.subscription.unsubscribe(); setOnAuthFail(null); };
  }, []);

  // Nothing renders for a signed-in user until the server confirms they are an admin.
  useEffect(() => {
    if (!uid) return;
    let live = true;
    setAccess("checking");
    call("whoami")
      .then(() => { if (live) { setAccess("ok"); setNotice(null); } })
      .catch((e) => {
        if (!live) return;
        if (e.status !== 401 && e.status !== 403) setAccess("error");
      });
    return () => { live = false; };
  }, [uid, retry]);

  if (session === undefined) return <div className="center muted">Loading…</div>;
  if (!session) return <Login notice={notice} clearNotice={() => setNotice(null)} />;
  if (access === "checking") return <div className="center muted">Checking access…</div>;
  if (access === "error") {
    return (
      <div className="center">
        <div className="card login">
          <h1>Can't reach the server</h1>
          <div className="row">
            <button className="btn primary" onClick={() => setRetry((r) => r + 1)}>Try again</button>
            <button className="btn" onClick={signOut}><LogOut size={16} /> Sign out</button>
          </div>
        </div>
      </div>
    );
  }

  return <Shell email={session.user.email} />;
}

function Shell({ email }: { email?: string }) {
  const c = useNavCounts();
  useCardTables();
  return (
    <div className="layout">
      <SideNav c={c} email={email} />
      <TabBar c={c} email={email} />
      <main className="main">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/bookings" element={<Bookings />} />
          <Route path="/bookings/:id" element={<BookingDetail />} />
          <Route path="/users" element={<UsersList />} />
          <Route path="/users/:id" element={<UserDetail />} />
          <Route path="/search" element={<Search />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/support" element={<Support />} />
          <Route path="/guest-support" element={<GuestSupport />} />
          <Route path="/announcements" element={<Announcements />} />
          <Route path="/broadcasts" element={<Navigate to="/announcements" replace />} />
          <Route path="/system" element={<System />} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/companies" element={<Companies />} />
          <Route path="/companies/:id" element={<CompanyDetail />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
