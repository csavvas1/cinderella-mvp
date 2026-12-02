import EL from "../data/i18n-el";
import { quietReload } from "./boot";

// Strings are keyed by their English text: the source stays readable and a
// missing translation falls back to English instead of a blank or a key name.
// The dictionary is bundled (not lazy) because some labels are built at module
// load, before anything async could finish.
export type Lang = "en" | "el";

const KEY = "cind-lang";

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "el") return saved;
  } catch { /* storage blocked: fall through to the browser language */ }
  return navigator.language?.toLowerCase().startsWith("el") ? "el" : "en";
}

export const lang: Lang = initialLang();
export const LOCALE = lang === "el" ? "el-GR" : "en-GB";
document.documentElement.lang = lang;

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

export function setLang(next: Lang): void {
  if (next === lang) return;
  try { localStorage.setItem(KEY, next); } catch { return; }
  quietReload();
}
