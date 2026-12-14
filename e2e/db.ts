import { CLEANER_DOC_IDS, CUSTOMER_DOC_IDS, LEGAL_DOCS } from "../src/data/legal";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} (set E2E_ENV_FILE)`);
  return v;
}

export const env = {
  get url() { return need("E2E_SUPABASE_URL"); },
  get key() { return need("E2E_SERVICE_ROLE_KEY"); },
  customer: {
    get email() { return need("E2E_CUSTOMER_EMAIL"); },
    get password() { return need("E2E_CUSTOMER_PASSWORD"); },
    get id() { return need("E2E_CUSTOMER_ID"); },
  },
  cleaner: {
    get email() { return need("E2E_CLEANER_EMAIL"); },
    get password() { return need("E2E_CLEANER_PASSWORD"); },
    get id() { return need("E2E_CLEANER_ID"); },
  },
};

// Service-role REST: bypasses RLS, only ever touches the two is_test accounts.
export async function rest(method: string, pathAndQuery: string, body?: unknown, prefer?: string) {
  const res = await fetch(`${env.url}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: env.key,
      Authorization: `Bearer ${env.key}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathAndQuery.split("?")[0]} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

export async function cleanup() {
  const c = env.customer.id;
  const a = env.cleaner.id;
  const both = `(${c},${a})`;
  await rest("DELETE", `notifications?user_id=in.${both}`);
  await rest("DELETE", `message_threads?or=(customer_id.in.${both},cleaner_id.in.${both})`);
  await rest("DELETE", `bookings?or=(user_id.in.${both},cleaner_id.in.${both})`);
  await rest("DELETE", `jobs?or=(customer_uid.in.${both},cleaner_uid.in.${both})`);
  await rest("DELETE", `addresses?user_id=eq.${c}`);
  await rest("DELETE", `companies?owner_id=eq.${c}`);
}

export async function resetFixtures() {
  await cleanup();
  const c = env.customer.id;
  const a = env.cleaner.id;
  const version = (id: string) => LEGAL_DOCS.find((d) => d.id === id)!.version;

  // The cleaner must be approved to appear in public_agents.
  await rest("PATCH", `users?id=eq.${a}&is_test=eq.true`, { agent_status: "approved" });

  // Customer starts without consents so the consent screen is exercised.
  await rest("DELETE", `consents?user_id=eq.${c}`);
  await rest(
    "POST",
    "consents?on_conflict=user_id,doc_id",
    [...CUSTOMER_DOC_IDS, ...CLEANER_DOC_IDS].map((doc_id) => ({ user_id: a, doc_id, version: version(doc_id) })),
    "resolution=merge-duplicates",
  );
  await rest("POST", "addresses", {
    user_id: c,
    nickname: "E2E Flat",
    address: "1 Test Street, Nicosia",
    property_type: "apartment",
    bedrooms: 2,
    bathrooms: 1,
    kitchens: 1,
    common_rooms: 1,
  });
}
