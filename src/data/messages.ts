// Canned quick-replies for the chat composer. Never put access details
// (door codes, Wi-Fi, lockbox) here: they ship in the public bundle.
import { t, localized } from "../lib/i18n";

export const QUICK_REPLIES = localized(() => [
  t("Thanks, see you then!"),
  t("Running a few minutes late, sorry!"),
  t("Could we move the time slightly?"),
]);

// Default auto-message template sent when a booking is created. Placeholders:
// {guest} {property} {date} {cleaner} are substituted at send time.
export const DEFAULT_AUTO_TEMPLATE =
  "Hi {guest},\n\nYour booking at {property} on {date} is confirmed. {cleaner} will take care of everything, reach out any time if you need something.\n\nWarm regards,\nThe Cinderella Team";

// Contact details are masked so bookings stay in the app (Airbnb-style).
// Mirrors mask_contact_info() in supabase/messaging.sql, which is the
// authoritative copy applied on insert; keep the two in step.
export const HIDDEN = "[hidden]";
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /(https?:\/\/|www\.)\S+/gi;
const DOMAIN_RE = /\b[A-Za-z0-9-]+\.(com|net|org|cy|gr|io|me|co|uk|eu|info|biz|app|link|ly)\b(\/\S*)?/gi;
const PHONE_RE = /\+?\d[\d ().-]{5,}\d/g;
const DATE_RE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[.:]\d{2} ?- ?\d{1,2}[.:]\d{2})$/;
const APPS_RE = /\b(whats ?app|viber|telegram|instagram|snapchat|wechat|imessage|facetime)\b/gi;

export function maskContact(text: string): string {
  return text
    .replace(EMAIL_RE, HIDDEN)
    .replace(URL_RE, HIDDEN)
    .replace(DOMAIN_RE, HIDDEN)
    .replace(PHONE_RE, (m) => (m.replace(/\D/g, "").length >= 7 && !DATE_RE.test(m) ? HIDDEN : m))
    .replace(APPS_RE, HIDDEN);
}

export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}
