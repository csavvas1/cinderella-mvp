import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search as SearchIcon } from "lucide-react";

export default function SearchBox({ initial = "", className = "", autoFocus = false }: { initial?: string; className?: string; autoFocus?: boolean }) {
  const nav = useNavigate();
  const [q, setQ] = useState(initial);
  useEffect(() => setQ(initial), [initial]);
  return (
    <form className={`sbox ${className}`} onSubmit={(e) => { e.preventDefault(); const t = q.trim(); if (t) nav(`/search?q=${encodeURIComponent(t)}`); }}>
      <SearchIcon size={15} />
      <input type="search" enterKeyHint="search" autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Account no, email, phone, ID…" />
    </form>
  );
}
