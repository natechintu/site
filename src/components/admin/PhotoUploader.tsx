import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Camera, Check, ImagePlus, Loader2, Trash2, X } from "lucide-react";

import { deletePhotoById, getPhotos, uploadPhoto } from "@/lib/api/admin.functions";
import { TabBar } from "./TabBar";
import { Badge, Portal, Button, ErrorNote } from "./ui";

type Photo = Awaited<ReturnType<typeof getPhotos>>["photos"][number];

/**
 * Downscale in the browser before upload. A modern phone photo is 4-8 MB;
 * shrinking to 1600px / JPEG 0.82 gets that to ~250 KB with no visible loss
 * at the sizes these are ever viewed, and keeps the request small.
 */
type UploadMime = "image/jpeg" | "image/png" | "image/webp";

async function downscale(
  file: File,
  maxEdge = 1600,
): Promise<{ base64: string; mime: UploadMime }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process that image.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  return { base64: dataUrl.split(",")[1] ?? "", mime: "image/jpeg" as const };
}

/**
 * One-tap camera capture for a job, phones only.
 *
 * Sits at the top of an open appointment so the two shots that matter are
 * reachable without scrolling a long panel. `capture="environment"` makes a
 * phone open the rear camera straight away rather than a file picker — the
 * whole point is that you can photograph a car mid-job in one tap.
 *
 * Hidden from `lg` up; on a desktop the normal uploader below is better.
 */
