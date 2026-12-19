import { CY_CITIES } from "../data/addressPresets.ts";

export type GuestPick = { cleanerId: string; date: string; time: string; duration: number };
export type GuestData = { favourites: string[]; pick: GuestPick | null; city: string };
export type GateReason = "book" | "properties" | "cards" | "addHome" | "agent" | "signin";

export const emptyGuestData = (): GuestData => ({ favourites: [], pick: null, city: "" });

// Mirrors the SQL in supabase/guest_mode.sql: first word + initial of last word.
export function shortName(full: string | null | undefined): string {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export function mergeFavourites(account: string[] | null | undefined, guest: string[] | null | undefined): string[] {
  return [...new Set([...(account ?? []), ...(guest ?? [])])];
}

export function sanitizeGuestData(raw: unknown): GuestData {
  if (!raw || typeof raw !== "object") return emptyGuestData();
  const r = raw as Record<string, unknown>;
  const favourites = Array.isArray(r.favourites) ? r.favourites.filter((x): x is string => typeof x === "string") : [];
  const p = r.pick as Record<string, unknown> | null | undefined;
  const pick = p && typeof p.cleanerId === "string" && typeof p.date === "string"
    && typeof p.time === "string" && typeof p.duration === "number"
    ? { cleanerId: p.cleanerId, date: p.date, time: p.time, duration: p.duration }
    : null;
  const city = typeof r.city === "string" && (CY_CITIES as readonly string[]).includes(r.city) ? r.city : "";
  return { favourites, pick, city };
}

export function pickToDraft(
  pick: GuestPick,
  base: Record<string, unknown>,
  home: { id: string; nickname?: string; address?: string } | null,
  homeCity: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    scope: "whole", recurrence: "none", ...base,
    date: pick.date, time: pick.time, duration: pick.duration,
    // the guest's town never carries into the member draft; only a saved home sets it
    city: home ? homeCity : "",
  };
  if (home) Object.assign(out, { addrId: home.id, addressNickname: home.nickname ?? "", address: home.address ?? "" });
  return out;
}
