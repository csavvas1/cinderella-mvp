import { expect, test, type Page } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, go, signIn } from "./helpers";

// The app tour is first-run per device and every test starts in a fresh browser context.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
});

const seeded: string[] = [];
test.afterEach(async () => {
  while (seeded.length) await rest("DELETE", `bookings?id=eq.${seeded.pop()}`);
});

const nicosiaToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Nicosia" });

async function seedCompleted(rating: number | null): Promise<{ id: string; addressId: string }> {
  const [addr] = await rest("GET", `addresses?user_id=eq.${env.customer.id}&nickname=eq.E2E%20Flat&select=id`);
  const id = crypto.randomUUID();
  await rest("POST", "bookings", {
    id, user_id: env.customer.id, cleaner_id: env.cleaner.id, cleaner_name: "E2E Cleaner",
    address_nickname: "E2E Flat", address: "1 Test Street, Nicosia", address_id: addr.id,
    date: nicosiaToday(), time: "09:00", duration_hours: 2, rate_per_hour: 15, total: 30,
    commission: 0, cleaner_pay: 30, scope: "whole", status: "completed", rating,
  });
  seeded.push(id);
  return { id, addressId: addr.id };
}

async function signInCustomer(page: Page) {
  await signIn(page, env.customer);
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }
}

// The Calendar opens on "Upcoming"; finished cards only render for a selected day.
const openToday = (page: Page) =>
  page.getByRole("button", { name: new RegExp(`^${Number(nicosiaToday().slice(8))} \\d+ booking`) }).click();

const session = (page: Page, key: string) => page.evaluate((k) => sessionStorage.getItem(k), key);

test("Finished card Book again prefills Book and goes straight to the cleaner", async ({ page }) => {
  const { addressId } = await seedCompleted(5);
  await signInCustomer(page);
  await go(page, "/bookings");
  await openToday(page);
  await page.getByRole("button", { name: "Book E2E Cleaner again" }).click();

  await expect(page).toHaveURL(/#\/book$/);
  await expect.poll(() => session(page, "rebook-cleaner")).toBe(env.cleaner.id);
  const form = JSON.parse((await session(page, "book-form"))!);
  expect(form).toMatchObject({ addrId: addressId, duration: 4, date: "", time: "", recurrence: "none" });

  await page.getByRole("button", { name: "Next week" }).click();
  await page.locator(".bk-day:not([disabled]):not(.wknd):not(.today)").first().click();
  await page.locator(".bk-tgroup", { hasText: "Morning" }).click();
  await page.locator(".bk-chip", { hasText: /^10:00$/ }).click();
  await page.getByRole("button", { name: "See available cleaners" }).click();
  await expect(page).toHaveURL(new RegExp(`#/cleaner/${env.cleaner.id}$`));
});

test("Review thank-you offers Book again with a frequency and does not auto-close", async ({ page }) => {
  const { id } = await seedCompleted(null);
  // keep the Sparkling pop-up out of this test
  await page.addInitScript((bid) => localStorage.setItem("sparkle-seen:" + bid, "1"), id);
  await signInCustomer(page);
  await go(page, "/bookings");
  await openToday(page);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("radio", { name: "5 stars" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Submit review" }).click();

  const box = page.locator(".modal", { hasText: "Book E2E Cleaner again" });
  await expect(box).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(box).toBeVisible();

  await box.getByRole("button", { name: "Every week" }).click();
  await expect(page).toHaveURL(/#\/book$/);
  const form = JSON.parse((await session(page, "book-form"))!);
  expect(form.recurrence).toBe("weekly");
  expect(form.days).toHaveLength(1);
  expect(form.duration).toBe(4);
});

// signIn() auto-clicks any "Not now" button, so seed after sign-in and drop that handler.
async function openWithUnrated(page: Page) {
  await signInCustomer(page);
  await page.removeLocatorHandler(page.getByRole("button", { name: "Not now" }));
  const seed = await seedCompleted(null);
  await page.reload();
  return seed;
}

test("Sparkling pop-up shows once per booking", async ({ page }) => {
  const { id } = await openWithUnrated(page);
  const pop = page.locator(".modal", { hasText: "E2E Flat is sparkling!" });
  await expect(pop).toBeVisible();
  await expect(pop.locator(".msc--sparkle")).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), "sparkle-seen:" + id)).toBe("1");

  await pop.getByRole("button", { name: "Not now" }).click();
  await expect(pop).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Book a cleaner").first()).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(page.locator(".modal", { hasText: "is sparkling!" })).toHaveCount(0);
});

test("Sparkling five stars saves the rating and offers Book again", async ({ page }) => {
  const { id, addressId } = await openWithUnrated(page);
  const pop = page.locator(".modal", { hasText: "E2E Flat is sparkling!" });
  await pop.getByRole("button", { name: "Rate 5 stars" }).click();
  await expect(page.locator(".modal", { hasText: "Thank you!" })).toBeVisible();
  await expect.poll(async () => (await rest("GET", `bookings?id=eq.${id}&select=rating`))[0].rating).toBe(5);

  await page.getByRole("button", { name: "Book E2E Cleaner again" }).click();
  await expect(page).toHaveURL(/#\/book$/);
  await expect.poll(() => session(page, "rebook-cleaner")).toBe(env.cleaner.id);
  const form = JSON.parse((await session(page, "book-form"))!);
  expect(form).toMatchObject({ addrId: addressId, duration: 4, date: "", recurrence: "none" });
});

test("Sparkling low stars hands over to the review flow", async ({ page }) => {
  await openWithUnrated(page);
  await page.locator(".modal", { hasText: "E2E Flat is sparkling!" }).getByRole("button", { name: "Rate 2 stars" }).click();
  const review = page.locator(".modal", { hasText: "Rate E2E Cleaner" });
  await expect(review).toBeVisible();
  await expect(review.getByRole("button", { name: "Continue" })).toBeEnabled();
  await expect(page.locator(".modal", { hasText: "is sparkling!" })).toHaveCount(0);
});

test("Placing a booking clears the rebook cleaner so the next search lists everyone", async ({ page }) => {
  await signInCustomer(page);
  await page.evaluate((id) => sessionStorage.setItem("rebook-cleaner", id), env.cleaner.id);
  await go(page, `/confirmed/${crypto.randomUUID()}`);
  await expect(page).toHaveURL(/#\/confirmed\//);
  await expect.poll(() => session(page, "rebook-cleaner")).toBeNull();
  await go(page, "/book");
  await expect(page).toHaveURL(/#\/book$/);
  expect(await session(page, "rebook-cleaner")).toBeNull();
});
