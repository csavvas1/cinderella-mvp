import { cleanup, env, rest } from "./db";

export default async function globalTeardown() {
  await cleanup();
  await rest("DELETE", `consents?user_id=eq.${env.customer.id}`);
}
