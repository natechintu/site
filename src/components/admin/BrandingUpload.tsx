import { useRef, useState, type DragEvent } from "react";
import { ImageUp, Loader2 } from "lucide-react";

import { uploadBrandingImage } from "@/lib/api/admin.functions";
import { Button } from "@/components/admin/ui";

/** Target size per slot. A logo must be square; a share image is 1.91:1. */
const TARGET = {
  favicon: { w: 512, h: 512 },
  emailLogo: { w: 512, h: 512 },
  ogImage: { w: 1200, h: 630 },
} as const;

/**
 * Resize the chosen file to the right shape before uploading.
 *
 * Phone cameras and logo exports run to several megabytes and arbitrary
 * dimensions; an app icon needs to be square and small. The image is fitted
 * INSIDE the target rather than stretched to fill it, so a wide wordmark
 * keeps its proportions instead of being squashed into a square — it just
 * gets transparent space above and below.
 *
 * Done in the browser so a large original never crosses the network, and so
 * the server keeps one small file rather than the 8MP version.
 */
async function normalise(
  file: File,
  slot: keyof typeof TARGET,
): Promise<{ base64: string; mime: string }> {
  const { w, h } = TARGET[slot];
  const bitmap = await createImageBitmap(file);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't process that image.");

  // Contain: scale to fit, centre what is left over.
  const scale = Math.min(w / bitmap.width, h / bitmap.height);
  const dw = Math.round(bitmap.width * scale);
  const dh = Math.round(bitmap.height * scale);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
  bitmap.close?.();

  // PNG throughout: it keeps transparency, which a logo usually depends on,
  // and at icon sizes the file is small either way.
  const dataUrl = canvas.toDataURL("image/png");
  return { base64: dataUrl.split(",")[1] ?? "", mime: "image/png" };
}

/**
 * Drag-and-drop for any upload target in the admin.
 *
 * Returns handlers to spread on the element and whether a file is currently
 * held over it. Dropping hands the first file to the same `onFile` the file
 * picker uses, so a drop and a click go down exactly one upload path.
 *
 * A depth counter rather than a boolean: dragenter/dragleave also fire when
 * the pointer crosses the zone's own children, and a plain flag flickered
 * off every time it passed over the thumbnail.
 */
export function useFileDrop(onFile: (file: File) => void, disabled = false) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  return {
    dragging,
    bind: {
      onDragEnter: (e: DragEvent) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setDragging(true);
      },
      onDragOver: (e: DragEvent) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: () => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (disabled) return;
        const file = e.dataTransfer.files?.[0];
        if (file) onFile(file);
      },
    },
  };
}

/**
 * Upload a branding image and get back a URL on this domain.
 *
 * Sits beside the URL field rather than replacing it: pasting a link still
 * works, and an existing one keeps working. But uploading is the option that
 * doesn't rot — a link copied out of Facebook or Google Photos carries an
 * expiry stamp, and when it lapses the favicon, the installed app icon and
 * the logo on every email break together.
 *
 * Two looks from one component. Pass `value` (the current URL, even an empty
 * one) and it becomes a drop zone with a thumbnail of what is set now — the
 * SEO & branding page uses that. Without `value` it stays a compact pill
 * button, so any other caller keeps the small control it had.
 */
export function BrandingUpload({
  slot,
  onUploaded,
  label = "Upload",
  value,
}: {
  slot: "favicon" | "ogImage" | "emailLogo";
  onUploaded: (url: string) => void;
  label?: string;
  /** The image set right now. Turns the button into a drop zone with a preview. */
  value?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A pasted link can point at nothing; remember which URL failed so the
  // thumbnail falls back to the placeholder instead of a broken-image icon.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  const pick = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const { base64, mime } = await normalise(file, slot);
      const res = await uploadBrandingImage({ data: { slot, mime, base64 } });
      onUploaded(res.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const drop = useFileDrop((f) => void pick(f), busy);

  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) void pick(file);
      }}
    />
  );

  const errorLine = error && (
    <p role="alert" className="mt-1.5 text-[11.5px] font-medium text-destructive">
      {error}
    </p>
  );

  // Compact form: a plain outline pill.
  if (value === undefined) {
    return (
      <div className="mt-2">
        {fileInput}
        <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageUp className="h-3.5 w-3.5" />}
          {busy ? "Uploading…" : label}
        </Button>
        {errorLine}
      </div>
    );
  }

  // Drop-zone form. The thumbnail keeps the slot's real shape (square for a
  // logo, 1.91:1 for a share image) so what you see is what gets served.
  const wide = slot === "ogImage";
  const showImage = Boolean(value) && brokenUrl !== value;

  return (
    <div>
      {fileInput}
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        {...drop.bind}
        className={`group flex w-full items-center gap-3.5 rounded-[12px] border border-dashed p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-progress ${
          drop.dragging
            ? "border-primary/60 bg-primary/5"
            : "border-[var(--line-3)] bg-[var(--fill-1)] hover:border-primary/40 hover:bg-[var(--fill-2)]"
        }`}
      >
        <span
          className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[var(--fill-2)] ring-1 ring-inset ring-[var(--line-1)] ${
            wide ? "h-[52px] w-[99px]" : "h-[52px] w-[52px]"
          }`}
        >
          {showImage ? (
            <img
              src={value}
              alt=""
              className="h-full w-full object-contain"
              onError={() => setBrokenUrl(value ?? null)}
            />
          ) : (
            <ImageUp className="h-4 w-4 text-muted-foreground" />
          )}
          {busy && (
            <span className="absolute inset-0 flex items-center justify-center bg-[var(--card)]/80">
              <Loader2 className="h-4 w-4 animate-spin text-foreground" />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-foreground">
            {busy ? "Uploading…" : drop.dragging ? "Drop to upload" : label}
          </span>
          <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
            Drag a file here or click to choose. PNG, JPEG or WebP, resized to{" "}
            {TARGET[slot].w}×{TARGET[slot].h}.
          </span>
        </span>
      </button>
      {errorLine}
    </div>
  );
}
