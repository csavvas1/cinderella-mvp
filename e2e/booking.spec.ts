import { expect, test } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, go, signIn } from "./helpers";

test.describe.serial("customer books, cleaner accepts and messages", () => {
  // Letters only: digit runs are masked by the chat's contact-info filter.
  const message = `E2E hello ${Date.now().toString().replace(/\d/g, (d) => "abcdefghij"[+d])}`;
  let bookingId = "";

  // The app tour is first-run per device and every test starts in a fresh browser context.
  test.beforeEach(async ({ page }) => {
    await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
  });

  test("customer consents and books a 2h weekday clean", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __buzz: unknown[] };
      w.__buzz = [];
      Object.defineProperty(Navigator.prototype, "vibrate", {
        configurable: true,
        value: (p: unknown) => { w.__buzz.push(p); return true; },
      });
    });
    await signIn(page, env.customer);
    await acceptConsents(page);

    await go(page, "/book");
    await expect(page.getByText("Book a cleaner").first()).toBeVisible();

    await page.getByRole("button", { name: "Next week" }).click();
    await page.locator(".bk-day:not([disabled]):not(.wknd):not(.today)").first().click();
    await page.locator(".bk-tgroup", { hasText: "Morning" }).click();
    await page.locator(".bk-chip", { hasText: /^10:00$/ }).click();
    await page.locator(".bk-chip--dur", { hasText: /^2h$/ }).click();
    await page.getByRole("button", { name: "See available cleaners" }).click();

    await page.locator(".clcard", { hasText: "E2E Cleaner" }).click();
    await page.getByRole("button", { name: /^(Confirm|Request) booking/ }).click();
    await page.locator(".cdconfirm button.cdcta__btn").click();
    await expect(page.getByRole("heading", { name: /You're booked|Request sent/ })).toBeVisible();
    bookingId = page.url().match(/#\/confirmed\/([\w-]+)/)?.[1] ?? "";
    expect(bookingId).not.toBe("");
    if (await page.getByRole("heading", { name: "You're booked" }).isVisible()) {
      await expect(page.locator(".celebrate__ring").first()).toBeAttached();
      await expect(page.locator(".confetti__bit").first()).toBeAttached();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length)).toBeGreaterThan(0);
    } else {
      await expect(page.locator(".celebrate .msc--wave")).toBeVisible();
      await expect(page.locator(".confetti")).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length)).toBe(0);
    }

    const jobs = await rest(
      "GET",
      `jobs?customer_uid=eq.${env.customer.id}&select=status,cleaner_uid,rate_per_hour,cleaner_pay,cleaner_commission,duration_hours`,
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0].cleaner_uid).toBe(env.cleaner.id);
    expect(Number(jobs[0].duration_hours)).toBe(2);
    // Server-side price trigger: weekday rate of the test cleaner is 15/h.
    expect(Number(jobs[0].rate_per_hour)).toBe(15);
    // jobs.cleaner_pay is net of the admin-editable cleaner commission.
    expect(Number(jobs[0].cleaner_pay) + Number(jobs[0].cleaner_commission)).toBeCloseTo(30, 2);
  });

  test("cleaner accepts the job and messages the customer", async ({ page }) => {
    await signIn(page, env.cleaner);

    await go(page, "/agent/jobs");
    const row = page.locator(".jobrow", { hasText: "E2E Customer" });
    await row.click();

    const accept = page.getByRole("button", { name: "Accept job" });
    const msgBtn = page.getByRole("button", { name: "Message customer" });
    await expect(accept.or(msgBtn).first()).toBeVisible();
    if (await accept.isVisible()) {
      await accept.click();
      await expect(page).toHaveURL(/#\/agent\/jobs$/);
      await row.click();
    }

    const [job] = await rest("GET", `jobs?customer_uid=eq.${env.customer.id}&select=status`);
    expect(job.status).toBe("approved");

    await msgBtn.click();
    await page.getByPlaceholder("Message…").fill(message);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.locator(".bubble.me", { hasText: message })).toBeVisible();
    // The bubble is optimistic; wait for the row to land before the page closes.
    await expect
      .poll(async () => (await rest("GET", `messages?from_user_id=eq.${env.cleaner.id}&select=body`)).map((m: { body: string }) => m.body))
      .toContain(message);
  });

  test("customer receives the message", async ({ page }) => {
    await signIn(page, env.customer);

    await go(page, "/messages");
    await page.locator(".threadrow", { hasText: "E2E Cleaner" }).click();
    await expect(page.locator(".bubble.them", { hasText: message })).toBeVisible();
  });

  test("celebration keeps only the end state under reduced motion", async ({ page }) => {
    test.skip(!bookingId, "needs the booking from the first test");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page, env.customer);
    await go(page, `/confirmed/${bookingId}`);
    await expect(page.getByRole("heading", { name: "You're booked" })).toBeVisible();
    await expect(page.locator(".confetti")).toHaveCount(0);
    await expect(page.locator(".celebrate__ring")).toHaveCount(0);
    await expect(page.locator(".celebrate .msc")).toBeVisible();
  });
});