export function QuickPhotoCapture({
  bookingId,
  onUploaded,
}: {
  bookingId: string;
  onUploaded?: () => void;
}) {
  const [busy, setBusy] = useState<"before" | "after" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"before" | "after" | null>(null);
  const beforeRef = useRef<HTMLInputElement>(null);
  const afterRef = useRef<HTMLInputElement>(null);

  const send = async (kind: "before" | "after", files: FileList | null) => {
    if (!files?.length) return;
    setBusy(kind);
    setError(null);
    try {
      for (const file of Array.from(files).slice(0, 10)) {
        if (!file.type.startsWith("image/")) continue;
        const { base64, mime } = await downscale(file);
        await uploadPhoto({ data: { bookingId, kind, mime, base64 } });
      }
      setDone(kind);
      setTimeout(() => setDone(null), 2000);
      onUploaded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(null);
    }
  };

  const tile = (kind: "before" | "after", ref: React.RefObject<HTMLInputElement | null>) => (
    <button
      type="button"
      onClick={() => ref.current?.click()}
      disabled={busy !== null}
      className="flex flex-1 items-center gap-3 rounded-[14px] bg-[var(--card)] px-3.5 py-3 text-left text-foreground shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-2)] transition-[transform,background-color] active:scale-[0.98] active:bg-[var(--fill-2)] disabled:opacity-50"
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
          done === kind
            ? "bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[var(--success)]"
            : "bg-[var(--fill-2)] text-foreground ring-1 ring-inset ring-[var(--line-1)]"
        }`}
      >
        {busy === kind ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : done === kind ? (
          <Check className="h-5 w-5" />
        ) : (
          <Camera className="h-5 w-5" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-semibold">
          {done === kind ? "Saved" : kind === "before" ? "Before" : "After"}
        </span>
        <span className="block text-[11.5px] text-muted-foreground">
          {busy === kind ? "Uploading…" : "Opens the camera"}
        </span>
      </span>
    </button>
  );

  return (
    <div className="mb-6 lg:hidden">
      <p className="mb-2 text-[12.5px] font-semibold text-foreground">Quick photo</p>
      <div className="flex gap-2">
        {tile("before", beforeRef)}
        {tile("after", afterRef)}
      </div>
      {error && <p className="mt-2 text-[11.5px] font-medium text-destructive">{error}</p>}

      <input
        ref={beforeRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void send("before", e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={afterRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void send("after", e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

export function PhotoUploader({
  bookingId,
  refreshKey = 0,
  defaultKind = "before",
}: {
  bookingId: string;
  /** Bump to re-read photos after a quick capture. */
  refreshKey?: number;
  /** Which tag new photos get first — Job mode's "after" step sets "after". */
  defaultKind?: "before" | "after" | "other";
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<"before" | "after" | "other">(defaultKind);
  const [lightbox, setLightbox] = useState<Photo | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // The kind picker's pill needs a layoutId unique on the page; this
  // component can appear in a panel and a job screen at once.
  const pillId = useId();

  const load = async () => {
    try {
      const res = await getPhotos({ data: { bookingId } });
      setPhotos(res.photos);
    } catch {
      setPhotos([]);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, refreshKey]);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files).slice(0, 10)) {
        if (!file.type.startsWith("image/")) continue;
        const { base64, mime } = await downscale(file);
        await uploadPhoto({ data: { bookingId, kind, mime, base64 } });
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await deletePhotoById({ data: { id } });
      setLightbox(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete.");
    }
  };

  const groups: { key: Photo["kind"]; label: string }[] = [
    { key: "before", label: "Before" },
    { key: "after", label: "After" },
    { key: "other", label: "Other" },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <TabBar
          layoutId={`photo-kind-${pillId}`}
          size="sm"
          value={kind}
          onChange={setKind}
          tabs={groups.map((g) => ({
            value: g.key,
            label: g.label,
            count: photos ? photos.filter((p) => p.kind === g.key).length : undefined,
          }))}
        />

        <Button size="sm" className="ml-auto" loading={busy} onClick={() => inputRef.current?.click()}>
          <ImagePlus className="h-3.5 w-3.5" /> Add {kind}
        </Button>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => onFiles(e.target.files)}
        />
      </div>

      <AnimatePresence>
        {error && (
          <div className="mb-3">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </AnimatePresence>

      {photos === null ? (
        <div className="flex items-center gap-2 py-3 text-[12.5px] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading photos…
        </div>
      ) : photos.length === 0 ? (
        // The empty state is itself the upload target: one tap, no hunting
        // for the button above.
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-[14px] border border-dashed border-[var(--line-3)] bg-[var(--fill-1)] px-4 py-7 text-center transition-colors hover:border-primary/40 hover:bg-[var(--fill-2)] disabled:opacity-60"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--card)] text-foreground shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-2)]">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          </span>
          <span className="text-[13px] font-medium text-foreground">No photos yet</span>
          <span className="max-w-xs text-[12px] leading-relaxed text-muted-foreground">
            Before/after shots are great for reviews and disputes. Tap to add {kind} photos.
          </span>
        </button>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const list = photos.filter((p) => p.kind === g.key);
            if (!list.length) return null;
            return (
              <div key={g.key}>
                <p className="mb-2 flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
                  {g.label}
                  <span className="tnum opacity-60">{list.length}</span>
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {/* Only photos added after first paint animate in: a fresh
                      upload is something you caused; the existing set is not. */}
                  <AnimatePresence initial={false}>
                    {list.map((p) => (
                      <motion.button
                        key={p.id}
                        type="button"
                        layout
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.94 }}
                        onClick={() => setLightbox(p)}
                        className="relative aspect-square overflow-hidden rounded-[12px] bg-[var(--fill-2)] ring-1 ring-inset ring-[var(--line-2)] transition-[box-shadow] hover:ring-[var(--line-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                      >
                        {p.dataUrl ? (
                          <img
                            src={p.dataUrl}
                            alt={p.caption ?? `${g.label} photo`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                            Missing
                          </div>
                        )}
                      </motion.button>
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox. `admin-theme` so the theme tokens (and the buttons) resolve
          out here in <body>; it paints the theme's own ground, so a photo sits
          on near-black in dark mode and soft grey in light. */}
      <Portal><AnimatePresence>
        {lightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(null)}
            className="admin-theme fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6"
            style={{ backgroundColor: "var(--background)" }}
          >
            <motion.div
              initial={{ scale: 0.96 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.97 }}
              transition={{ type: "spring", stiffness: 520, damping: 38 }}
              onClick={(e) => e.stopPropagation()}
              className="relative flex max-h-full w-full max-w-3xl flex-col"
            >
              {lightbox.dataUrl && (
                <img
                  src={lightbox.dataUrl}
                  alt={lightbox.caption ?? "Vehicle photo"}
                  className="mx-auto max-h-[78vh] rounded-[14px] object-contain ring-1 ring-[var(--line-1)]"
                />
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <Badge>
                  <span className="capitalize">{lightbox.kind}</span>
                  <span className="tnum text-muted-foreground">· {Math.round(lightbox.size / 1024)} KB</span>
                </Badge>
                <div className="flex gap-2">
                  <Button size="sm" variant="danger" onClick={() => remove(lightbox.id)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete photo
                  </Button>
                  <Button size="sm" onClick={() => setLightbox(null)}>
                    <X className="h-3.5 w-3.5" /> Close
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence></Portal>
    </div>
  );
}
