import { expect, test, type Page } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, go, signIn } from "./helpers";

// The app tour is first-run per device and every test starts in a fresh browser context.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
});

// The E2E cleaner is pinned to Pro for the whole file; the original row is put back afterwards.
const PINNED = { level: 3, level_seen: 3, streak: 2, best_streak: 2, jobs: 30, rating: 4.7, reviews: 12, cancels: 0, cancel_rate: 0 };
let original: Record<string, unknown> | null = null;

test.beforeAll(async () => {
  const id = env.cleaner.id;
  [original = null] = await rest("GET", `cleaner_stats?user_id=eq.${id}&select=*`);
  if (original) await rest("PATCH", `cleaner_stats?user_id=eq.${id}`, PINNED);
  else await rest("POST", "cleaner_stats", { user_id: id, ...PINNED });
  await rest("PATCH", `achievements?user_id=eq.${id}&seen_at=is.null`, { seen_at: new Date().toISOString() });
});

test.afterAll(async () => {
  const id = env.cleaner.id;
  if (original) await rest("PATCH", `cleaner_stats?user_id=eq.${id}`, original);
  else await rest("DELETE", `cleaner_stats?user_id=eq.${id}`);
});

async function openAccount(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
}

test("Jobs level chip opens Levels, with streak rules and badges inside", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");

  const level = page.locator(".lvc:not(.lvc--streak)");
  await expect(level).toContainText("Pro");
  await expect(page.getByRole("button", { name: "Week streak: 2" })).toBeVisible();

  await level.click();
  const sheet = page.locator(".lvsheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".lvrow.cur")).toContainText("Pro");
  await expect(sheet.locator(".lvrow.cur")).toContainText("You are here");
  await expect(sheet.locator(".lvrow.next")).toContainText("Expert");

  await sheet.getByRole("button", { name: "How the week streak works" }).click();
  const rules = page.locator(".srules");
  await expect(rules).toContainText("Back to 0");
  await rules.getByRole("button", { name: "Close" }).click();
  await expect(rules).toHaveCount(0);

  await sheet.getByRole("button", { name: /^All badges · \d+ of 14$/ }).click();
  await expect(page.locator(".achsheet")).toContainText("Achievements");
});

test("Jobs streak chip opens Achievements", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");
  await page.getByRole("button", { name: "Week streak: 2" }).click();
  await expect(page.locator(".achsheet")).toContainText(/\d+ of 14 earned/);
});

test("Earnings level card opens Levels, and See all opens Achievements", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/referrals");
  const card = page.locator(".lvcard");
  await expect(card).toContainText("Your level · 3 of 5");
  await expect(card).toContainText("10 more jobs to reach Expert");

  await card.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".achsheet")).toBeVisible();
  await page.locator(".achsheet").getByRole("button", { name: "Close" }).click();

  await card.click();
  await expect(page.locator(".lvsheet")).toBeVisible();
});

test("Level-up overlay shows once and Keep going marks it seen", async ({ page }) => {
  await rest("PATCH", `cleaner_stats?user_id=eq.${env.cleaner.id}`, { level_seen: 2 });
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");

  const overlay = page.locator(".lvup");
  await expect(overlay).toContainText("Level up!");
  await expect(overlay).toContainText("You're a Pro");
  await overlay.getByRole("button", { name: "Keep going" }).click();
  await expect(overlay).toHaveCount(0);
  await expect.poll(async () => (await rest("GET", `cleaner_stats?user_id=eq.${env.cleaner.id}&select=level_seen`))[0].level_seen).toBe(3);

  await page.reload();
  await expect(page.locator(".lvc:not(.lvc--streak)")).toBeVisible();
  await expect(page.locator(".lvup")).toHaveCount(0);
});

test("Settings How levels work and Notifications Sunday recap show for cleaners", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");

  await openAccount(page);
  await page.locator(".setrow", { hasText: "Notifications" }).click();
  await expect(page.locator(".setrow", { hasText: "Sunday recap" }).locator(".switch")).toHaveCount(1);
  await page.keyboard.press("Escape");
  // A hash-only goto is a same-document navigation and leaves the Account sheet open; reload closes it.
  await page.reload();

  await openAccount(page);
  await page.locator(".setrow", { hasText: "Settings" }).click();
  await page.locator(".setrow", { hasText: "How levels work" }).click();
  await expect(page.locator(".lvsheet")).toBeVisible();
});

// public_agents hides test cleaners from service-role reads (no auth.uid()), so the view's level is checked through the test customer's list.
test("Customer list shows the cleaner's level tag", async ({ page }) => {
  await signIn(page, env.customer);
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }
  await go(page, "/book");
  await page.getByRole("button", { name: "Next week" }).click();
  // Second weekday: booking.spec books the first weekday at 10:00, which would hide the cleaner here.
  await page.locator(".bk-day:not([disabled]):not(.wknd):not(.today)").nth(1).click();
  await page.locator(".bk-tgroup", { hasText: "Morning" }).click();
  await page.locator(".bk-chip", { hasText: /^10:00$/ }).click();
  await page.locator(".bk-chip--dur", { hasText: /^2h$/ }).click();
  await page.getByRole("button", { name: "See available cleaners" }).click();

  const card = page.locator(".clcard", { hasText: "E2E Cleaner" });
  await expect(card.locator(".minibadge.l3")).toHaveText("Pro");
  await expect(card).not.toContainText("Top rated");
});
