import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Activity, CalendarCheck, Flag, LayoutDashboard, LogOut, Search as SearchIcon, Users } from "lucide-react";
import { setOnForbidden, supabase } from "./api";
import Login from "./screens/Login";
import Overview from "./screens/Overview";
import Bookings from "./screens/Bookings";
import BookingDetail from "./screens/BookingDetail";
import UsersList from "./screens/Users";
import UserDetail from "./screens/UserDetail";
import Search from "./screens/Search";
import Reports from "./screens/Reports";
import System from "./screens/System";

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

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); if (!s) setForbidden(false); });
    setOnForbidden(() => setForbidden(true));
    return () => { data.subscription.unsubscribe(); setOnForbidden(null); };
  }, []);

  const signOut = () => supabase.auth.signOut();

  if (session === undefined) return <div className="center muted">Loading…</div>;
  if (!session) return <Login />;
  if (forbidden) {
    return (
      <div className="center">
        <div className="card login">
          <h1>Not an admin</h1>
          <p className="muted">{session.user.email} is not on the admin list.</p>
          <button className="btn" onClick={signOut}><LogOut size={16} /> Sign out</button>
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
        <NavLink to="/reports"><Flag size={17} /> Reports</NavLink>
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
          <Route path="/system" element={<System />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
