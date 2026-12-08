import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Activity, CalendarCheck, Flag, LayoutDashboard, LogOut, Megaphone, Search as SearchIcon, UserCheck, Users, Wallet } from "lucide-react";
import { call, setOnAuthFail, supabase } from "./api";
import Login from "./screens/Login";
import Overview from "./screens/Overview";
import Bookings from "./screens/Bookings";
import BookingDetail from "./screens/BookingDetail";
import UsersList from "./screens/Users";
import UserDetail from "./screens/UserDetail";
import Search from "./screens/Search";
import Reports from "./screens/Reports";
import System from "./screens/System";
import Broadcasts from "./screens/Broadcasts";
import Finance from "./screens/Finance";
import Applications from "./screens/Applications";

function SearchBox() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  return (
    <form className="sbox" onSubmit={(e) => { e.preventDefault(); const t = q.trim(); if (t) nav(`/search?q=${encodeURIComponent(t)}`); }}>
      <SearchIcon size={15} />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Account no, email, phone, ID…" />
    </form>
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

  return (
    <div className="layout">
      <nav className="side">
        <div className="brand">Cinderella<small>Admin</small></div>
        <SearchBox />
        <NavLink to="/" end><LayoutDashboard size={17} /> Overview</NavLink>
        <NavLink to="/bookings"><CalendarCheck size={17} /> Bookings</NavLink>
        <NavLink to="/users"><Users size={17} /> Users</NavLink>
        <NavLink to="/applications"><UserCheck size={17} /> Applications</NavLink>
        <NavLink to="/finance"><Wallet size={17} /> Company finance</NavLink>
        <NavLink to="/reports"><Flag size={17} /> Reports</NavLink>
        <NavLink to="/broadcasts"><Megaphone size={17} /> Broadcasts</NavLink>
        <NavLink to="/system"><Activity size={17} /> System</NavLink>
        <div className="spacer" />
        <div className="who">{session.user.email}</div>
        <a href="#" onClick={(e) => { e.preventDefault(); signOut(); }}><LogOut size={17} /> Sign out</a>
      </nav>
      <main className="main">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/bookings" element={<Bookings />} />
          <Route path="/bookings/:id" element={<BookingDetail />} />
          <Route path="/users" element={<UsersList />} />
          <Route path="/users/:id" element={<UserDetail />} />
          <Route path="/search" element={<Search />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/broadcasts" element={<Broadcasts />} />
          <Route path="/system" element={<System />} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/applications" element={<Applications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
