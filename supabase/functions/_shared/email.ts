// Shared branded email template used by send-email + welcome-email so every
// transactional message looks identical: warm-charcoal wordmark header, white
// body, optional detail card, optional CTA button, muted footer.
import { createClient } from "jsr:@supabase/supabase-js@2";

export const BRAND = "Σιντερέλλα";

// Returns false only when the user explicitly opted OUT of email. Best-effort:
// on any error we default to TRUE so important transactional mail (e.g. account
// verification) is never silently dropped on a transient DB blip.
export async function emailAllowed(
  admin: ReturnType<typeof createClient>,
  userId: string,
): Promise<boolean> {
  try {
    const { data } = await admin.from("users").select("email_notifications").eq("id", userId).maybeSingle();
    return data ? (data as { email_notifications?: boolean }).email_notifications !== false : true;
  } catch { return true; }
}

export interface EmailPayload {
  subject?: string;
  body?: string;               // legacy plain text
  greeting?: string;
  heading?: string;
  intro?: string;
  rows?: { label?: string; value?: string }[];
  cta?: { label?: string; url?: string };
  note?: string;
  preheader?: string;          // inbox preview line
  unsubscribeUrl?: string;     // promo mail only
}

async function unsubSig(uid: string): Promise<string> {
  const secret = Deno.env.get("UNSUBSCRIBE_SECRET") ?? "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`unsub:${uid}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function unsubscribeUrl(uid: string): Promise<string> {
  return `${Deno.env.get("SUPABASE_URL")}/functions/v1/unsubscribe?u=${encodeURIComponent(uid)}&t=${await unsubSig(uid)}`;
}

export async function verifyUnsub(uid: string, token: string): Promise<boolean> {
  if (!Deno.env.get("UNSUBSCRIBE_SECRET") || !uid || !token) return false;
  const want = await unsubSig(uid);
  if (want.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://cinderella-mvp.vercel.app").replace(/\/+$/, "");

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const C = {
  page: "#efebe3", card: "#ffffff", line: "#e7e2d8", soft: "#f6f4ef",
  ink: "#0f1b24", body: "#3d4a54", muted: "#7a858e", teal: "#0e7c7b", tealDark: "#0a6463",
};

// Escaped text → paragraphs; blank line = new paragraph, single newline = <br>, URLs become links.
function paragraphs(s: string, style: string): string {
  return s.trim().split(/\n\s*\n/).map((para) => {
    const html = escapeHtml(para.trim())
      .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:${C.teal};text-decoration:underline;word-break:break-all">${u}</a>`)
      .replace(/\n/g, "<br>");
    return `<p style="${style}">${html}</p>`;
  }).join("");
}

function preheaderText(p: EmailPayload): string {
  return (p.preheader ?? p.intro ?? p.body ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
}

export function renderHtml(p: EmailPayload): string {
  const heading = escapeHtml(p.heading ?? p.subject ?? BRAND);
  const pStyle = `margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.65;color:${C.body}`;
  const greeting = p.greeting ? `<p style="margin:0 0 12px;font-family:${FONT};font-size:15px;line-height:1.6;color:${C.ink};font-weight:600">${escapeHtml(p.greeting)}</p>` : "";
  const intro = p.intro ? paragraphs(p.intro, pStyle) : "";
  const legacyBody = p.body && !p.heading && !p.intro ? paragraphs(p.body, pStyle) : "";

  const rows = (p.rows ?? []).filter((r) => r.label && r.value);
  const card = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.soft};border-radius:12px;margin:8px 0 24px">
         ${rows.map((r, i) => `
         <tr>
           <td style="padding:${i ? "0" : "14px"} 18px ${i === rows.length - 1 ? "14px" : "0"};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
             <td style="padding:9px 12px 9px 0;font-family:${FONT};font-size:13px;color:${C.muted};white-space:nowrap;vertical-align:top;${i ? `border-top:1px solid ${C.line};` : ""}">${escapeHtml(r.label!)}</td>
             <td style="padding:9px 0;font-family:${FONT};font-size:14px;color:${C.ink};font-weight:600;text-align:right;vertical-align:top;${i ? `border-top:1px solid ${C.line};` : ""}">${escapeHtml(r.value!).replace(/\n/g, "<br>")}</td>
           </tr></table></td>
         </tr>`).join("")}
       </table>`
    : "";

  const cta = p.cta?.label && p.cta?.url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 8px">
         <tr><td align="center" bgcolor="${C.teal}" style="border-radius:10px;background:${C.teal}">
           <a href="${escapeHtml(p.cta.url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:700;line-height:1;color:#ffffff;text-decoration:none;border-radius:10px;border:1px solid ${C.tealDark}">${escapeHtml(p.cta.label)}</a>
         </td></tr>
       </table>`
    : "";

  const note = p.note
    ? `<tr><td style="padding:0 32px 28px">${paragraphs(p.note, `margin:0 0 8px;font-family:${FONT};font-size:13px;line-height:1.55;color:${C.muted}`)}</td></tr>`
    : "";

  const link = (href: string, label: string) => `<a href="${escapeHtml(href)}" style="color:${C.muted};text-decoration:underline">${label}</a>`;
  const footerLinks = [link(SITE_URL, `Open ${BRAND}`), ...(p.unsubscribeUrl ? [link(p.unsubscribeUrl, "Unsubscribe from offers")] : [])].join("&nbsp;&nbsp;·&nbsp;&nbsp;");

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${heading}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(preheaderText(p))}&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}">
    <tr><td align="center" style="padding:32px 16px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
        <tr><td align="center" style="padding:0 0 20px">
          <a href="${SITE_URL}" style="text-decoration:none">
            <img src="${SITE_URL}/pwa-192.png" width="52" height="52" alt="" style="display:block;border:0;border-radius:14px;margin:0 auto 10px">
            <span style="font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:-.2px;color:${C.ink}">${BRAND}</span>
          </a>
        </td></tr>
        <tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:16px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="height:4px;background:${C.teal};border-radius:16px 16px 0 0;font-size:0;line-height:0">&nbsp;</td></tr>
            <tr><td style="padding:32px 32px 24px">
              <h1 style="margin:0 0 18px;font-family:${FONT};font-size:23px;line-height:1.3;font-weight:800;letter-spacing:-.4px;color:${C.ink}">${heading}</h1>
              ${greeting}${intro}${legacyBody}${card}${cta}
            </td></tr>
            ${note}
          </table>
        </td></tr>
        <tr><td align="center" style="padding:22px 24px 0;font-family:${FONT};font-size:12px;line-height:1.7;color:${C.muted}">
          <strong style="color:${C.body}">${BRAND}</strong> · Trusted home cleaning in Cyprus<br>
          ${p.unsubscribeUrl ? "You're receiving this because you opted in to offers from" : "You're receiving this because you have an account with"} ${BRAND}.<br>
          ${footerLinks}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export function renderText(p: EmailPayload): string {
  if (p.body && !p.heading && !p.intro) return `${p.body}\n\n${BRAND} · ${SITE_URL}`;
  const lines: string[] = [];
  if (p.heading) lines.push(p.heading, "");
  if (p.greeting) lines.push(p.greeting, "");
  if (p.intro) lines.push(p.intro.trim(), "");
  const rows = (p.rows ?? []).filter((r) => r.label && r.value);
  for (const r of rows) lines.push(`${r.label}: ${r.value}`);
  if (rows.length) lines.push("");
  if (p.cta?.url) lines.push(`${p.cta.label ?? "Open"}: ${p.cta.url}`, "");
  if (p.note) lines.push(p.note.trim(), "");
  lines.push("—", `${BRAND} · Trusted home cleaning in Cyprus`, SITE_URL);
  if (p.unsubscribeUrl) lines.push(`Unsubscribe from offers: ${p.unsubscribeUrl}`);
  return lines.join("\n");
}

const DATE_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
// "2026-12-09" → "Wednesday 9 December"; passes anything else through.
export function fmtDay(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso ?? "";
  return DATE_FMT.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)).replace(",", "");
}

