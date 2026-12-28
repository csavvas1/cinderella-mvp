import { expect, test, type Page } from "@playwright/test";
import { env } from "./db";
import { acceptConsents } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cind-lang", "en"));
  // The app tour is first-run per device and every test starts in a fresh browser context.
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
  await page.goto("/");
});

const TOWNS = ["Limassol", "Nicosia", "Larnaca", "Paphos", "Paralimni", "Ayia Napa"];
const AGENT_PROFILE_KEYS = ["photoUrl", "rateWeekday", "rateWeekend", "bio", "languages", "daySchedule", "workDays", "workStart", "workEnd", "timeOff", "instantBook", "serviceCities"];

type GuestAgentRow = { name?: string | null; agent_profile?: { rateWeekday?: number; serviceCities?: string[] } | null };

// mirrors agentRowToCleaner: rows without a weekday rate are not listed
const listedRows = (rows: GuestAgentRow[]) => rows.filter((r) => (r.agent_profile?.rateWeekday ?? 0) > 0);
const serves = (r: GuestAgentRow, town: string) => {
  const cities = r.agent_profile?.serviceCities ?? [];
  return cities.length === 0 || cities.includes(town);
};
const expectedFor = (rows: GuestAgentRow[], town: string) => rows.filter((r) => serves(r, town)).map((r) => r.name || "Cleaner").sort();
// the town with the most live cleaners, so tests don't depend on where they work today
const servedTown = (rows: GuestAgentRow[]) => [...TOWNS].sort((a, b) => expectedFor(rows, b).length - expectedFor(rows, a).length)[0];

/** Enters guest mode and returns the listed cleaners from the live guest_agents response. */
async function enterGuest(page: Page): Promise<GuestAgentRow[]> {
  const agents = page.waitForResponse((r) => /\/rest\/v1\/guest_agents\b/.test(r.url()) && r.request().method() === "GET");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  // allows for the 1.8s hop-and-wave before the Book screen mounts
  await expect(page.locator(".bk-where--guest")).toBeVisible();
  const rows = listedRows((await (await agents).json()) as GuestAgentRow[]);
  expect(rows.length).toBeGreaterThan(0);
  return rows;
}

