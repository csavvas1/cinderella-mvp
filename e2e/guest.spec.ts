import { expect, test, type Page } from "@playwright/test";
import { env } from "./db";
import { acceptConsents } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cind-lang", "en"));
  // The app tour is first-run per device and every test starts in a fresh browser context.
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
  await page.goto("/");
});

async function enterGuest(page: Page) {
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByText("Added at booking")).toBeVisible();
}

async function openCleanerList(page: Page) {
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  await expect(page.locator(".clcard").first()).toBeVisible();
}

test("guest lands on Book with the guest where-card", async ({ page }) => {
  await enterGuest(page);
  const where = page.locator(".bk-where--guest");
  await expect(where.getByText("Your home", { exact: true })).toBeVisible();
  await expect(where.getByText("Added at booking")).toBeVisible();
});

test("guest mode survives reload", async ({ page }) => {
  await enterGuest(page);
  await page.reload();
  await expect(page.getByText("Added at booking")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as guest" })).toHaveCount(0);
});

test("guest account sheet hides member-only rows", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByText("You're looking around as a guest")).toBeVisible();
  await expect(page.getByText("Saved cleaners")).toBeVisible();
  await expect(page.getByText("Sign out")).toHaveCount(0);
  await expect(page.getByText("Delete account")).toHaveCount(0);
});

test("My properties opens the sign-up overlay; Back returns", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator(".setrow", { hasText: "My properties" }).click();
  const gate = page.locator(".guestgate");
  await expect(gate.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await gate.getByRole("button", { name: "Back" }).click();
  await expect(gate).toHaveCount(0);
  await expect(page.getByText("Added at booking")).toBeVisible();
});

test("guest browsing never requests member-only tables", async ({ page }) => {
  const hits: string[] = [];
  page.on("request", (r) => { if (/\/rest\/v1\/(public_agents|reviews|users)\b/.test(r.url())) hits.push(r.url()); });
  await enterGuest(page);
  // reopening the app as a guest is its own load path
  const agents = page.waitForResponse((r) => /\/rest\/v1\/guest_agents\b/.test(r.url()) && r.request().method() === "GET");
  await page.reload();
  const rows = (await (await agents).json()) as Record<string, unknown>[];
  expect(rows.length).toBeGreaterThan(0);
  const allowed = ["id", "name", "agent_profile", "customer_rating", "customer_reviews_count", "company_name", "company_logo"];
  for (const row of rows) expect(Object.keys(row).filter((k) => !allowed.includes(k))).toEqual([]);
  await openCleanerList(page);
  await page.locator(".clcard:not(.clcard--busy)").first().click();
  await expect(page.getByRole("button", { name: "Create account to book" })).toBeVisible();
  expect(hits).toEqual([]);
});

test("guest favourite shows a toast and survives reload", async ({ page }) => {
  await enterGuest(page);
  await openCleanerList(page);
  const card = page.locator(".clcard").first();
  const name = (await card.locator(".clcard__nm").innerText()).trim();
  const heart = card.locator(".clcard__heart");
  await heart.click();
  await expect(page.locator(".savedtoast")).toHaveText(`Saved ${name}`);
  await expect(heart).toHaveClass(/\bon\b/);

  await page.reload();
  await expect(page.getByText("Added at booking")).toBeVisible();
  await openCleanerList(page);
  await expect(page.locator(".clcard", { hasText: name }).locator(".clcard__heart")).toHaveClass(/\bon\b/);
});

test("signing in from a held pick returns to that cleaner", async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Not now" }), async (b) => { await b.click(); });
  const prefs = page.locator(".modal", { hasText: "Your preferences" });
  await page.addLocatorHandler(prefs, async (m) => { await m.getByRole("button", { name: "Continue", exact: true }).click(); });
  await enterGuest(page);
  // test accounts are hidden from the guest list, so hold a pick on the e2e cleaner directly
  await page.evaluate((cleanerId) => {
    const k = "cinderella-state-v11";
    const s = JSON.parse(localStorage.getItem(k) || "{}");
    const d = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    s.guestData = { favourites: [], pick: { cleanerId, date: d, time: "10:00", duration: 2 } };
    localStorage.setItem(k, JSON.stringify(s));
  }, env.cleaner.id);
  await page.reload();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator(".gacc__btns").getByRole("button", { name: "Sign in" }).click();

  const gate = page.locator(".guestgate");
  await gate.locator("#li-email").fill(env.customer.email);
  await gate.locator("#li-pw").fill(env.customer.password);
  await gate.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(gate).toHaveCount(0);
  const consent = page.locator("button.legalrow").first();
  const confirm = page.getByRole("button", { name: /^(Confirm|Request) booking/ });
  await expect(consent.or(confirm)).toBeVisible();
  if (await consent.isVisible()) await acceptConsents(page);

  await expect(page).toHaveURL(new RegExp(`#/cleaner/${env.cleaner.id}$`));
  await expect(confirm).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account to book" })).toHaveCount(0);
});
