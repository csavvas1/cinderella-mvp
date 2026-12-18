import { expect, test } from "@playwright/test";
import { env } from "./db";
import { acceptConsents, signIn } from "./helpers";

// The fixture customer has no bookings, so the first-run app tour can open over the screen.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
});

async function openSettings(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator(".setrow", { hasText: "Settings" }).click();
  await expect(page.locator(".modal", { hasText: "Settings" })).toBeVisible();
}

test("Settings Feel switches default on and persist on this device", async ({ page }) => {
  await signIn(page, env.customer);
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }
  await openSettings(page);

  const sounds = page.locator(".setrow", { hasText: "Sounds" });
  const vibration = page.locator(".setrow", { hasText: "Vibration" });
  await expect(page.locator(".modal .label", { hasText: "Feel" })).toBeVisible();
  await expect(sounds.locator(".switch")).toHaveClass(/\bon\b/);
  // Pixel 7 profile is Chromium: navigator.vibrate exists, so the row shows.
  await expect(vibration.locator(".switch")).toHaveClass(/\bon\b/);

  await sounds.click();
  await expect(sounds.locator(".switch")).not.toHaveClass(/\bon\b/);
  expect(await page.evaluate(() => localStorage.getItem("cind-feel"))).toBe('{"sound":false,"vibrate":true}');

  await page.reload();
  await openSettings(page);
  await expect(page.locator(".setrow", { hasText: "Sounds" }).locator(".switch")).not.toHaveClass(/\bon\b/);
});

test("Vibration row is hidden where vibrate does not exist", async ({ page }) => {
  await page.addInitScript(() => { delete (Navigator.prototype as { vibrate?: unknown }).vibrate; });
  await signIn(page, env.customer);
  await openSettings(page);
  await expect(page.locator(".setrow", { hasText: "Sounds" })).toBeVisible();
  await expect(page.locator(".setrow", { hasText: "Vibration" })).toHaveCount(0);
});
