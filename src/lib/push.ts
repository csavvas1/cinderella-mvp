import { supabase } from "./supabase";
import { t } from "./i18n";

// Web Push subscription: ask the browser to subscribe this device to push using
// our VAPID public key, then save the subscription to Supabase so the send-push
// Edge Function can deliver notifications even when the app is closed.

const VAPID_PUBLIC = import.meta.env.VITE_VAPID_PUBLIC as string;

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// True if an existing PushSubscription was created with the given VAPID public
// key. Compares the raw applicationServerKey bytes so a rotated key is detected
// and the caller can re-subscribe instead of reusing a doomed subscription.
function subscriptionMatchesKey(sub: PushSubscription, vapidPublic: string): boolean {
  try {
    const opt = sub.options?.applicationServerKey;
    if (!opt) return false; // unknown key → treat as mismatch, force re-subscribe
    const current = urlBase64ToUint8Array(vapidPublic);
    const existing = new Uint8Array(opt as ArrayBuffer);
    if (existing.length !== current.length) return false;
    for (let i = 0; i < current.length; i++) if (existing[i] !== current[i]) return false;
    return true;
  } catch {
    return false;
  }
}

// Ask permission + subscribe + persist. Returns granted state.
export async function enablePush(): Promise<{ granted: boolean; error?: string }> {
  try {
    if (typeof Notification === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      return { granted: false, error: t("Push not supported on this device.") };
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return { granted: false };

    // serviceWorker.ready never resolves if no SW is registered — cap the wait so
    // a misconfigured build surfaces an error instead of hanging silently.
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(t("Service worker not ready — is the PWA registered?"))), 5000)),
    ]);
    if (!VAPID_PUBLIC) return { granted: true, error: "Missing VAPID key (VITE_VAPID_PUBLIC)." };
    // Reuse an existing subscription ONLY if it was created with the CURRENT
    // VAPID key. A sub bound to a rotated/old key keeps failing with a 400
    // VapidPkHashMismatch at the push service (Apple/FCM) and never delivers,
    // so if the key differs we tear it down and re-subscribe with the new key.
    let sub = await reg.pushManager.getSubscription();
    if (sub && !subscriptionMatchesKey(sub, VAPID_PUBLIC)) {
      try { await sub.unsubscribe(); } catch { /* ignore */ }
      sub = null;
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC) as BufferSource,
      });
    }
    await saveSubscription(sub);
    void refreshPushHealth();
    return { granted: true };
  } catch (e) {
    void refreshPushHealth();
    return { granted: false, error: (e as Error).message };
  }
}

// Unsubscribe this device from Web Push and remove its saved subscription so it
// stops receiving notifications. Browser permission stays granted (the user can
// re-enable without another prompt) — we just tear down the subscription.
export async function disablePush(): Promise<{ error?: string }> {
  try {
    if (!("serviceWorker" in navigator)) return {};
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
    setPushHealth("off");
    return {};
  } catch (e) {
    return { error: (e as Error).message };
  }
}

async function saveSubscription(sub: PushSubscription): Promise<boolean> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) return false; // only real signed-in users persist
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
  const { error } = await supabase.from("push_subscriptions").upsert({
    endpoint: json.endpoint,
    user_id: uid,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
  });
  return !error;
}

// Best-effort: if the browser already has a subscription + a session, make sure
// it's saved (e.g. after logging in on a device that granted push before).
export async function syncExistingSubscription() {
  try {
    if (!("serviceWorker" in navigator) || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    // If the existing sub is bound to an old/rotated VAPID key, replace it so we
    // never persist a subscription the push service will reject (400 mismatch).
    if (sub && VAPID_PUBLIC && !subscriptionMatchesKey(sub, VAPID_PUBLIC)) {
      try { await sub.unsubscribe(); } catch { /* ignore */ }
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC) as BufferSource,
      });
    }
    if (sub) await saveSubscription(sub);
  } catch { /* ignore */ }
}

// Blocks accepting a pending job while push is off (the server enforces the
// same). Apple guideline 4.5.4 forbids requiring push in an App Store build —
// flip to false there and rely on the email fallback + soft prompt.
export const AGENT_PUSH_GATE = true;

export type PushHealth = "checking" | "ok" | "off" | "denied" | "unsupported" | "needs_install";

export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

// ok = permission granted AND this device has a subscription AND that endpoint
// is saved for the signed-in user (re-saved if it went missing).
// Test accounts skip the device check: E2E runs block service workers. The
// server still requires a (seeded) push_subscriptions row for them.
const testUserCache = new Map<string, boolean>();
async function isTestUser(uid: string): Promise<boolean> {
  if (!testUserCache.has(uid)) {
    const { data } = await supabase.from("users").select("is_test").eq("id", uid).maybeSingle();
    testUserCache.set(uid, !!(data as { is_test?: boolean } | null)?.is_test);
  }
  return testUserCache.get(uid)!;
}

export async function checkPushHealth(): Promise<PushHealth> {
  try {
    const { data: s0 } = await supabase.auth.getSession();
    if (s0.session && await isTestUser(s0.session.user.id)) return "ok";
    if (isIos() && !isStandalone()) return "needs_install";
    if (typeof Notification === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
    if (Notification.permission === "denied") return "denied";
    if (Notification.permission !== "granted") return "off";
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((res) => setTimeout(() => res(null), 5000)),
    ]);
    if (!reg) return "off";
    let sub = await reg.pushManager.getSubscription();
    if (sub && VAPID_PUBLIC && !subscriptionMatchesKey(sub, VAPID_PUBLIC)) {
      try { await sub.unsubscribe(); } catch { /* ignore */ }
      sub = null;
    }
    if (!sub && VAPID_PUBLIC) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC) as BufferSource,
        });
      } catch { return "off"; }
    }
    if (!sub) return "off";
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) return "ok"; // demo/offline: nothing to persist
    const { data, error } = await supabase.from("push_subscriptions").select("endpoint").eq("endpoint", sub.endpoint).maybeSingle();
    if (!error && data) return "ok";
    return (await saveSubscription(sub)) ? "ok" : "off";
  } catch {
    return "off";
  }
}

let healthState: PushHealth = "checking";
let healthRun: Promise<PushHealth> | null = null;
const healthListeners = new Set<(h: PushHealth) => void>();

export function getPushHealth(): PushHealth { return healthState; }

function setPushHealth(h: PushHealth) {
  healthState = h;
  healthListeners.forEach((fn) => fn(h));
}

export function subscribePushHealth(fn: (h: PushHealth) => void): () => void {
  healthListeners.add(fn);
  return () => { healthListeners.delete(fn); };
}

export function refreshPushHealth(): Promise<PushHealth> {
  if (healthRun) return healthRun;
  healthRun = checkPushHealth().then((h) => {
    healthRun = null;
    setPushHealth(h);
    return h;
  });
  return healthRun;
}
