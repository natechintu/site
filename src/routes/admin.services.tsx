import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ImageIcon, Loader2, Upload } from "lucide-react";

import {
  getAdminSettings,
  removeService,
  saveService,
  saveCeramicCopy,
  saveCeramicMode,
  saveNextPriceDate,
  saveTravelFee,
} from "@/lib/api/admin.functions";
import { CatalogEditor } from "@/components/admin/CatalogEditor";
import { listCatalog } from "@/lib/api/admin.functions";
import { getCatalog } from "@/lib/api/booking.functions";
import { clearServiceImage, getServiceImages, setServiceImage } from "@/lib/api/content.functions";
import { Badge, Button, Section, SettingsRow, inputCls } from "@/components/admin/ui";
import { adminLoader, adminRoute } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/services")({
  ...adminRoute,
  loader: adminLoader(() => listCatalog()),
  component: Services,
});

// Layout (2026-12 redesign): the package list comes first, because it's what
// this page is for. The rules that act on every package (mobile fee, the
// season price switch) and the ceramic and photo settings follow as Sections
// of SettingsRows, each saving on its own exactly as before.
function Services() {
  return (
    <>
      <CatalogEditor
        preloaded={Route.useLoaderData()}
        kind="service"
        header={{
          title: "Services",
          subtitle:
            "Your packages. Edits here change the booking form immediately — price and duration are re-read on every booking.",
        }}
        labels={{
          titleField: "Package name",
          detailField: "Tagline",
          detailHint: 'Shown under the name, e.g. "Interior & Exterior".',
          addButton: "New package",
          emptyTitle: "No packages",
          emptyBody: "Add at least one package so customers have something to book.",
        }}
        onSave={(item) =>
          saveService({
            data: {
              id: item.id,
              title: item.title,
              subtitle: item.detail,
              priceValue: item.price,
              durationMinutes: item.durationMinutes,
              features: (item.features ?? []).map((f) => f.trim()).filter(Boolean),
              description: item.description ?? "",
              active: item.active,
              sortOrder: item.sortOrder,
              materialCost: item.materialCost ?? 0,
              nextPrice: item.nextPrice ?? null,
            },
          })
        }
        onDelete={(id) => removeService({ data: { id } })}
      />

      <div className="mt-4 space-y-4">
        <Section
          title="Pricing rules"
          description="Charges and price changes that apply across every package."
        >
          <MobileFeeRow />
          <NextPricesRow />
        </Section>
        <CeramicModeCard />
        <CeramicCopyEditor />
        <PackagePhotosCard />
      </div>
    </>
  );
}

/** Saved / failed line under a control. Token colours so it reads in light mode. */
function InlineMsg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <p
      role={msg.ok ? undefined : "alert"}
      className={`text-[12.5px] ${msg.ok ? "text-[var(--success)]" : "text-destructive"}`}
    >
      {msg.text}
    </p>
  );
}

/**
 * A row's control while its settings load. Holding the space keeps the card
 * from growing a beat after the page appears.
 */
function RowSkeleton() {
  return <div className="h-9 w-48 max-w-full rounded-[10px] bg-[var(--fill-2)]" aria-hidden />;
}

/**
 * The mobile fee, next to the prices it's added to. The same value is also
 * editable in Settings — both read and write the one `travelFee` setting.
 */
