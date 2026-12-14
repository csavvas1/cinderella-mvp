import { expect, test } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, signIn } from "./helpers";

test("customer registers a company, admin approves, owner opens the business side", async ({ page }) => {
  await signIn(page, env.customer);
  // Consents are already accepted when booking.spec.ts ran first.
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }

  // Account sheet → Register your cleaning company → intro → consent → setup.
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByText("Register your cleaning company").click();
  await page.getByRole("button", { name: "Get started" }).click();

  const gate = page.locator(".modal", { hasText: "Service Provider Agreement" });
  if (await gate.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await gate.getByLabel("I confirm I have read and agree to the document(s) above.").check();
    await gate.getByRole("button", { name: "I agree, register my company" }).click();
  }
  await expect(page.getByRole("dialog", { name: "Company setup" })).toBeVisible();

  // A draft company row now exists for this owner.
  await expect.poll(async () =>
    (await rest("GET", `companies?owner_id=eq.${env.customer.id}&select=status`)).map((r: { status: string }) => r.status),
  ).toEqual(["setup"]);

  // Simulate a complete profile plus admin approval (service role bypasses companies_guard).
  await rest("PATCH", `companies?owner_id=eq.${env.customer.id}`, {
    legal_name: "E2E Cleaning Ltd",
    display_name: "E2E Cleaning",
    logo_url: "https://cinderella-mvp.vercel.app/pwa-192.png",
    cities: ["Nicosia"],
    rate_card: { weekday: 20, weekend: 25 },
    payout: { iban: "CY17002001280000001200527600", holder: "E2E Cleaning Ltd" },
    status: "approved",
    approved_at: new Date().toISOString(),
  });

  const companyLoad = page.waitForResponse((response) =>
    response.request().method() === "GET" && response.url().includes("/rest/v1/companies"),
  );
  await page.reload();
  await companyLoad;
  await page.getByRole("button", { name: "Business", exact: true }).click();
  const companySetup = page.getByRole("dialog", { name: "Company setup" });
  if (await companySetup.isVisible({ timeout: 1_000 }).catch(() => false)) {
    // Dismiss the setup sheet if the reload restored its cached draft state.
    await expect(companySetup.getByText("Approved")).toBeVisible();
    await companySetup.getByRole("button", { name: "Close" }).first().click();
    await page.getByRole("button", { name: "Business", exact: true }).click();
  }
  await expect(page).toHaveURL(/#\/business\/jobs/);
  await expect(page.getByText("Team jobs").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Team" })).toBeVisible();

  // Back to the customer side still works.
  await page.getByRole("button", { name: "Customer", exact: true }).click();
  await expect(page).toHaveURL(/#\/book/);
});
