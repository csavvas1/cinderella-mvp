import { useSyncExternalStore } from "react";
import EL from "../data/i18n-el";

// Strings are keyed by their English text: the source stays readable and a
// missing translation falls back to English instead of a blank or a key name.
// Switching language re-renders in place (no reload): `lang`/`LOCALE` are live
// bindings, and module-level label lists are wrapped in localized().
export type Lang = "en" | "el";

const KEY = "cind-lang";

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "el") return saved;
  } catch { /* storage blocked: fall through to the browser language */ }
  return navigator.language?.toLowerCase().startsWith("el") ? "el" : "en";
}

const localeOf = (l: Lang) => (l === "el" ? "el-GR" : "en-GB");
export let lang: Lang = initialLang();
export let LOCALE = localeOf(lang);
document.documentElement.lang = lang;

let version = 0;
const listeners = new Set<() => void>();

export function t(text: string, vars?: Record<string, string | number>): string {
  const out = lang === "el" ? EL[text] ?? text : text;
  if (!vars) return out;
  return out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

// Count-dependent wording: tn(n, "{n} job", "{n} jobs"). Greek uses the same
// one/other split as English, so the two English forms are both dictionary keys.
export function tn(n: number, one: string, other: string, vars?: Record<string, string | number>): string {
  return t(n === 1 ? one : other, { n, ...vars });
}

// "2026-12-04" -> "Fri 4 Dec" (or "4 Dec 2026" with withYear). Parsed as local
// midnight so the day never shifts by timezone; unparseable input passes through.
// Pass "en-GB" for text sent to another user (notifications, thread titles):
// that text is English, so a Greek sender's date must not be Greek inside it.
export function fmtDate(iso: string | undefined | null, withYear = false, locale = LOCALE): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale, withYear
    ? { day: "numeric", month: "short", year: "numeric" }
    : { weekday: "short", day: "numeric", month: "short" });
}

export function setLang(next: Lang): void {
  if (next === lang) return;
  try { localStorage.setItem(KEY, next); } catch { /* still switch for this session */ }
  lang = next;
  LOCALE = localeOf(next);
  document.documentElement.lang = next;
  version++;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
// Re-render on language change; App calls this so the whole tree refreshes.
export function useLang(): Lang { return useSyncExternalStore(subscribe, () => lang); }

// A module-level object/array of translated labels that rebuilds itself after a
// language switch. Reads go through a proxy, so call sites stay unchanged.
export function localized<T extends object>(make: () => T): T {
  let cur = make(), at = version;
  const now = () => { if (at !== version) { cur = make(); at = version; } return cur; };
  const isArr = Array.isArray(cur);
  return new Proxy((isArr ? [] : {}) as T, {
    get: (_, p) => Reflect.get(now(), p),
    has: (_, p) => Reflect.has(now(), p),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor: (_, p) => {
      const d = Reflect.getOwnPropertyDescriptor(now(), p);
      if (d && !(isArr && p === "length")) d.configurable = true;
      return d;
    },
  });
}
