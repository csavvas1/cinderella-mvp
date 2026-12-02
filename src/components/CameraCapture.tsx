import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { createPortal } from "react-dom";
import { uploadUserFile } from "../lib/supabase";
import { t, LOCALE } from "../lib/i18n";

export interface CapturedPhoto {
  id: string;
  takenAt: string;   // ISO timestamp stamped at capture
  label?: string;    // e.g. "Front", "Back"
  url?: string;      // public URL of the uploaded image in Storage
  path?: string;     // storage object path (for later deletion if needed)
}

// Real in-app camera: getUserMedia (rear camera) -> capture a frame to a canvas
// -> JPEG blob -> upload via uploadUserFile (private bucket for "id"/"dispute",
// public `proofs` otherwise). `folder` namespaces uploads (e.g. "job/<id>").
//
// `steps` turns it into a guided sequence (e.g. ["Front","Back"]) — one shot per
// step. Without `steps` it's free multi-capture (used for proof photos).
export default function CameraCapture({
  title = t("Take photo"),
  steps,
  folder = "misc",
  onClose,
  onDone,
}: {
  title?: string;
  steps?: string[];
  folder?: string;
  onClose: () => void;
  onDone: (photos: CapturedPhoto[]) => void;
}) {
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [flash, setFlash] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [camErr, setCamErr] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const guided = !!steps && steps.length > 0;
  const stepIdx = photos.length;
  const currentLabel = guided ? steps![Math.min(stepIdx, steps!.length - 1)] : undefined;
  const guidedDone = guided && photos.length >= steps!.length;
  const canFinish = (guided ? guidedDone : photos.length > 0) && !uploading;

  // hide the floating tab island while the full-screen camera is open
  useEffect(() => {
    document.documentElement.setAttribute("data-camera-open", "1");
    return () => document.documentElement.removeAttribute("data-camera-open");
  }, []);

  // start the camera on mount; stop it on unmount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } }, audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      } catch {
        if (!cancelled) setCamErr(t("Camera unavailable. Allow camera access and try again."));
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, []);

  async function capture() {
    if ((guided && guidedDone) || uploading) return;
    const video = videoRef.current;
    if (!video || !video.videoWidth) { setCamErr(t("Camera not ready yet.")); return; }
    setFlash(true);
    setTimeout(() => setFlash(false), 150);

    // draw the current frame to a canvas, downscale to a sane max width
    const maxW = 1280;
    const scale = Math.min(1, maxW / video.videoWidth);
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d")!.drawImage(video, 0, 0, w, h);
    const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), "image/jpeg", 0.82));

    const label = currentLabel;
    const id = "ph" + Date.now() + photos.length;
    const takenAt = new Date().toISOString();

    setUploading(true);
    setCamErr("");
    try {
      const { url, path } = await uploadUserFile(folder, blob, "photo.jpg");
      setPhotos((p) => [...p, { id, takenAt, label, url, path }]);
    } catch (e) {
      setCamErr((e as Error).message || t("Upload failed. Try again."));
    } finally {
      setUploading(false);
    }
  }

  function retake() { setPhotos((p) => p.slice(0, -1)); }

  // Render into the phone frame so the full-screen overlay is anchored to the
  // viewport (not a tall, scrollable tab page) — no scrolling to reach the X.
  const host = (typeof document !== "undefined" && document.querySelector(".phone")) || (typeof document !== "undefined" ? document.body : null);
  const ui = (
    <div className={"camfull" + (flash ? " flash" : "")}>
      {/* full-bleed live camera */}
      <video ref={videoRef} playsInline muted className="camfull__video" />

      {/* close button — absolutely pinned top-right, always visible */}
      <button className="camfull__close" onClick={onClose} aria-label={t("Close")}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>


      {/* title bar */}
      <div className="camfull__top">
        <span className="camfull__title">{title}</span>
      </div>

      {guided && (
        <div className="camfull__steps">
          {steps!.map((s, i) => (
            <div key={s} className={"camsteps__pill" + (i < photos.length ? " done" : i === photos.length ? " active" : "")}>
              {i < photos.length && <Check size={12} style={{ verticalAlign: "-2px", marginRight: 3 }} />}{t(s)}
            </div>
          ))}
        </div>
      )}

      {/* framing guide / status */}
      <div className="camfull__hint">
        {camErr
          ? camErr
          : uploading ? t("Uploading…")
          : !guidedDone ? (guided ? t("Align the {label} in the frame", { label: t(currentLabel ?? "").toLocaleLowerCase(LOCALE) }) : t("Position inside the frame"))
          : t("Captured")}
      </div>

      {/* bottom controls over the video */}
      <div className="camfull__bottom">
        {photos.length > 0 && (
          <div className="camfull__thumbs">
            {photos.map((p) => (
              <div key={p.id} className="camthumb">
                {p.url
                  ? <img className="camthumb__img" src={p.url} alt={p.label ? t(p.label) : t("photo")} />
                  : <div className="camthumb__img" />}
                {p.label && <span className="camthumb__lbl">{t(p.label)}</span>}
              </div>
            ))}
          </div>
        )}
        <div className="camfull__bar">
          <div className="camfull__slot">
            {photos.length > 0 && <button className="camfull__text" onClick={retake} disabled={uploading}>{t("Retake")}</button>}
          </div>
          <button className="camfull__shutter" onClick={capture} disabled={guidedDone || uploading || !!camErr} aria-label={t("Capture")}>
            <span className="camfull__shutter-ring" />
          </button>
          <div className="camfull__slot">
            {photos.length > 0 && canFinish && <button className="camfull__done" onClick={() => onDone(photos)}>{t("Done")}</button>}
          </div>
        </div>
      </div>
    </div>
  );

  return host ? createPortal(ui, host) : ui;
}
