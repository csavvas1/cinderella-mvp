// Company check against official sources:
//  - Cyprus Registrar of Companies open dataset on data.gov.cy (DKAN datastore, CC BY 4.0)
//  - EU VIES for the VAT number
// Returns the jsonb stored in companies.verification.

const REGISTRY = "https://www.data.gov.cy/api/action/datastore/search.json";
const RESOURCE = "b48bf3b6-51f2-4368-8eaa-63d61836aaa9";
const VIES = "https://ec.europa.eu/taxation_customs/vies/rest-api/ms";

export interface Verification {
  status: "verified" | "mismatch" | "unavailable" | "manual";
  checked_at: string;
  issues: string[];
  warnings: string[];
  registry?: { name: string; reg_no: string; type: string; status: string; registered_on: string } | null;
  vat?: { valid: boolean; name?: string } | null;
  suggestion?: { name: string; reg_no: string } | null;
  by?: string;
}

interface Rec {
  organisation_name: string; registration_no: string; organisation_type_code: string;
  organisation_type: string; name_status_code: string; registration_date: string;
  organisation_status: string;
}

const REGISTERED = "Εγγεγραμμένη";
const DEAD = ["Διαγραμμένη", "Διάλυση", "Εκκαθάριση", "Συγχώνευση", "Μετοικ"];
const STATUS_EN: Record<string, string> = {
  "Εγγεγραμμένη": "Registered",
  "Διαγραμμένη": "Struck off",
  "Στάληκε επιστολή Υπενθύμισης": "Reminder letter sent (strike-off procedure)",
  "Δημοσιεύτηκε η Τρίμηνη": "3-month strike-off notice published",
};
const statusEn = (s: string) => STATUS_EN[s] ?? (s.startsWith("Διάλυση") ? "Dissolved" : s.startsWith("Εκκαθάριση") ? "In liquidation" : s);

const SUFFIX = new Set(["LIMITED", "LTD", "PLC", "CO", "COMPANY", "ΛΤΔ", "ΛΙΜΙΤΕΔ", "ΛΙΜΙΤΕΝΤ", "LLC", "INC"]);
export function normName(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/&/g, " AND ").replace(/\bL\.?T\.?D\b\.?/g, "LTD").replace(/[^A-Z0-9Α-Ω]+/g, " ")
    .split(" ").filter((w) => w && !SUFFIX.has(w)).join(" ");
}
export function namesMatch(a: string, b: string): boolean {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  if (x === y || x.replace(/ /g, "") === y.replace(/ /g, "")) return true;
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  const common = [...A].filter((w) => B.has(w)).length;
  return (2 * common) / (A.size + B.size) >= 0.8;
}

export const regDigits = (s?: string | null) => (s ?? "").replace(/\D/g, "").replace(/^0+/, "");

async function registry(params: Record<string, string>): Promise<Rec[]> {
  const u = new URL(REGISTRY);
  u.searchParams.set("resource_id", RESOURCE);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`registry ${r.status}`);
  const j = await r.json();
  // DKAN answers success:false with total 0 when nothing matches
  if (!Array.isArray(j?.result?.records)) throw new Error("registry error");
  return j.result.records as Rec[];
}

async function vies(vat: string): Promise<{ valid: boolean; name?: string }> {
  const r = await fetch(`${VIES}/CY/vat/${encodeURIComponent(vat)}`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`vies ${r.status}`);
  const j = await r.json();
  if (j.userError && j.userError !== "VALID" && j.userError !== "INVALID") throw new Error(`vies ${j.userError}`);
  const name = typeof j.name === "string" && j.name.trim() && j.name.trim() !== "---" ? j.name.trim() : undefined;
  return { valid: !!j.isValid, name };
}

export async function verifyCompany(c: { legal_name: string | null; display_name: string | null; reg_no: string | null; vat_no: string | null }): Promise<Verification> {
  const issues: string[] = [], warnings: string[] = [];
  const name = (c.legal_name || c.display_name || "").trim();
  const reg = regDigits(c.reg_no);
  let unavailable = false;
  let registryOut: Verification["registry"] = null;
  let suggestion: Verification["suggestion"] = null;

  if (!name) issues.push("Add your company's legal name exactly as registered.");
  if (!reg) issues.push("Add your company registration number (e.g. HE 123456).");

  if (reg && name) {
    try {
      const recs = await registry({ "filters[registration_no]": reg, limit: "20" });
      const current = recs.filter((r) => r.name_status_code === "ACR");
      const pick = current.find((r) => namesMatch(r.organisation_name, name))
        ?? current.find((r) => r.organisation_type_code === "C") ?? current[0];
      if (!pick) {
        issues.push(`We couldn't find registration no. ${c.reg_no} in the Cyprus Registrar of Companies. Please check the number.`);
      } else {
        registryOut = { name: pick.organisation_name, reg_no: pick.registration_no, type: pick.organisation_type,
          status: statusEn(pick.organisation_status), registered_on: pick.registration_date };
        if (!namesMatch(pick.organisation_name, name)) {
          const former = recs.find((r) => r.name_status_code !== "ACR" && namesMatch(r.organisation_name, name));
          issues.push(former
            ? `"${name}" is a former name. The registered name for ${c.reg_no} is now "${pick.organisation_name}".`
            : `The legal name doesn't match registration no. ${c.reg_no}. The registry has "${pick.organisation_name}".`);
        }
        const st = pick.organisation_status;
        if (DEAD.some((d) => st.startsWith(d))) issues.push(`The registry lists this company as "${statusEn(st)}". Only active companies can join.`);
        else if (st !== REGISTERED) warnings.push(`Registry status: ${statusEn(st)}.`);
      }
      if (issues.length) {
        const byName = await registry({ q: normName(name), limit: "10" }).catch(() => [] as Rec[]);
        const hit = byName.find((r) => r.name_status_code === "ACR" && normName(r.organisation_name) === normName(name)
          && !DEAD.some((d) => r.organisation_status.startsWith(d)) && regDigits(r.registration_no) !== reg);
        if (hit) suggestion = { name: hit.organisation_name, reg_no: hit.registration_no };
      }
    } catch (e) {
      unavailable = true;
      warnings.push(`Registry lookup unavailable (${(e as Error).message}). Checked manually during review.`);
    }
  }

  let vatOut: Verification["vat"] = null;
  const vatRaw = (c.vat_no ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (vatRaw) {
    const vat = vatRaw.replace(/^CY/, "");
    if (!/^\d{8}[A-Z]$/.test(vat)) {
      issues.push("A Cyprus VAT number looks like CY12345678X (8 digits and a letter).");
    } else {
      try {
        vatOut = await vies(vat);
        if (!vatOut.valid) issues.push(`VAT number CY${vat} isn't active in the EU VIES register.`);
        else if (vatOut.name && name && !namesMatch(vatOut.name, name)) warnings.push(`VIES name for this VAT number is "${vatOut.name}".`);
      } catch (e) {
        warnings.push(`VAT check unavailable (${(e as Error).message}).`);
      }
    }
  }

  const status: Verification["status"] = issues.length ? "mismatch" : unavailable ? "unavailable" : "verified";
  return { status, checked_at: new Date().toISOString(), issues, warnings, registry: registryOut, vat: vatOut, suggestion };
}