// Send an email. Primary transport is Gmail SMTP (no domain needed — sends to
// any recipient using a Google App Password). Falls back to Resend's REST API
// if Gmail isn't configured. No-ops (ok:true, skipped) when neither is set.
//
// Gmail SMTP secrets: GMAIL_USER, GMAIL_APP_PASSWORD. EMAIL_FROM sets the
// display name/address (defaults to the Gmail address).
export async function sendEmail(to: string, subject: string, p: EmailPayload): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const gmailUser = Deno.env.get("GMAIL_USER") ?? "";
  const gmailPass = (Deno.env.get("GMAIL_APP_PASSWORD") ?? "").replace(/\s+/g, "");
  const from = Deno.env.get("EMAIL_FROM") ?? (gmailUser ? `${BRAND} <${gmailUser}>` : `${BRAND} <onboarding@resend.dev>`);
  const html = renderHtml(p);
  const text = renderText(p);

  // Resend REST API is the PRIMARY transport — it sends clean UTF-8 HTML (the
  // Gmail SMTP path via denomailer garbled the HTML / Greek brand into raw
  // quoted-printable). Resend needs no domain for its onboarding sender.
  const key = Deno.env.get("RESEND_API_KEY") ?? "";
  if (key) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to, subject, text, html,
        ...(p.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${p.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
      }),
    });
    if (res.ok) return { ok: true };
    // fall through to Gmail only if Resend actually failed
    const rErr = await res.text();
    if (!(gmailUser && gmailPass)) return { ok: false, error: `resend: ${rErr}` };
  }

  // fallback: Gmail SMTP (only if no Resend key, or Resend errored)
  if (gmailUser && gmailPass) {
    try {
      const { SMTPClient } = await import("https://deno.land/x/denomailer@1.6.0/mod.ts");
      const client = new SMTPClient({
        connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: gmailUser, password: gmailPass } },
      });
      await client.send({
        from, to, subject,
        content: "text/plain; charset=utf-8",
        html,
        // encoding hint so the HTML part isn't shown raw
        mimeContent: [
          { mimeType: "text/plain; charset=utf-8", content: text, transferEncoding: "quoted-printable" },
          { mimeType: "text/html; charset=utf-8", content: html, transferEncoding: "quoted-printable" },
        ],
      });
      await client.close();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: `gmail-smtp: ${(e as Error).message}` };
    }
  }

  return { ok: true, skipped: true };
}
