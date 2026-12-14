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

// Phone photos are often 4-8 MB; re-encode large images to a ~1600px JPEG so
// uploads finish on mobile data. Anything the browser can't decode goes as-is.
async function shrinkImage(file: Blob, name: string): Promise<{ file: Blob; name: string }> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) || file.size < 400_000) return { file, name };
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    if (!out || out.size >= file.size) return { file, name };
    return { file: out, name: name.replace(/\.[^.]*$/, "") + ".jpg" };
  } catch {
    return { file, name };
  }
}

// Upload a photo under <uid>/<folder>/. ID, dispute evidence and company
// documents go to the private `evidence` bucket and come back as a signed URL;
// everything else (profile photos, job proofs, company logos) stays in the
// public `proofs` bucket.
export async function uploadUserFile(folder: string, file: Blob, name: string): Promise<{ url: string; path: string }> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) throw new Error("Please sign in first.");
  ({ file, name } = await shrinkImage(file, name));
  const path = `${uid}/${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${name.replace(/[^\w.]+/g, "_")}`;
  const priv = folder === "id" || folder === "dispute" || folder === "company-docs";
  const bucket = priv ? "evidence" : "proofs";
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  if (!priv) return { url: supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl, path };
  const { data, error: sErr } = await supabase.storage.from(bucket).createSignedUrl(path, EVIDENCE_TTL_S);
  if (sErr || !data) throw sErr ?? new Error("Could not sign upload");
  return { url: data.signedUrl, path };
}
