import { createClient } from "@supabase/supabase-js";

// Frontend-safe client. Uses the publishable/anon key only — every table is
// protected by row-level security (see the schema), so this key can be shipped
// in the browser. The secret/service key must NEVER appear in frontend code.
const url = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !anonKey) {
  // eslint-disable-next-line no-console
  console.error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — check your .env file.");
}

export const supabase = createClient(url, anonKey);

const EVIDENCE_TTL_S = 60 * 60 * 24 * 180;

// Upload a photo under <uid>/<folder>/. ID + dispute evidence goes to the
// private `evidence` bucket and comes back as a signed URL; everything else
// (profile photos, job proofs) stays in the public `proofs` bucket.
export async function uploadUserFile(folder: string, file: Blob, name: string): Promise<{ url: string; path: string }> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) throw new Error("Please sign in first.");
  const path = `${uid}/${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${name.replace(/[^\w.]+/g, "_")}`;
  const priv = folder === "id" || folder === "dispute";
  const bucket = priv ? "evidence" : "proofs";
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  if (!priv) return { url: supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl, path };
  const { data, error: sErr } = await supabase.storage.from(bucket).createSignedUrl(path, EVIDENCE_TTL_S);
  if (sErr || !data) throw sErr ?? new Error("Could not sign upload");
  return { url: data.signedUrl, path };
}