function MobileFeeRow() {
  const [fee, setFee] = useState<number | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    getAdminSettings()
      .then((r) => {
        setFee(r.settings.travelFee);
        setSaved(r.settings.travelFee);
      })
      .catch(() => undefined);
  }, []);

  const save = async () => {
    if (fee === null) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveTravelFee({ data: { travelFee: Math.max(0, Math.round(fee)) } });
      setFee(res.travelFee);
      setSaved(res.travelFee);
      setMsg({ ok: true, text: "Saved. New mobile bookings use this fee." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsRow
      label="Mobile detailing fee"
      description="Added on top of the package when a customer picks mobile service. Set it to 0 to make mobile free."
    >
      {fee === null ? (
        <RowSkeleton />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-32">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">
                $
              </span>
              <input
                type="number"
                min={0}
                step={1}
                aria-label="Mobile detailing fee"
                className={`${inputCls} tnum pl-7`}
                value={fee}
                onChange={(e) => setFee(Number(e.target.value))}
              />
            </div>
            <Button variant="primary" loading={busy} disabled={fee === saved} onClick={save}>
              Save fee
            </Button>
          </div>
          <InlineMsg msg={msg} />
        </div>
      )}
    </SettingsRow>
  );
}

/** Packages that have a photo on the homepage, in display order. */
const PHOTO_PACKAGES = ["diamond", "gold", "silver"];

/**
 * The photo on each package card on the homepage. Blank = the bundled
 * placeholder. Images are shrunk in the browser before upload.
 */
function PackagePhotosCard() {
  const [images, setImages] = useState<Record<string, string> | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const [imgs, cat] = await Promise.all([getServiceImages(), getCatalog().catch(() => null)]);
    setImages(imgs.images);
    if (cat) setTitles(Object.fromEntries(cat.services.map((s) => [s.id, s.title])));
  };

  useEffect(() => {
    load().catch(() => setImages({}));
  }, []);

  if (!images) return null;

  const upload = async (serviceId: string, file: File) => {
    setBusy(serviceId);
    setMsg(null);
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Couldn't process that image.");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const base64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1] ?? "";
      await setServiceImage({ data: { serviceId, mime: "image/jpeg", base64 } });
      await load();
      setMsg({ ok: true, text: "Photo updated. It shows on the homepage now." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Upload failed." });
    } finally {
      setBusy(null);
    }
  };

  const reset = async (serviceId: string) => {
    if (!confirm("Go back to the default photo for this package?")) return;
    setBusy(serviceId);
    try {
      await clearServiceImage({ data: { serviceId } });
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title="Package photos"
      description="The picture on each package on your homepage. Large images are shrunk before upload."
    >
      {msg && (
        <div className="mb-4">
          <InlineMsg msg={msg} />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {PHOTO_PACKAGES.map((id) => (
          <PackagePhoto
            key={id}
            title={titles[id] ?? id[0]!.toUpperCase() + id.slice(1)}
            url={images[id] ?? null}
            busy={busy === id}
            onPick={(f) => void upload(id, f)}
            onReset={() => void reset(id)}
          />
        ))}
      </div>
    </Section>
  );
}

function PackagePhoto({
  title,
  url,
  busy,
  onPick,
  onReset,
}: {
  title: string;
  url: string | null;
  busy: boolean;
  onPick: (f: File) => void;
  onReset: () => void;
}) {
  const [input, setInput] = useState<HTMLInputElement | null>(null);
  return (
    <div className="flex flex-col rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-2">
      <div className="overflow-hidden rounded-[10px] bg-[var(--fill-2)] ring-1 ring-inset ring-[var(--line-1)]">
        {url ? (
          <img src={url} alt={`${title} photo`} className="aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 text-[12px] text-muted-foreground">
            <ImageIcon className="h-5 w-5" />
            Using the default photo
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-1.5 pb-1 pt-3">
        <p className="truncate text-[13px] font-semibold text-foreground">{title}</p>
        <Badge tone={url ? "success" : "neutral"}>{url ? "Your photo" : "Default"}</Badge>
      </div>
      <div className="flex flex-wrap gap-2 px-1.5 pb-1.5 pt-2">
        <Button size="sm" variant="primary" loading={busy} onClick={() => input?.click()}>
          <Upload className="h-3.5 w-3.5" /> {url ? "Replace" : "Upload"}
        </Button>
        {url && (
          <Button size="sm" onClick={onReset}>
            Use default
          </Button>
        )}
      </div>
      <input
        ref={setInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

type CeramicMode = "hidden" | "soon" | "open";

const CERAMIC_OPTIONS: { id: CeramicMode; label: string; hint: string }[] = [
  { id: "hidden", label: "Hidden", hint: "Not shown anywhere on the site." },
  {
    id: "soon",
    label: "Coming soon",
    hint: "Shown on the homepage without prices. Can't be booked.",
  },
  { id: "open", label: "Open for reservations", hint: "Prices shown, and customers can book it." },
];

/** Whether ceramic coating is hidden, teased as coming soon, or bookable. */
function CeramicModeCard() {
  const [mode, setMode] = useState<CeramicMode | null>(null);
  const [busy, setBusy] = useState<CeramicMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminSettings()
      .then((r) => setMode(r.settings.ceramicMode ?? "soon"))
      .catch(() => undefined);
  }, []);

  if (!mode) return null;

  const pick = async (next: CeramicMode) => {
    if (next === mode) return;
    setBusy(next);
    setError(null);
    try {
      setMode((await saveCeramicMode({ data: { ceramicMode: next } })).ceramicMode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(null);
    }
  };

  const current = CERAMIC_OPTIONS.find((o) => o.id === mode);

  return (
    <Section
      title="Ceramic coating"
      description="Prices and wording for each coating are edited in the package list above."
      actions={
        <Badge tone={mode === "open" ? "success" : mode === "soon" ? "warning" : "neutral"}>
          {current?.label}
        </Badge>
      }
    >
      <SettingsRow
        label="On the site"
        description="Saves as soon as you pick. Customers see the change on their next page load."
      >
        {/* A radio list rather than a segmented control: each choice needs
            its one-line consequence next to it. */}
        <div
          role="radiogroup"
          aria-label="Ceramic coating on the site"
          className="overflow-hidden rounded-[12px] border border-[var(--line-1)] bg-[var(--card)]"
        >
          {CERAMIC_OPTIONS.map((o) => {
            const active = mode === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy !== null}
                onClick={() => void pick(o.id)}
                className={`flex w-full items-start gap-3 border-b border-[var(--line-1)] px-4 py-3 text-left transition-colors last:border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50 disabled:cursor-wait ${
                  active ? "bg-[var(--fill-1)]" : "hover:bg-[var(--fill-1)]"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset transition-colors ${
                    active ? "bg-primary ring-primary" : "bg-[var(--card)] ring-[var(--line-3)]"
                  }`}
                >
                  {active && <span className="h-1.5 w-1.5 rounded-full bg-[var(--card)]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                    {o.label}
                    {busy === o.id && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                    )}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
                    {o.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[12.5px] text-destructive">
            {error}
          </p>
        )}
      </SettingsRow>
    </Section>
  );
}

/** The ceramic section's intro, three highlights and closing note. */
function CeramicCopyEditor() {
  const [intro, setIntro] = useState<string | null>(null);
  const [points, setPoints] = useState<string[]>(["", "", ""]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    getAdminSettings()
      .then(({ settings: s }) => {
        setIntro(s.ceramicIntro ?? "");
        setPoints([0, 1, 2].map((i) => s.ceramicPoints?.[i] ?? ""));
        setNote(s.ceramicNote ?? "");
      })
      .catch(() => undefined);
  }, []);

  if (intro === null) return null;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await saveCeramicCopy({
        data: { ceramicIntro: intro, ceramicPoints: points, ceramicNote: note },
      });
      setMsg({ ok: true, text: "Saved. The homepage shows it now." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Ceramic section wording"
      description="The homepage section around the coatings. Each coating's own name, price and description are edited in the package list above."
      footer={
        <>
          <div className="mr-auto">
            <InlineMsg msg={msg} />
          </div>
          <Button variant="primary" loading={busy} onClick={save}>
            Save wording
          </Button>
        </>
      }
    >
      <SettingsRow label="Intro" description="The paragraph under the section heading.">
        <textarea
          aria-label="Intro"
          className={`${inputCls} min-h-[88px] resize-y`}
          value={intro}
          maxLength={600}
          onChange={(e) => setIntro(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow
        label="Highlights"
        description="Up to three short points. Leave one blank to hide it."
      >
        <div className="space-y-2">
          {points.map((p, i) => (
            <HighlightInput
              key={i}
              n={i + 1}
              value={p}
              onChange={(v) => setPoints(points.map((x, j) => (j === i ? v : x)))}
            />
          ))}
        </div>
      </SettingsRow>
      <SettingsRow
        label="Note under the coatings"
        description="Small print below the coating cards."
      >
        <textarea
          aria-label="Note under the coatings"
          className={`${inputCls} min-h-[72px] resize-y`}
          value={note}
          maxLength={600}
          onChange={(e) => setNote(e.target.value)}
        />
      </SettingsRow>
    </Section>
  );
}

/** Numbered single-line input for one ceramic highlight. */
function HighlightInput({
  n,
  value,
  onChange,
}: {
  n: number;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-2.5">
      <span className="tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-[11.5px] font-medium text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
        {n}
      </span>
      <input
        aria-label={`Highlight ${n}`}
        className={inputCls}
        value={value}
        maxLength={80}
        placeholder="Leave blank to hide"
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/**
 * When next season's prices start. Each package's next price is set in its
 * own editor above; on this date they all take over at once.
 */
function NextPricesRow() {
  const [date, setDate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    getAdminSettings()
      .then((r) => setDate(r.settings.nextPriceDate ?? ""))
      .catch(() => undefined);
  }, []);

  const save = async (value: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await saveNextPriceDate({ data: { nextPriceDate: value } });
      setDate(r.nextPriceDate);
      setMsg({
        ok: true,
        text: r.nextPriceDate
          ? "Saved. Prices switch over on that date."
          : "Price change cancelled.",
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsRow
      label="Next season prices"
      description="Set each package's next season price in its editor above. Current prices stay until this date; from then on the new ones are shown and charged."
    >
      {date === null ? (
        <RowSkeleton />
      ) : (
        <div className="space-y-2">
          <ControlLabel>New prices start on</ControlLabel>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="New prices start on"
              className={`${inputCls} w-[180px]`}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <Button variant="primary" loading={busy} onClick={() => void save(date)}>
              Save date
            </Button>
            {date && (
              <Button onClick={() => void save("")} disabled={busy}>
                Cancel change
              </Button>
            )}
          </div>
          <InlineMsg msg={msg} />
        </div>
      )}
    </SettingsRow>
  );
}

/** Small caption above a control inside a SettingsRow. */
function ControlLabel({ children }: { children: ReactNode }) {
  return <p className="text-[12px] font-medium text-muted-foreground">{children}</p>;
}
