import { createClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

const URL = import.meta.env.VITE_SUPABASE_URL as string;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(URL, ANON, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "cind-admin-auth" },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

let onAuthFail: ((status: number) => void) | null = null;
export function setOnAuthFail(fn: ((status: number) => void) | null) { onAuthFail = fn; }

export async function call<T = Row>(action: string, params: Row = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) { onAuthFail?.(401); throw new ApiError("Not signed in", 401); }
  const r = await fetch(`${URL}/functions/v1/admin-api`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...params, action }),
  });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) onAuthFail?.(r.status);
  if (!r.ok) throw new ApiError(body.error ?? r.statusText, r.status);
  return body as T;
}

export type Period = { kind: "month" | "year"; month?: number; year: number };

export async function downloadStatement(userId: string, type: "expenses" | "earnings", period: Period, prefix = "") {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError("Not signed in", 401);
  const r = await fetch(`${URL}/functions/v1/statements`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, authorization: `Bearer ${token}` },
    body: JSON.stringify({ type, period, userId }),
  });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new ApiError(body.error ?? r.statusText, r.status);
  }
  const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? `${type}.pdf`;
  saveBlob(await r.blob(), prefix + name);
}

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = window.URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => window.URL.revokeObjectURL(a.href), 5000);
}

export function useApi<T = Row>(action: string, params: Row = {}, pollMs = 0) {
  const key = JSON.stringify(params);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    call<T>(action, JSON.parse(key))
      .then((d) => { if (live) { setData(d); setError(null); setUpdatedAt(new Date()); } })
      .catch((e: Error) => { if (live) setError(e.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [action, key, tick]);

  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => { if (!document.hidden) reload(); }, pollMs);
    return () => clearInterval(t);
  }, [pollMs, reload]);

  return { data, error, loading, reload, updatedAt };
}
