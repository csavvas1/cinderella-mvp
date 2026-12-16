import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/mobile";

export type { CountryCode };
export type PhoneCheck = { ok: true; e164: string } | { ok: false; reason: "invalid" | "fake" };
export type Country = { code: CountryCode; dial: string; name: string };

function looksFake(nn: string, dial: string): boolean {
  if (/^(\d)\1+$/.test(nn)) return true;
  if (nn.length >= 6) {
    let up = true, down = true;
    for (let i = 1; i < nn.length; i++) {
      const step = (Number(nn[i]) - Number(nn[i - 1]) + 10) % 10;
      if (step !== 1) up = false;
      if (step !== 9) down = false;
    }
    if (up || down) return true;
  }
  // Ofcom's range reserved for TV and film
  return dial === "44" && /^7700900\d{3}$/.test(nn);
}

export function validatePhone(raw: string, country: CountryCode = "CY"): PhoneCheck {
  const s = raw.trim().replace(/^00/, "+");
  const digits = s.replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "invalid" };
  const p = parsePhoneNumberFromString(s, country);
  const nn = p ? String(p.nationalNumber) : digits;
  if (looksFake(nn, p ? String(p.countryCallingCode) : getCountryCallingCode(country))) return { ok: false, reason: "fake" };
  if (!p || !p.isValid()) return { ok: false, reason: "invalid" };
  const type = p.getType();
  if (type !== "MOBILE" && type !== "FIXED_LINE_OR_MOBILE") return { ok: false, reason: "invalid" };
  return { ok: true, e164: p.number };
}

export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164, "CY")?.formatInternational() ?? e164;
}

export function countryOf(raw: string): CountryCode | undefined {
  const s = raw.trim().replace(/^00/, "+");
  return s.startsWith("+") ? parsePhoneNumberFromString(s)?.country : undefined;
}

export const callingCode = (c: CountryCode): string => getCountryCallingCode(c);

const namers: Record<string, (c: string) => string> = {};
export function regionName(code: string, locale = "en"): string {
  if (!namers[locale]) {
    try {
      const dn = new Intl.DisplayNames([locale], { type: "region" });
      namers[locale] = (c) => dn.of(c) ?? c;
    } catch {
      namers[locale] = (c) => c;
    }
  }
  return namers[locale](code);
}

const TOP: CountryCode[] = ["CY", "GR", "GB"];
const ALL: Country[] = getCountries().map((code) => ({ code, dial: getCountryCallingCode(code), name: regionName(code) }));

export const COUNTRIES: Country[] = [
  ...TOP.map((c) => ALL.find((x) => x.code === c)!),
  ...ALL.filter((x) => !TOP.includes(x.code)).sort((a, b) => a.name.localeCompare(b.name)),
];

// Country list in the UI language: Cyprus, Greece, UK first, the rest sorted by their local name.
export function countriesIn(locale: string): Country[] {
  if (locale === "en") return COUNTRIES;
  const named = ALL.map((c) => ({ ...c, name: regionName(c.code, locale) }));
  return [
    ...TOP.map((c) => named.find((x) => x.code === c)!),
    ...named.filter((x) => !TOP.includes(x.code)).sort((a, b) => a.name.localeCompare(b.name, locale)),
  ];
}
