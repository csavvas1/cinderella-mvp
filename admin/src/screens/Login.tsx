import { FormEvent, useState } from "react";
import { supabase } from "../api";

export default function Login({ notice, clearNotice }: { notice: string | null; clearNotice: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    clearNotice();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setErr(error.message);
    setBusy(false);
  }

  return (
    <div className="center">
      <div className="card login">
        <h1>Cinderella Admin</h1>
        <form onSubmit={submit}>
          <input type="email" placeholder="Email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input type="password" placeholder="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {(err || notice) && <div className="err small">{err || notice}</div>}
          <button className="btn primary" disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="muted small">Admins only.</p>
      </div>
    </div>
  );
}
