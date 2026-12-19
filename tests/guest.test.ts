import { test } from "node:test";
import assert from "node:assert/strict";
import { shortName, mergeFavourites, sanitizeGuestData, pickToDraft } from "../src/lib/guest.ts";

test("shortName: first name + last-word initial", () => {
  assert.equal(shortName("Maria Konstantinou"), "Maria K.");
  assert.equal(shortName("  Anna  Maria   Papadopoulou "), "Anna P.");
  assert.equal(shortName("Cher"), "Cher");
  assert.equal(shortName(""), "");
  assert.equal(shortName(null), "");
  assert.equal(shortName("élise ömer"), "élise ö.");
});

test("mergeFavourites: union, de-duped, account order first", () => {
  assert.deepEqual(mergeFavourites(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
  assert.deepEqual(mergeFavourites(undefined, ["x"]), ["x"]);
  assert.deepEqual(mergeFavourites(["x"], null), ["x"]);
});

test("sanitizeGuestData: resets corrupt input", () => {
  assert.deepEqual(sanitizeGuestData(null), { favourites: [], pick: null, city: "" });
  assert.deepEqual(sanitizeGuestData("junk"), { favourites: [], pick: null, city: "" });
  assert.deepEqual(sanitizeGuestData({ favourites: ["a", 3, null], pick: { cleanerId: 1 } }), { favourites: ["a"], pick: null, city: "" });
  const pick = { cleanerId: "c1", date: "2026-12-20", time: "10:00", duration: 3 };
  assert.deepEqual(sanitizeGuestData({ favourites: [], pick }), { favourites: [], pick, city: "" });
});

test("sanitizeGuestData: keeps a known town, drops anything else", () => {
  assert.equal(sanitizeGuestData({ city: "Limassol" }).city, "Limassol");
  assert.equal(sanitizeGuestData({ city: "Ayia Napa" }).city, "Ayia Napa");
  assert.equal(sanitizeGuestData({ city: "Athens" }).city, "");
  assert.equal(sanitizeGuestData({ city: 5 }).city, "");
  assert.equal(sanitizeGuestData({}).city, "");
});

test("pickToDraft: restores slot and selects home", () => {
  const pick = { cleanerId: "c1", date: "2026-12-20", time: "10:00", duration: 3 };
  const base = { scope: "whole", recurrence: "none", date: "2026-01-01" };
  const home = { id: "h1", nickname: "Flat", address: "1 Main St, Limassol" };
  assert.deepEqual(pickToDraft(pick, base, home, "Limassol"), {
    scope: "whole", recurrence: "none",
    date: "2026-12-20", time: "10:00", duration: 3,
    addrId: "h1", addressNickname: "Flat", address: "1 Main St, Limassol", city: "Limassol",
  });
  const noHome = pickToDraft(pick, { city: "Nicosia" }, null, "");
  assert.equal(noHome.addrId, undefined);
  assert.equal(noHome.city, "", "the guest town is dropped");
  assert.equal(noHome.scope, "whole");
  assert.equal(noHome.recurrence, "none");
  assert.equal(noHome.time, "10:00");
});
