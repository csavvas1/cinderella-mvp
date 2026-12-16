export type CompanyStatus = "setup" | "review" | "approved" | "changes_requested" | "suspended";

export interface CompanyRateCard { weekday?: number; weekend?: number }
// type "card" = earnings go to one of the owner's saved cards; iban/holder are
// kept so switching back to the bank account doesn't lose it.
export interface CompanyPayout {
  iban: string;
  holder: string;
  type?: "bank" | "card";
  card?: { last4: string; brand: string; expiry: string };
}

export function payoutIsCard(p?: CompanyPayout | null): boolean {
  return p?.type === "card" && !!p.card?.last4;
}

// Written only by the verify-company / admin-api edge functions (official registry + VIES check).
export interface CompanyVerification {
  status: "verified" | "mismatch" | "unavailable" | "manual";
  checked_at: string;
  issues: string[];
  warnings: string[];
  registry?: { name: string; reg_no: string; type: string; status: string; registered_on: string } | null;
  vat?: { valid: boolean; name?: string } | null;
  suggestion?: { name: string; reg_no: string } | null;
}

export const verificationOk = (v?: CompanyVerification | null) =>
  !!v && (v.status === "verified" || v.status === "unavailable" || v.status === "manual");

export interface Company {
  id: string;
  legalName: string;
  displayName: string;
  regNo?: string;
  vatNo?: string;
  tin?: string;
  regAddress?: string;
  regCity?: string;
  regPostcode?: string;
  logoUrl?: string;
  cities: string[];
  rateCard: CompanyRateCard;
  payout?: CompanyPayout | null;
  insuranceUrl?: string;
  status: CompanyStatus;
  reviewNote?: string;
  commissionOverride?: number | null;
  approvedAt?: string;
  verification?: CompanyVerification | null;
  isOwner?: boolean;   // false = signed in as one of the company's admins
}

export interface CompanyRow {
  id: string;
  owner_id: string;
  legal_name: string;
  display_name: string;
  reg_no: string | null;
  vat_no: string | null;
  tin?: string | null;
  reg_address?: string | null;
  reg_city?: string | null;
  reg_postcode?: string | null;
  logo_url: string | null;
  cities: string[] | null;
  rate_card: CompanyRateCard | null;
  payout: CompanyPayout | null;
  insurance_url: string | null;
  status: CompanyStatus;
  review_note: string | null;
  commission_override: number | string | null;
  approved_at: string | null;
  verification?: CompanyVerification | null;
}

export function rowToCompany(r: CompanyRow): Company {
  return {
    id: r.id,
    legalName: r.legal_name ?? "",
    displayName: r.display_name ?? "",
    regNo: r.reg_no ?? undefined,
    vatNo: r.vat_no ?? undefined,
    tin: r.tin ?? undefined,
    regAddress: r.reg_address ?? undefined,
    regCity: r.reg_city ?? undefined,
    regPostcode: r.reg_postcode ?? undefined,
    logoUrl: r.logo_url ?? undefined,
    cities: r.cities ?? [],
    rateCard: r.rate_card ?? {},
    payout: r.payout ?? null,
    insuranceUrl: r.insurance_url ?? undefined,
    status: r.status,
    reviewNote: r.review_note ?? undefined,
    commissionOverride: r.commission_override == null ? null : Number(r.commission_override),
    approvedAt: r.approved_at ?? undefined,
    verification: r.verification ?? null,
  };
}

// Only owner-editable columns. status/review_note/commission_override/approved_at are
// set by the server (companies_guard ignores client writes to them).
export type CompanyPatch = Partial<Omit<Company, "id" | "status" | "reviewNote" | "commissionOverride" | "approvedAt" | "isOwner" | "verification">>;

export function companyToRow(p: CompanyPatch): Partial<CompanyRow> {
  const o: Partial<CompanyRow> = {};
  if (p.legalName !== undefined) o.legal_name = p.legalName.trim();
  if (p.displayName !== undefined) o.display_name = p.displayName.trim();
  if (p.regNo !== undefined) o.reg_no = p.regNo.trim() || null;
  if (p.vatNo !== undefined) o.vat_no = p.vatNo.trim() || null;
  if (p.tin !== undefined) o.tin = p.tin.trim() || null;
  if (p.regAddress !== undefined) o.reg_address = p.regAddress.trim() || null;
  if (p.regCity !== undefined) o.reg_city = p.regCity.trim() || null;
  if (p.regPostcode !== undefined) o.reg_postcode = p.regPostcode.trim() || null;
  if (p.logoUrl !== undefined) o.logo_url = p.logoUrl || null;
  if (p.cities !== undefined) o.cities = p.cities;
  if (p.rateCard !== undefined) o.rate_card = p.rateCard;
  if (p.payout !== undefined) o.payout = p.payout;
  if (p.insuranceUrl !== undefined) o.insurance_url = p.insuranceUrl || null;
  return o;
}

export const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, "").toUpperCase();
  if (!IBAN_RE.test(s)) return false;
  const r = s.slice(4) + s.slice(0, 4);
  let m = 0;
  for (const ch of r) {
    const v = ch >= "A" ? ch.charCodeAt(0) - 55 : Number(ch);
    m = (v >= 10 ? m * 100 + v : m * 10 + v) % 97;
  }
  return m === 1;
}

// Registered address is needed to report the company as the DAC7 seller (cleaner_agreement §11.5).
export const companyAddressOk = (c: Company) => !!c.regAddress?.trim() && !!c.regCity?.trim() && !!c.regPostcode?.trim();

const posRate = (n?: number) => Number.isFinite(n) && (n as number) > 0;

export function companyChecklist(c: Company) {
  return {
    details: !!c.legalName.trim() && !!c.displayName.trim() && !!c.regNo?.trim() && companyAddressOk(c) && c.verification?.status !== "mismatch",
    logo: !!c.logoUrl,
    cities: c.cities.length > 0,
    rates: posRate(c.rateCard.weekday) && posRate(c.rateCard.weekend),
    payout: !!c.payout && (payoutIsCard(c.payout) || ibanValid(c.payout.iban)) && !!c.payout.holder.trim(),
    insurance: !!c.insuranceUrl,                       // optional
  };
}

export function companyReady(c: Company): boolean {
  const k = companyChecklist(c);
  return k.details && k.logo && k.cities && k.rates && k.payout;
}
