import { startRegistration, startAuthentication } from "@simplewebauthn/browser";
import { supabase } from "./supabase";
import { t } from "./i18n";

// Client side of the real Face ID / Touch ID flow. Talks to the `webauthn` Edge
// Function for challenges + verification and drives the browser's WebAuthn
// prompt via @simplewebauthn/browser. See supabase/functions/webauthn/index.ts.

// strip any trailing slash on the base URL so we never build a double-slash
// path (…supabase.co//functions/…), which the functions gateway rejects.
const SB_URL = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const FN_URL = `${SB_URL}/functions/v1/webauthn`;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

async function callFn(action: string, payload: Record<string, unknown>, accessToken?: string) {
  const res = await fetch(FN_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: ANON,
      // registration needs the user's session token; auth flows use the anon key
      authorization: `Bearer ${accessToken ?? ANON}`,
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `webauthn ${action} failed`);
  return data;
}

// True only when the device exposes a platform authenticator (Face ID / Touch ID
// / Windows Hello). Used to hide the Face ID UI where it can't work.
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    if (typeof PublicKeyCredential === "undefined") return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

// Register this device's biometric for the signed-in user. Requires an active
// Supabase session (the Edge Function checks the JWT). Triggers the real Face ID
// / Touch ID prompt. Returns true on success.
export async function registerBiometric(): Promise<boolean> {
  let { data: sess } = await supabase.auth.getSession();
  // proactively refresh so we never send an expired access token (the Edge
  // Function rejects a stale token with "not authenticated")
  try { const r = await supabase.auth.refreshSession(); if (r.data.session) sess = { session: r.data.session }; } catch { /* keep existing */ }
  const token = sess.session?.access_token;
  if (!token) throw new Error(t("Sign in first to enable Face ID."));

  const options = await callFn("register-options", {}, token);
  let attResp;
  try {
    attResp = await startRegistration({ optionsJSON: options });
  } catch (err) {
    // The server excludes already-registered credentials, so if this device is
    // already enrolled the browser throws InvalidStateError ("authenticator was
    // previously registered"). That's not a failure — the device already has a
    // working passkey, so treat it as success and just (re)enable the flag.
    if ((err as { name?: string }).name === "InvalidStateError") return true;
    throw err;
  }
  const verify = await callFn("register-verify", { response: attResp }, token);
  return !!verify.verified;
}

// iOS only goes straight to Face ID when navigator.credentials.get runs inside
// the tap. A network fetch between tap and prompt drops that user activation and
// Safari inserts an extra "Sign in with passkey?" sheet, so the challenge is
// fetched ahead of the tap and consumed synchronously.
const OPTIONS_MAX_AGE_MS = 4 * 60 * 1000; // server challenge TTL is 5 min
type Prefetch = { email: string; at: number; options: Promise<Record<string, unknown>>; ready?: Record<string, unknown> };
let prefetched: Prefetch | null = null;

export function prefetchBiometricOptions(email: string) {
  const options = callFn("auth-options", { email });
  const entry: Prefetch = { email, at: Date.now(), options };
  // keep the resolved value so verifyBiometric can reach the prompt without an await
  options.then((o) => { entry.ready = o; }, () => { if (prefetched === entry) prefetched = null; });
  prefetched = entry;
}

export type BiometricResult = { verified: boolean; tokenHash?: string };
type AuthOptionsJSON = Parameters<typeof startAuthentication>[0]["optionsJSON"];

// Verify the user's biometric for a given email (quick unlock / login). Triggers
// the real Face ID / Touch ID prompt. On success the server also returns a
// one-time token that signs a logged-out device back in.
export async function verifyBiometric(email: string): Promise<BiometricResult> {
  const p = prefetched && prefetched.email === email && Date.now() - prefetched.at < OPTIONS_MAX_AGE_MS ? prefetched : null;
  prefetched = null;
  try {
    // Ready options: call the prompt synchronously, still inside the tap. Any
    // await here (even on a resolved promise) loses the activation on iOS.
    const authResp = await (p?.ready
      ? startAuthentication({ optionsJSON: p.ready as unknown as AuthOptionsJSON })
      : (p?.options ?? callFn("auth-options", { email })).then((o) =>
          startAuthentication({ optionsJSON: o as unknown as AuthOptionsJSON })));
    const verify = await callFn("auth-verify", { email, response: authResp });
    return { verified: !!verify.verified, tokenHash: verify.token_hash };
  } catch (err) {
    // the server keeps one challenge per email, so only re-arm once this attempt is over
    prefetchBiometricOptions(email);
    throw err;
  }
}
