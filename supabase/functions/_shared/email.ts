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

export function renderHtml(p: EmailPayload): string {
  const heading = escapeHtml(p.heading ?? p.subject ?? BRAND);
  const greeting = p.greeting ? `<p style="margin:0 0 6px;font-size:15px;color:#14151a">${escapeHtml(p.greeting)}</p>` : "";
  const intro = p.intro ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#3a3b42">${escapeHtml(p.intro)}</p>` : "";

  const rows = (p.rows ?? []).filter((r) => r.label && r.value);
  const card = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e7e8ee;border-radius:14px;overflow:hidden;margin:0 0 22px">
         ${rows.map((r, i) => `
           <tr style="${i ? "border-top:1px solid #f0f1f5" : ""}">
             <td style="padding:12px 16px;font-size:13px;color:#6b7280;font-weight:600;white-space:nowrap;vertical-align:top">${escapeHtml(r.label!)}</td>
             <td style="padding:12px 16px;font-size:14px;color:#14151a;font-weight:600;text-align:right">${escapeHtml(r.value!)}</td>
           </tr>`).join("")}
       </table>`
    : "";

  const cta = p.cta?.label && p.cta?.url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
         <tr><td style="border-radius:12px;background:#4f46e5">
           <a href="${escapeHtml(p.cta.url)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px">${escapeHtml(p.cta.label)}</a>
         </td></tr>
       </table>`
    : "";

  const legacyBody = p.body && !p.heading
    ? `<div style="font-size:15px;line-height:1.55;color:#3a3b42">${escapeHtml(p.body).replace(/\n/g, "<br>")}</div>`
    : "";

  const note = p.note ? `<p style="margin:0 0 6px;font-size:12.5px;color:#9aa0ad;line-height:1.5">${escapeHtml(p.note)}</p>` : "";

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f2f3f7">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f3f7;padding:24px 0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(20,21,26,0.06)">
        <tr><td style="background:#0d0d0f;padding:26px 28px;text-align:center">
          <span style="font-family:'Segoe Script','Bradley Hand',cursive;font-size:30px;font-weight:700;color:#ffffff;letter-spacing:.5px">${BRAND}</span>
        </td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 14px;font-size:20px;font-weight:800;letter-spacing:-.3px;color:#14151a;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">${heading}</h1>
          ${greeting}${intro}${legacyBody}${card}${cta}
        </td></tr>
        <tr><td style="padding:18px 28px 26px;border-top:1px solid #f0f1f5">
          ${note}
          <p style="margin:0;font-size:12px;color:#9aa0ad;line-height:1.5;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">
            ${BRAND} · Cyprus<br>
            You’re receiving this because you have an account with ${BRAND}.${p.unsubscribeUrl ? `<br><a href="${escapeHtml(p.unsubscribeUrl)}" style="color:#9aa0ad;text-decoration:underline">Unsubscribe from offers and promotions</a>` : ""}
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export function renderText(p: EmailPayload): string {
  if (p.body && !p.heading) return p.body;
  const lines: string[] = [];
  if (p.greeting) lines.push(p.greeting);
  if (p.heading) lines.push(p.heading);
  if (p.intro) lines.push("", p.intro);
  for (const r of p.rows ?? []) if (r.label && r.value) lines.push(`${r.label}: ${r.value}`);
  if (p.cta?.url) lines.push("", `${p.cta.label ?? "Open"}: ${p.cta.url}`);
  if (p.note) lines.push("", p.note);
  lines.push("", `${BRAND} · Cyprus`);
  if (p.unsubscribeUrl) lines.push(`Unsubscribe from offers and promotions: ${p.unsubscribeUrl}`);
  return lines.join("\n");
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
