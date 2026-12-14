import { expect, type Page } from "@playwright/test";

export async function signIn(page: Page, user: { email: string; password: string }) {
  await page.addInitScript(() => localStorage.setItem("cind-lang", "en"));
  await page.addLocatorHandler(page.getByRole("button", { name: "Not now" }), async (b) => { await b.click(); });
  const prefs = page.locator(".modal", { hasText: "Your preferences" });
  await page.addLocatorHandler(prefs, async (m) => { await m.getByRole("button", { name: "Continue", exact: true }).click(); });
  // "You're live" is remembered per device, so every fresh browser context sees it.
  const live = page.locator(".modal", { hasText: "You're live" });
  await page.addLocatorHandler(live, async (m) => { await m.getByRole("button", { name: "Go to Jobs" }).click(); });
  await page.goto("/");

  const email = page.locator("#li-email");
  const usePassword = page.getByRole("button", { name: "Sign in with password" });
  await expect(email.or(usePassword)).toBeVisible();
  if (await usePassword.isVisible()) await usePassword.click();

  await email.fill(user.email);
  await page.locator("#li-pw").fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(email).toHaveCount(0);
}

export async function acceptConsents(page: Page) {
  const rows = page.locator("button.legalrow");
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    await rows.nth(i).click();
    await page.locator(".modal button.btn", { hasText: "Close" }).click();
    await expect(page.locator(".modal")).toHaveCount(0);
  }
  await page.getByLabel("I confirm I have read and agree to all of the documents above.").check();
  await page.getByRole("button", { name: "Agree & Confirm" }).click();
  await expect(rows).toHaveCount(0);
}

export async function go(page: Page, route: string) {
  await page.evaluate((r) => { location.hash = r; }, route);
}