async function pickTown(page: Page, town: string) {
  await page.locator(".bk-where--guest").click();
  const sheet = page.locator(".modal", { hasText: "Where do you need cleaning?" });
  await sheet.getByRole("button", { name: town, exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

async function openCleanerList(page: Page, town: string) {
  await pickTown(page, town);
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  await expect(page.locator(".clcard").first()).toBeVisible();
}

test("guest lands on Book with the town card", async ({ page }) => {
  await enterGuest(page);
  await expect(page.locator(".bk-where--guest")).toContainText("Choose your town");
});

test("Search with no town opens the town sheet; the pick survives reload", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  const sheet = page.locator(".modal", { hasText: "Where do you need cleaning?" });
  await expect(sheet).toBeVisible();
  await expect(page).not.toHaveURL(/#\/cleaners/);
  await sheet.getByRole("button", { name: "Paphos", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator(".bk-where--guest")).toContainText("Paphos");
  await page.reload();
  await expect(page.locator(".bk-where--guest")).toContainText("Paphos");
});

test("the cleaner list only shows cleaners serving the picked town", async ({ page }) => {
  const rows = await enterGuest(page);
  const served = servedTown(rows);
  const expected = expectedFor(rows, served);
  expect(expected.length).toBeGreaterThan(0);
  await openCleanerList(page, served);
  await expect(page.locator(".clcard")).toHaveCount(expected.length);
  const shown = (await page.locator(".clcard__nm").allInnerTexts()).map((n) => n.trim()).sort();
  expect(shown).toEqual(expected);
});

test("a town nobody serves shows the empty state", async ({ page }) => {
  const rows = await enterGuest(page);
  const unserved = TOWNS.find((town) => expectedFor(rows, town).length === 0);
  test.skip(!unserved, "every town has at least one live cleaner");
  await pickTown(page, unserved!);
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  await expect(page.getByText("No cleaners here yet")).toBeVisible();
  await expect(page.locator(".clcard")).toHaveCount(0);
});

test("reduced motion skips the hop and enters guest mode at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.locator(".bk-where--guest")).toBeVisible({ timeout: 500 });
});

test("guest mode survives reload", async ({ page }) => {
  await enterGuest(page);
  await page.reload();
  await expect(page.locator(".bk-where--guest")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as guest" })).toHaveCount(0);
});

test("guest account sheet hides member-only rows", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByText("You're looking around as a guest")).toBeVisible();
  await expect(page.getByText("Saved cleaners")).toHaveCount(0);
  await expect(page.locator(".acct-grp .setrow", { hasText: "Booking history" })).toBeVisible();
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
  await expect(page.locator(".bk-where--guest")).toBeVisible();
});

test("guest settings sheet switches the language", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator(".acct-grp .setrow", { hasText: "Settings" }).click();
  const sheet = page.locator(".modal", { hasText: "Appearance" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".label", { hasText: "Feel" })).toBeVisible();
  await sheet.getByRole("button", { name: "Ελληνικά" }).click();
  await expect(page.locator(".modal").getByText("Ρυθμίσεις", { exact: true })).toBeVisible();
  await expect(page.locator(".modal").getByText("Εμφάνιση", { exact: true })).toBeVisible();
});

test("guest account rows open support, privacy and the sign-up gate", async ({ page }) => {
  await enterGuest(page);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const group = page.locator(".acct-grp");

  // the form is only opened, never sent: guest_support is a live table
  await group.locator(".setrow", { hasText: "Chat with support" }).click();
  const support = page.locator(".modal", { has: page.getByPlaceholder("Your email") });
  await expect(support).toBeVisible();
  await support.getByRole("button", { name: "Close" }).click();
  await expect(support).toHaveCount(0);

  await group.locator(".setrow", { hasText: "Privacy" }).click();
  const privacy = page.locator(".modal", { hasText: "Legal & policies" });
  await expect(privacy).toBeVisible();
  await expect(privacy.getByText("Delete account")).toHaveCount(0);
  await privacy.locator(".setrow", { hasText: "Legal & policies" }).click();
  await expect(page.locator(".legalrow").first()).toBeVisible();
  // the legal list stacks on the privacy sheet; close top-down
  await page.locator(".modal").last().getByRole("button", { name: "Close" }).click();
  await page.locator(".modal").last().getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".modal")).toHaveCount(0);

  await group.locator(".setrow", { hasText: "Booking history" }).click();
  await expect(page.locator(".guestgate").getByRole("heading", { name: "Create your account" })).toBeVisible();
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
  const allowed = ["id", "name", "agent_profile", "customer_rating", "customer_reviews_count", "company_name", "company_logo", "level"];
  for (const row of rows) expect(Object.keys(row).filter((k) => !allowed.includes(k))).toEqual([]);
  for (const row of rows) {
    const profile = (row.agent_profile ?? {}) as Record<string, unknown>;
    expect(Object.keys(profile).filter((k) => !AGENT_PROFILE_KEYS.includes(k))).toEqual([]);
  }
  await openCleanerList(page, servedTown(listedRows(rows as GuestAgentRow[])));
  await page.locator(".clcard:not(.clcard--busy)").first().click();
  await expect(page.getByRole("button", { name: "Create account to book" })).toBeVisible();
  expect(hits).toEqual([]);
});

test("guest favourite shows a toast and survives reload", async ({ page }) => {
  const rows = await enterGuest(page);
  await openCleanerList(page, servedTown(rows));
  const card = page.locator(".clcard").first();
  const name = (await card.locator(".clcard__nm").innerText()).trim();
  const heart = card.locator(".clcard__heart");
  await heart.click();
  await expect(page.locator(".savedtoast")).toHaveText(`Saved ${name}`);
  await expect(heart).toHaveClass(/\bon\b/);

  await page.reload();
  await expect(page.locator(".bk-where--guest")).toBeVisible();
  // the town persisted, so Search goes straight to the list
  await page.getByRole("button", { name: "Browse cleaners & rates" }).click();
  await expect(page.locator(".clcard").first()).toBeVisible();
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
    s.guestData = { favourites: [], city: "", pick: { cleanerId, date: d, time: "10:00", duration: 2 } };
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
