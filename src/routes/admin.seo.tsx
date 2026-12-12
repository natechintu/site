import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Film,
  Globe,
  Image as ImageIcon,
  Images,
  LayoutTemplate,
  Loader2,
  Megaphone,
  Palette,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";

import {
  getAdminSettings,
  listAdminGallery,
  removeGalleryPair,
  saveGalleryPair,
  savePromo,
  saveSiteSettings,
  uploadPhoto,
} from "@/lib/api/admin.functions";
import { clearHeroImage, getHeroImage, setHeroImage } from "@/lib/api/content.functions";
import { BrandingUpload, useFileDrop } from "@/components/admin/BrandingUpload";
import { FieldRow } from "@/components/admin/EditorModal";
import { TabBar } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  Meter,
  PageHeader,
  Section,
  SettingsRow,
  Spinner,
  SuccessNote,
  Toggle,
  inputCls,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/seo")({
  ...adminRoute,
  loader: adminLoader(() => Promise.all([getAdminSettings(), listAdminGallery()])),
  component: Seo,
});

type Settings = Awaited<ReturnType<typeof getAdminSettings>>["settings"];
type Pair = Awaited<ReturnType<typeof listAdminGallery>>["pairs"][number];
type SetField = <K extends keyof Settings>(k: K, v: Settings[K]) => void;

/** iPhone photos (.heic / .heif). Only Safari can draw these natively. */
function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** A readable message from whatever a decoder threw (often not an Error). */
function errorText(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string") return e.message;
  if (typeof e === "string" && e) return e;
  return fallback;
}

/**
 * Decode a picked photo. Safari reads iPhone HEIC natively; everywhere else
 * a HEIC goes through heic-to (an up-to-date libheif build that handles
 * recent iPhone photos). The converter is large, so it's only downloaded
 * when a HEIC is actually picked.
 */
async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (native) {
    if (!isHeic(file)) throw new Error("That file isn't an image this browser can read. Try a JPEG or PNG.");
    try {
      const { heicTo } = await import("heic-to");
      const jpeg = await heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
      return await createImageBitmap(jpeg);
    } catch (e) {
      throw new Error(
        `Couldn't convert that iPhone photo (${errorText(e, errorText(native, "unknown error"))}). Export it as JPEG and try again.`,
      );
    }
  }
}

/** Same downscale as the booking photo uploader — keeps requests small. */
async function downscale(file: File, maxEdge = 1600): Promise<string> {
  const bitmap = await decode(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process that image.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.82).split(",")[1] ?? "";
}

// ============================ Sub-sections ==============================

/**
 * The page is long, so it is split into five areas. The first three edit
 * fields of the one site-settings record and share one Save; Gallery and
 * Season save (or upload) on their own, so the page-level Save is only shown
 * where it actually does something.
 */
type Area = "search" | "branding" | "homepage" | "gallery" | "season";

const AREAS: {
  value: Area;
  label: string;
  short: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: "search", label: "Search appearance", short: "Search", hint: "Title, description, domain", icon: Search },
  { value: "branding", label: "Branding", short: "Branding", hint: "Logo, tagline, share image", icon: Palette },
  { value: "homepage", label: "Homepage", short: "Homepage", hint: "Headline, pills, background", icon: LayoutTemplate },
  { value: "gallery", label: "Before and after", short: "Gallery", hint: "Your own result photos", icon: Images },
  { value: "season", label: "Season reservations", short: "Season", hint: "Closure and next-season offer", icon: Megaphone },
];

const SITE_SETTINGS_AREAS: Area[] = ["search", "branding", "homepage"];

function Seo() {
  const [s, setS] = useState<Settings | null>(null);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [area, setArea] = useState<Area>("search");

  const loadWith = async (given?: [Awaited<ReturnType<typeof getAdminSettings>>, Awaited<ReturnType<typeof listAdminGallery>>]) => {
    try {
      const [set, gal] = (given ?? (await Promise.all([getAdminSettings(), listAdminGallery()])));
      setS(set.settings);
      setPairs(gal.pairs);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
    }
  };
  const load = () => loadWith();

  usePreloaded(Route.useLoaderData(), loadWith);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 3500);
  };

  const save = async () => {
    if (!s) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveSiteSettings({
        data: {
          siteUrl: s.siteUrl,
          siteTitle: s.siteTitle,
          siteTagline: s.siteTagline,
          siteDescription: s.siteDescription,
          siteKeywords: s.siteKeywords,
          ogImageUrl: s.ogImageUrl,
          faviconUrl: s.faviconUrl,
          twitterHandle: s.twitterHandle,
          heroHeadline: s.heroHeadline,
          heroHeadlineAccent: s.heroHeadlineAccent,
          heroSubtext: s.heroSubtext,
          statClients: s.statClients,
          statVehicles: s.statVehicles,
          statClientsLabel: s.statClientsLabel,
          statVehiclesLabel: s.statVehiclesLabel,
          statRatingLabel: s.statRatingLabel,
          heroBadge: s.heroBadge,
          heroPill: s.heroPill,
          reviewTotal: s.reviewTotal,
          googleReviewsUrl: s.googleReviewsUrl,
          facebookUrl: s.facebookUrl,
        },
      });
      setS(res.settings);
      flash("Saved. Reload the public site to see the new tags.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  if (!s && !error) return <Spinner label="Loading…" />;
  if (!s) return <ErrorNote>{error}</ErrorNote>;

  const set: SetField = (k, v) => setS({ ...s, [k]: v });
  const savesSettings = SITE_SETTINGS_AREAS.includes(area);
  const saveBar = <SaveBar busy={busy} onSave={save} />;

  return (
    <>
      <PageHeader
        title="SEO & branding"
        subtitle="What Google, social previews and your homepage show to visitors."
        actions={
          savesSettings ? (
            <Button variant="primary" loading={busy} onClick={save}>
              Save changes
            </Button>
          ) : undefined
        }
      />

      {/* Notes sit above the sub-sections so a save from any of them is
          reported in the same place. The wrapper only takes space when a
          note is showing. */}
      <div className="space-y-2 [&:not(:empty)]:mb-4">
        <AnimatePresence>
          {error && <ErrorNote>{error}</ErrorNote>}
          {ok && <SuccessNote>{ok}</SuccessNote>}
        </AnimatePresence>
      </div>

      <div className="xl:grid xl:grid-cols-[212px_minmax(0,1fr)] xl:gap-8">
        <AreaNav value={area} onChange={setArea} galleryCount={pairs?.length ?? 0} />

        <div className="min-w-0">
          {/* Below xl: the same areas as a pill bar. `w-max` keeps
              it on one line; the strip scrolls sideways instead of wrapping
              into a two-row pill. */}
          <div className="-mx-4 mb-4 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:-mx-10 lg:px-10 xl:hidden">
            <div className="w-max">
              <TabBar
                tabs={AREAS.map((a) => ({
                  value: a.value,
                  label: a.short,
                  count: a.value === "gallery" ? pairs?.length : undefined,
                }))}
                value={area}
                onChange={setArea}
                layoutId="seo-area-tabs"
                size="sm"
              />
            </div>
          </div>

          <AreaPanel active={area === "search"}>
            <SearchArea s={s} set={set} footer={saveBar} />
          </AreaPanel>
          <AreaPanel active={area === "branding"}>
            <BrandingArea s={s} set={set} footer={saveBar} />
          </AreaPanel>
          <AreaPanel active={area === "homepage"}>
            <HomepageArea s={s} set={set} footer={saveBar} />
            <HeroImageCard onOk={flash} onError={setError} />
          </AreaPanel>
          <AreaPanel active={area === "gallery"}>
            <GalleryCard pairs={pairs} reload={load} onError={setError} onOk={flash} />
          </AreaPanel>
          <AreaPanel active={area === "season"}>
            <PromoCard onOk={flash} onError={setError} />
          </AreaPanel>
        </div>
      </div>
    </>
  );
}

/**
 * Sticky list of areas on wide screens. Only from xl: between lg and xl the
 * sidebar already takes a quarter of the width, and a second column of nav
 * squeezed the settings rows to half a phone's width. The pill bar covers
 * everything below that.
 */
function AreaNav({
  value,
  onChange,
  galleryCount,
}: {
  value: Area;
  onChange: (a: Area) => void;
  galleryCount: number;
}) {
  return (
    <nav aria-label="SEO & branding sections" className="hidden xl:block">
      <div className="sticky top-6 space-y-0.5">
        {AREAS.map((a) => {
          const active = a.value === value;
          const Icon = a.icon;
          return (
            <button
              key={a.value}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onChange(a.value)}
              className={`relative isolate flex w-full items-start gap-2.5 rounded-[12px] px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                active ? "text-foreground" : "text-muted-foreground hover:bg-[var(--fill-1)] hover:text-foreground"
              }`}
            >
              {/* One shared pill that slides between items, same as TabBar. */}
              {active && (
                <motion.span
                  layoutId="seo-area-nav"
                  transition={{ type: "spring", stiffness: 480, damping: 38 }}
                  className="absolute inset-0 -z-10 rounded-[12px] bg-[var(--card)] shadow-[0_0_0_1px_var(--line-1),var(--edge-light),0_1px_2px_oklch(0_0_0/0.12)]"
                />
              )}
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? "text-primary" : ""}`} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 text-[13px] font-medium">
                  {a.label}
                  {a.value === "gallery" && galleryCount > 0 && (
                    <span className="tnum text-[11.5px] text-muted-foreground">{galleryCount}</span>
                  )}
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
                  {a.hint}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * One area's content. Every area stays mounted and the inactive ones are
 * just hidden: unsaved edits in Season (which keeps its own draft) survive a
 * look at another area, and nothing refetches on every switch. The fade runs
 * only when an area is shown, which is something the person did.
 */
function AreaPanel({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <motion.div
      hidden={!active}
      initial={false}
      animate={active ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-4"
    >
      {children}
    </motion.div>
  );
}

/** Footer for the cards that edit the shared site-settings record. */
function SaveBar({ busy, onSave }: { busy: boolean; onSave: () => void }) {
  return (
    <>
      <p className="mr-auto text-[12px] text-muted-foreground">
        Saves search, branding and homepage text together.
      </p>
      <Button variant="primary" loading={busy} onClick={onSave}>
        Save changes
      </Button>
    </>
  );
}

/**
 * Character count with a thin bar. Green inside the range search engines
 * show in full, amber once it runs past and would be cut off.
 */
function LengthMeter({ n, min, max }: { n: number; min: number; max: number }) {
  const tone: Tone = n === 0 ? "neutral" : n > max ? "warning" : n >= min ? "success" : "neutral";
  return (
    <div className="mt-2 flex items-center gap-3">
      <Meter value={n} max={max} tone={tone} className="flex-1" />
      <span
        className={`tnum shrink-0 text-[11.5px] ${n > max ? "font-medium text-[var(--warning)]" : "text-muted-foreground"}`}
      >
        {n}/{max}
      </span>
    </div>
  );
}

/** Small caption above a preview, in sentence case like every other label. */
function PreviewLabel({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-[12px] font-medium text-muted-foreground">{children}</p>;
}

/** A recessed tray that previews sit in, so they read as "not a control". */
function PreviewTray({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-3 sm:p-4 ${className}`}>
      {children}
    </div>
  );
}

// ========================= Search appearance ============================

function SearchArea({ s, set, footer }: { s: Settings; set: SetField; footer: ReactNode }) {
  const host = s.siteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "") || "yourdomain.com";
  return (
    <Section
      title="Search listing"
      description="How your homepage appears in Google results."
      footer={footer}
    >
      {/* Live Google-style preview. Colours come from the theme's info and
          muted tokens rather than Google's own blue, so it reads in both
          light and dark mode. */}
      <PreviewTray className="mb-2">
        <PreviewLabel>Google preview</PreviewLabel>
        <div className="rounded-[10px] bg-[var(--card)] p-4 shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--fill-2)] ring-1 ring-inset ring-[var(--line-1)]">
              {s.faviconUrl ? (
                <img
                  src={s.faviconUrl}
                  alt=""
                  className="h-full w-full object-contain"
                  onError={(e) => (e.currentTarget.style.display = "none")}
                />
              ) : (
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
              )}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[12.5px] text-foreground">{host}</p>
              <p className="truncate text-[11.5px] text-muted-foreground">
                {s.siteUrl || "yourdomain.com"}
              </p>
            </div>
          </div>
          <p className="mt-2 truncate text-[17px] leading-snug text-[var(--info)]">
            {s.siteTitle || "Your site title"}
          </p>
          <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
            {s.siteDescription || "Your meta description shows here."}
          </p>
        </div>
      </PreviewTray>

      <SettingsRow
        label="Site URL"
        description="Your live domain. Also used for the Google OAuth redirect and the canonical tag."
      >
        <input
          className={inputCls}
          aria-label="Site URL"
          value={s.siteUrl}
          placeholder="https://detailedbynate.com"
          onChange={(e) => set("siteUrl", e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="Site title" description="Google usually cuts off past 60 characters.">
        <input
          className={inputCls}
          aria-label="Site title"
          value={s.siteTitle}
          maxLength={120}
          onChange={(e) => set("siteTitle", e.target.value)}
        />
        <LengthMeter n={s.siteTitle.length} min={1} max={60} />
      </SettingsRow>
      <SettingsRow label="Meta description" description="The grey text under the title. Aim for 120–160 characters.">
        <textarea
          className={`${inputCls} min-h-[88px] resize-y`}
          aria-label="Meta description"
          value={s.siteDescription}
          maxLength={320}
          onChange={(e) => set("siteDescription", e.target.value)}
        />
        <LengthMeter n={s.siteDescription.length} min={120} max={160} />
      </SettingsRow>
      <SettingsRow label="Keywords" description="Comma separated. Minor SEO value these days.">
        <input
          className={inputCls}
          aria-label="Keywords"
          value={s.siteKeywords}
          maxLength={300}
          onChange={(e) => set("siteKeywords", e.target.value)}
        />
      </SettingsRow>
    </Section>
  );
}

// ============================== Branding ================================

function BrandingArea({ s, set, footer }: { s: Settings; set: SetField; footer: ReactNode }) {
  return (
    <>
      <Section title="Identity" description="Your logo and the line that sits with your name.">
        <SettingsRow
          label="Logo / favicon"
          description="The browser-tab icon, and the icon of the admin app on your phone. A square PNG, 512×512, works everywhere."
        >
          <BrandingUpload
            slot="favicon"
            label="Upload a logo"
            value={s.faviconUrl}
            onUploaded={(url) => set("faviconUrl", url)}
          />
          <label className="mt-3 block">
            <span className="mb-1.5 block text-[12px] text-muted-foreground">Or paste a link</span>
            <input
              className={inputCls}
              value={s.faviconUrl}
              placeholder="https://detailedbynate.com/favicon.png"
              onChange={(e) => set("faviconUrl", e.target.value)}
            />
          </label>
          {/* A link copied out of Facebook or Google Photos carries an
              expiry stamp and will stop working. Uploading avoids it. */}
          {/^https?:\/\//i.test(s.faviconUrl) && (
            <p className="mt-2 rounded-[10px] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--warning)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--warning)_22%,transparent)]">
              This points at another site. Links from Facebook, Google Photos and similar
              expire — upload the file instead and it will be served from your own domain.
            </p>
          )}
        </SettingsRow>
        <SettingsRow label="Tagline" description="Used on the site, not in search results.">
          <input
            className={inputCls}
            aria-label="Tagline"
            value={s.siteTagline}
            maxLength={160}
            onChange={(e) => set("siteTagline", e.target.value)}
          />
        </SettingsRow>
      </Section>

      <Section
        title="Social sharing"
        description="What shows when someone posts or texts a link to your site."
        footer={footer}
      >
        <PreviewTray className="mb-2">
          <PreviewLabel>Social preview</PreviewLabel>
          <div className="max-w-md overflow-hidden rounded-[10px] bg-[var(--card)] shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)]">
            {s.ogImageUrl ? (
              <img
                src={s.ogImageUrl}
                alt=""
                className="aspect-[1200/630] w-full bg-[var(--fill-1)] object-cover"
                onError={(e) => (e.currentTarget.style.display = "none")}
              />
            ) : (
              <div className="flex aspect-[1200/630] w-full items-center justify-center bg-[var(--fill-2)] text-[11.5px] text-muted-foreground">
                <ImageIcon className="mr-1.5 h-3.5 w-3.5" /> No share image set
              </div>
            )}
            <div className="border-t border-[var(--line-1)] px-3 py-2.5">
              <p className="truncate text-[11px] text-muted-foreground">
                {s.siteUrl.replace(/^https?:\/\//, "") || "yourdomain.com"}
              </p>
              <p className="truncate text-[13px] font-semibold text-foreground">{s.siteTitle}</p>
              <p className="line-clamp-1 text-[11.5px] text-muted-foreground">{s.siteDescription}</p>
            </div>
          </div>
        </PreviewTray>

        <SettingsRow
          label="Share image"
          description="Shown when the link is posted. 1200×630 works best. Must be a public URL — crawlers can't read uploads."
        >
          <BrandingUpload
            slot="ogImage"
            label="Upload a share image"
            value={s.ogImageUrl}
            onUploaded={(url) => set("ogImageUrl", url)}
          />
          <label className="mt-3 block">
            <span className="mb-1.5 block text-[12px] text-muted-foreground">Or paste a link</span>
            <input
              className={inputCls}
              value={s.ogImageUrl}
              placeholder="https://detailedbynate.com/share.jpg"
              onChange={(e) => set("ogImageUrl", e.target.value)}
            />
          </label>
        </SettingsRow>
        <SettingsRow label="X (Twitter) handle" description="Credited on cards shared to X.">
          <input
            className={inputCls}
            aria-label="X (Twitter) handle"
            value={s.twitterHandle}
            placeholder="@detailedbynate"
            onChange={(e) => set("twitterHandle", e.target.value)}
          />
        </SettingsRow>
      </Section>
    </>
  );
}

// ============================== Homepage ================================

function HomepageArea({ s, set, footer }: { s: Settings; set: SetField; footer: ReactNode }) {
  const pills = [
    s.statClientsLabel.trim() && `${s.statClients}+ ${s.statClientsLabel}`,
    s.statRatingLabel.trim() && `5.0 ★★★★★ ${s.statRatingLabel}`,
    s.statVehiclesLabel.trim() && `${s.statVehicles}+ ${s.statVehiclesLabel}`,
    s.heroPill.trim(),
  ].filter(Boolean) as string[];

  return (
    // Hero wording, next to a preview of how it reads. The preview sticks
    // beside the form on wide screens and comes first on narrow ones, so you
    // always see the result of what you are typing.
    <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_300px] 2xl:items-start">
      <div className="order-first 2xl:sticky 2xl:top-6 2xl:order-last">
        <Section title="Preview" description="Roughly how the top of your homepage reads.">
          <PreviewTray>
            {s.heroBadge.trim() && (
              <span className="mb-2.5 inline-block rounded-full bg-[var(--card)] px-2.5 py-0.5 text-[10.5px] text-muted-foreground ring-1 ring-inset ring-[var(--line-2)]">
                {s.heroBadge}
              </span>
            )}
            <p className="text-[22px] font-bold leading-tight tracking-tight text-foreground">
              {s.heroHeadline}
              <br />
              <span className="text-primary">{s.heroHeadlineAccent}</span>
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{s.heroSubtext}</p>
            {pills.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {pills.map((t, i) => (
                  <span
                    key={i}
                    className="rounded-full bg-[var(--card)] px-2.5 py-1 text-[10.5px] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]"
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
          </PreviewTray>
        </Section>
      </div>

      <div className="min-w-0 space-y-4">
        <Section
          title="Homepage headline"
          description="The big text customers land on. The second line keeps the accent colour."
        >
          <SettingsRow
            label="Badge above the headline"
            description="The small pill at the very top, e.g. a seasonal message. Leave blank to hide it."
          >
            <input
              className={inputCls}
              aria-label="Badge above the headline"
              value={s.heroBadge}
              maxLength={80}
              onChange={(e) => set("heroBadge", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow label="Headline" description="Two lines. The second one is drawn in the accent colour.">
            <div className="space-y-2">
              <input
                className={inputCls}
                aria-label="Headline, first line"
                placeholder="First line"
                value={s.heroHeadline}
                maxLength={80}
                onChange={(e) => set("heroHeadline", e.target.value)}
              />
              <input
                className={inputCls}
                aria-label="Headline, second line"
                placeholder="Second line"
                value={s.heroHeadlineAccent}
                maxLength={80}
                onChange={(e) => set("heroHeadlineAccent", e.target.value)}
              />
            </div>
          </SettingsRow>
          <SettingsRow label="Description underneath">
            <textarea
              className={`${inputCls} min-h-[88px] resize-y`}
              aria-label="Description underneath"
              value={s.heroSubtext}
              maxLength={400}
              onChange={(e) => set("heroSubtext", e.target.value)}
            />
          </SettingsRow>
        </Section>

        <Section
          title="Pills under the buttons"
          description="Leave any label blank to hide that pill."
        >
          <SettingsRow label="First counter" description="Animates up from zero, with a + after it.">
            <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
              <input
                className={`${inputCls} tnum`}
                aria-label="First counter, number"
                type="number"
                min={0}
                value={s.statClients}
                onChange={(e) => set("statClients", Number(e.target.value))}
              />
              <input
                className={inputCls}
                aria-label="First counter, label"
                value={s.statClientsLabel}
                maxLength={40}
                placeholder="clients served"
                onChange={(e) => set("statClientsLabel", e.target.value)}
              />
            </div>
          </SettingsRow>
          <SettingsRow label="Second counter">
            <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
              <input
                className={`${inputCls} tnum`}
                aria-label="Second counter, number"
                type="number"
                min={0}
                value={s.statVehicles}
                onChange={(e) => set("statVehicles", Number(e.target.value))}
              />
              <input
                className={inputCls}
                aria-label="Second counter, label"
                value={s.statVehiclesLabel}
                maxLength={40}
                placeholder="vehicles detailed"
                onChange={(e) => set("statVehiclesLabel", e.target.value)}
              />
            </div>
          </SettingsRow>
          <SettingsRow label="Rating pill" description="Always shows 5.0 and five stars.">
            <input
              className={inputCls}
              aria-label="Rating pill, label"
              value={s.statRatingLabel}
              maxLength={40}
              placeholder="star rating"
              onChange={(e) => set("statRatingLabel", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow label="Last pill" description="Plain text, e.g. what you offer.">
            <input
              className={inputCls}
              aria-label="Last pill"
              value={s.heroPill}
              maxLength={80}
              onChange={(e) => set("heroPill", e.target.value)}
            />
          </SettingsRow>
        </Section>

        <Section
          title="Reviews section"
          description="The count and links under the reviews on your homepage."
          footer={footer}
        >
          <SettingsRow
            label="Five-star reviews (total)"
            description={`Shown as "${s.reviewTotal} five-star reviews on Google and Facebook" in the reviews section.`}
          >
            <input
              className={`${inputCls} tnum max-w-[140px]`}
              aria-label="Five-star reviews (total)"
              type="number"
              min={0}
              value={s.reviewTotal}
              onChange={(e) => set("reviewTotal", Number(e.target.value))}
            />
          </SettingsRow>
          <SettingsRow label="Google reviews link" description="Your Google Business Profile reviews page.">
            <input
              className={inputCls}
              aria-label="Google reviews link"
              value={s.googleReviewsUrl}
              placeholder="https://g.page/r/..."
              onChange={(e) => set("googleReviewsUrl", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow label="Facebook page link">
            <input
              className={inputCls}
              aria-label="Facebook page link"
              value={s.facebookUrl}
              placeholder="https://www.facebook.com/..."
              onChange={(e) => set("facebookUrl", e.target.value)}
            />
          </SettingsRow>
        </Section>
      </div>
    </div>
  );
}

// ========================== Before / after ==============================

function GalleryCard({
  pairs,
  reload,
  onError,
  onOk,
}: {
  pairs: Pair[] | null;
  reload: () => Promise<void>;
  onError: (m: string) => void;
  onOk: (m: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [detail, setDetail] = useState("");
  const [description, setDescription] = useState("");
  const [packageLabel, setPackageLabel] = useState("");
  const [before, setBefore] = useState<{ id: string; url: string } | null>(null);
  const [after, setAfter] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (which: "before" | "after", file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const base64 = await downscale(file);
      const res = await uploadPhoto({
        data: { kind: which, mime: "image/jpeg", base64 },
      });
      const url = `data:image/jpeg;base64,${base64}`;
      if (which === "before") setBefore({ id: res.photo.id, url });
      else setAfter({ id: res.photo.id, url });
    } catch (e) {
      onError(errorText(e, "Upload failed."));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!before || !after || !label.trim()) return;
    setBusy(true);
    try {
      await saveGalleryPair({
        data: {
          label: label.trim(),
          detail: detail.trim(),
          description: description.trim(),
          packageLabel: packageLabel.trim(),
          beforePhotoId: before.id,
          afterPhotoId: after.id,
          sortOrder: pairs?.length ?? 0,
          active: true,
        },
      });
      setLabel("");
      setDetail("");
      setDescription("");
      setPackageLabel("");
      setBefore(null);
      setAfter(null);
      onOk("Added to the gallery.");
      await reload();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  // What's still missing, said in the footer next to the disabled button
  // rather than leaving the person to guess why it won't press.
  const missing =
    !before || !after
      ? "Choose a before and an after photo."
      : !label.trim()
        ? "Give the pair a label."
        : "Ready to add.";

  return (
    <>
      <Section
        title="Add a before and after"
        description="The only before/after work shown on the homepage and Results page — there are no stock samples behind it any more, so whatever you add here is what visitors see."
        footer={
          <>
            <p className="mr-auto text-[12px] text-muted-foreground">{missing}</p>
            <Button
              variant="primary"
              loading={busy}
              disabled={!before || !after || !label.trim()}
              onClick={add}
            >
              <Plus className="h-3.5 w-3.5" /> Add pair
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <DropSlot label="Before" value={before?.url} onFile={(f) => pick("before", f)} />
          <DropSlot label="After" value={after?.url} onFile={(f) => pick("after", f)} />
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <Field label="Label">
            <input
              className={inputCls}
              value={label}
              maxLength={80}
              placeholder="Paint correction"
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <Field label="Subtitle" hint="Optional">
            <input
              className={inputCls}
              value={detail}
              maxLength={80}
              placeholder="Black sedan hood"
              onChange={(e) => setDetail(e.target.value)}
            />
          </Field>
          <Field label="Package used" hint="Optional">
            <input
              className={inputCls}
              value={packageLabel}
              maxLength={40}
              placeholder="Diamond"
              onChange={(e) => setPackageLabel(e.target.value)}
            />
          </Field>
        </div>

        <div className="mt-4">
          <Field label="Description" hint="Optional. The paragraph under this pair on the Results page.">
            <textarea
              className={`${inputCls} min-h-[76px] resize-y`}
              value={description}
              maxLength={600}
              placeholder="Swirl-marked factory black brought back to a wet, mirror-deep gloss."
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
        </div>
      </Section>

      <Section
        title="On the site"
        description="Shown in this order on the homepage and the Results page."
        actions={pairs && pairs.length > 0 ? <Badge tone="success">{pairs.length} live</Badge> : undefined}
      >
        {pairs && pairs.length === 0 ? (
          <EmptyState
            icon={Images}
            title="No before and afters yet"
            body="Add your first pair above. Until there is one, the homepage section stays hidden."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {/* initial={false}: no entrance on first paint. Only a pair you
                add or remove animates. */}
            <AnimatePresence initial={false}>
              {(pairs ?? []).map((p) => (
                <motion.div
                  key={p.id}
                  layout
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  className="overflow-hidden rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] shadow-[var(--edge-light)]"
                >
                  <div className="grid grid-cols-2 gap-px bg-[var(--line-1)]">
                    {[p.beforeUrl, p.afterUrl].map((u, i) => (
                      <div key={i} className="relative aspect-[4/3] bg-[var(--fill-2)]">
                        {u ? (
                          <img src={u} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                            Photo missing
                          </div>
                        )}
                        <PhotoTag>{i === 0 ? "Before" : "After"}</PhotoTag>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-start gap-2 px-3.5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-foreground">{p.label}</p>
                      {(p.detail || p.packageLabel) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {p.detail && (
                            <span className="truncate text-[12px] text-muted-foreground">{p.detail}</span>
                          )}
                          {p.packageLabel && <Badge tone="accent">{p.packageLabel}</Badge>}
                        </div>
                      )}
                      {p.description && (
                        <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
                          {p.description}
                        </p>
                      )}
                    </div>
                    <IconButton
                      size="sm"
                      label={`Remove ${p.label}`}
                      className="hover:bg-destructive/10 hover:text-destructive"
                      onClick={async () => {
                        if (!confirm(`Remove "${p.label}" from the gallery?`)) return;
                        await removeGalleryPair({ data: { id: p.id } });
                        await reload();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </Section>
    </>
  );
}

/** "Before" / "After" tag laid over a photo. Theme-tinted, not black. */
function PhotoTag({ children }: { children: ReactNode }) {
  return (
    <span className="absolute left-2 top-2 rounded-full bg-[color-mix(in_srgb,var(--card)_82%,transparent)] px-2 py-0.5 text-[10.5px] font-medium text-foreground ring-1 ring-inset ring-[var(--line-1)]">
      {children}
    </span>
  );
}

function DropSlot({
  label,
  value,
  onFile,
}: {
  label: string;
  value?: string;
  onFile: (f: File | undefined) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const drop = useFileDrop((f) => onFile(f));
  return (
    <div>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        {...drop.bind}
        aria-label={value ? `Replace the ${label.toLowerCase()} photo` : `Choose the ${label.toLowerCase()} photo`}
        className={`group relative aspect-[4/3] w-full overflow-hidden rounded-[12px] border border-dashed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
          drop.dragging
            ? "border-primary/60 bg-primary/5"
            : value
              ? "border-transparent"
              : "border-[var(--line-3)] bg-[var(--fill-1)] hover:border-primary/40 hover:bg-[var(--fill-2)]"
        }`}
      >
        {value ? (
          <>
            <img src={value} alt="" className="h-full w-full object-cover" />
            <span className="absolute bottom-2 right-2 rounded-full bg-[color-mix(in_srgb,var(--card)_82%,transparent)] px-2 py-0.5 text-[10.5px] font-medium text-foreground ring-1 ring-inset ring-[var(--line-1)]">
              Replace
            </span>
          </>
        ) : (
          <span className="flex h-full flex-col items-center justify-center gap-1.5 px-2 text-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--card)] ring-1 ring-inset ring-[var(--line-2)] shadow-[var(--edge-light)]">
              <Upload className="h-3.5 w-3.5 text-muted-foreground" />
            </span>
            <span className="text-[12px] font-medium text-foreground">
              {drop.dragging ? "Drop to upload" : "Choose image"}
            </span>
            <span className="hidden text-[11px] text-muted-foreground sm:block">or drag one here</span>
          </span>
        )}
        <PhotoTag>{label}</PhotoTag>
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*,.heic,.heif"
        className="hidden"
        onChange={(e) => onFile(e.target.files?.[0])}
      />
    </div>
  );
}

// ========================= Hero background ==============================

/**
 * Swap the big photo behind the homepage headline.
 *
 * Downscaled to 1920px before upload — a phone photo is several megabytes and
 * the hero is embedded in the page as a data URL, so the raw file would make
 * the homepage enormous.
 */
function HeroImageCard({
  onOk,
  onError,
}: {
  onOk: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const h = await getHeroImage();
      setUrl(h.url);
      setVideoUrl(h.videoUrl);
    } catch {
      setUrl(null);
      setVideoUrl(null);
    }
  }, []);

  // Videos go to their own endpoint as a raw file — too big for base64.
  const sendVideo = async (file: File | null) => {
    setVideoBusy(true);
    try {
      const res = await fetch("/admin/media/hero-video", {
        method: file ? "POST" : "DELETE",
        headers: file ? { "content-type": file.type } : undefined,
        body: file ?? undefined,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Upload failed.");
      onOk(file ? "Hero video uploaded. It now plays instead of the photo." : "Back to the photo.");
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setVideoBusy(false);
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  const pick = async (file: File) => {
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Couldn't process that image.");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();

      const base64 = canvas.toDataURL("image/jpeg", 0.82).split(",")[1] ?? "";
      await setHeroImage({ data: { mime: "image/jpeg", base64 } });
      onOk("Hero image updated. Reload the homepage to see it.");
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  // A dropped file goes down the same path its button would have used: a
  // video to the raw-file endpoint, anything else to the photo downscaler.
  const drop = useFileDrop(
    (f) => (f.type.startsWith("video/") ? void sendVideo(f) : void pick(f)),
    busy || videoBusy,
  );
  const working = busy || videoBusy;

  return (
    <Section
      title="Homepage background"
      description="The photo or video behind the headline on your front page. A wide, dark shot works best — text sits on top of it. If you add a video, it plays instead of the photo."
      actions={
        <Badge tone={videoUrl || url ? "success" : "neutral"}>
          {videoUrl ? "Video" : url ? "Your photo" : "Bundled photo"}
        </Badge>
      }
    >
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={working}
        {...drop.bind}
        aria-label={url ? "Replace the homepage image" : "Upload a homepage image"}
        className={`group relative block aspect-[16/7] w-full overflow-hidden rounded-[12px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-progress ${
          drop.dragging
            ? "border-dashed border-primary/60 bg-primary/5"
            : "border-[var(--line-1)] bg-[var(--fill-1)] hover:border-[var(--line-3)]"
        }`}
      >
        {videoUrl ? (
          <video src={videoUrl} muted loop autoPlay playsInline className="h-full w-full object-cover" />
        ) : url ? (
          <img src={url} alt="Current homepage background" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full flex-col items-center justify-center gap-1.5 text-[12.5px] text-muted-foreground">
            <ImageIcon className="h-4 w-4" />
            Using the bundled photo
          </span>
        )}
        <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--card)_85%,transparent)] px-2.5 py-1 text-[11.5px] font-medium text-foreground ring-1 ring-inset ring-[var(--line-1)]">
          {working ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" /> Uploading…
            </>
          ) : drop.dragging ? (
            "Drop to upload"
          ) : (
            <>
              <Upload className="h-3 w-3" /> Drop a photo or video, or click
            </>
          )}
        </span>
      </button>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" loading={busy} onClick={() => input.current?.click()}>
          <Upload className="h-3.5 w-3.5" /> {url ? "Replace image" : "Upload image"}
        </Button>
        {url && (
          <Button
            size="sm"
            onClick={async () => {
              if (!confirm("Go back to the bundled photo?")) return;
              setBusy(true);
              try {
                await clearHeroImage();
                onOk("Reverted to the bundled photo.");
                await load();
              } finally {
                setBusy(false);
              }
            }}
          >
            Use the default
          </Button>
        )}
        <Button size="sm" loading={videoBusy} onClick={() => videoInput.current?.click()}>
          <Film className="h-3.5 w-3.5" /> {videoUrl ? "Replace video" : "Use a video"}
        </Button>
        {videoUrl && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (confirm("Remove the video and show the photo?")) void sendVideo(null);
            }}
          >
            Remove video
          </Button>
        )}
      </div>
      <p className="mt-2.5 text-[12px] text-muted-foreground">
        Video: MP4 or WebM, under 60 MB. It plays muted on a loop, so a short clip works best.
      </p>
      <input
        ref={videoInput}
        type="file"
        accept="video/mp4,video/webm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void sendVideo(f);
          e.target.value = "";
        }}
      />

      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void pick(f);
          e.target.value = "";
        }}
      />
    </Section>
  );
}

// ========================= Season reservations ==========================

type PromoDraft = {
  promoEnabled: boolean;
  promoPercent: number;
  promoSeasonStart: string;
  promoSeasonEnd: string;
  promoSeasonLabel: string;
  promoBarText: string;
  promoPopupText: string;
  seasonClosed: boolean;
  seasonReopenDate: string;
  seasonClosedMessage: string;
};

/** "2027-04-01" -> "Apr 1, 2027". Noon, so no timezone can tip it a day. */
function longDate(iso: string): string {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Next-season reservations: the banner, the popup and the discount. */
function PromoCard({ onOk, onError }: { onOk: (m: string) => void; onError: (m: string) => void }) {
  const [p, setP] = useState<PromoDraft | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAdminSettings()
      .then(({ settings: s }) =>
        setP({
          promoEnabled: s.promoEnabled,
          promoPercent: s.promoPercent,
          promoSeasonStart: s.promoSeasonStart,
          promoSeasonEnd: s.promoSeasonEnd,
          promoSeasonLabel: s.promoSeasonLabel,
          promoBarText: s.promoBarText,
          promoPopupText: s.promoPopupText,
          seasonClosed: s.seasonClosed,
          seasonReopenDate: s.seasonReopenDate,
          seasonClosedMessage: s.seasonClosedMessage,
        }),
      )
      .catch(() => undefined);
  }, []);

  // Small placeholder rather than Spinner: Spinner holds most of the screen
  // for a whole page, and this is one area of an already-loaded page.
  if (!p)
    return (
      <p className="flex items-center gap-2 py-6 text-[13px] text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading season settings…
      </p>
    );
  const set = <K extends keyof PromoDraft>(k: K, v: PromoDraft[K]) => setP({ ...p, [k]: v });

  const save = async () => {
    setBusy(true);
    try {
      await savePromo({ data: p });
      onOk("Season reservations saved. Reload the site to see it.");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section
        title="Closed for the season"
        description="Stop customers booking the rest of this season. Next-season reservations below stay open."
        actions={
          p.seasonClosed ? (
            <Badge tone="warning">
              {p.seasonReopenDate ? `Closed until ${longDate(p.seasonReopenDate)}` : "Closed"}
            </Badge>
          ) : (
            <Badge tone="success">Taking bookings</Badge>
          )
        }
      >
        <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-4">
          <Toggle
            checked={p.seasonClosed}
            onChange={(v) => set("seasonClosed", v)}
            label="Closed for the rest of this season"
            hint="Customers can't book or move appointments before the reopen date. Next-season reservations stay open, and you can still book anyone yourself."
          />
          <AnimatePresence initial={false}>
            {p.seasonClosed && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                className="mt-4 border-t border-[var(--line-1)] pt-4"
              >
                <FieldRow>
                  <Field label="Reopens on" hint="Bookings open again by themselves from this day.">
                    <input
                      className={inputCls}
                      type="date"
                      value={p.seasonReopenDate}
                      onChange={(e) => set("seasonReopenDate", e.target.value)}
                    />
                  </Field>
                  <Field label="Message on the booking form" hint="Optional.">
                    <input
                      className={inputCls}
                      value={p.seasonClosedMessage}
                      maxLength={300}
                      onChange={(e) => set("seasonClosedMessage", e.target.value)}
                    />
                  </Field>
                </FieldRow>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Section>

      <Section
        title="Next-season promotion"
        description="Customers can book dates in an upcoming season now, and get a discount automatically. While it's on, a banner runs across the top of the site and a one-time popup shows on the homepage. Regular bookings keep working as normal."
        actions={
          p.promoEnabled ? (
            <Badge tone="success">Live · {p.promoPercent}% off</Badge>
          ) : (
            <Badge tone="neutral">Off</Badge>
          )
        }
        footer={
          <>
            <p className="mr-auto text-[12px] text-muted-foreground">
              Saves the closure and the promotion together.
            </p>
            <Button variant="primary" loading={busy} onClick={save}>
              Save season reservations
            </Button>
          </>
        }
      >
        <div className="mb-2 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-4">
          <Toggle
            checked={p.promoEnabled}
            onChange={(v) => set("promoEnabled", v)}
            label="Promotion is live"
            hint="Turn off to hide the banner and popup and stop taking next-season bookings."
          />
        </div>

        <SettingsRow label="Discount" description="Taken off next-season bookings automatically.">
          <div className="relative max-w-[140px]">
            <input
              className={`${inputCls} tnum pr-8`}
              aria-label="Discount (%)"
              type="number"
              min={0}
              max={90}
              value={p.promoPercent}
              onChange={(e) => set("promoPercent", Number(e.target.value))}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">
              %
            </span>
          </div>
        </SettingsRow>
        <SettingsRow label="Season name" description='Shown on the site, e.g. "2027 season".'>
          <input
            className={inputCls}
            aria-label="Season name"
            value={p.promoSeasonLabel}
            maxLength={40}
            onChange={(e) => set("promoSeasonLabel", e.target.value)}
          />
        </SettingsRow>
        <SettingsRow label="Reservation window" description="The first and last day customers can reserve.">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Season opens">
              <input
                className={inputCls}
                type="date"
                value={p.promoSeasonStart}
                onChange={(e) => set("promoSeasonStart", e.target.value)}
              />
            </Field>
            <Field label="Season ends">
              <input
                className={inputCls}
                type="date"
                value={p.promoSeasonEnd}
                onChange={(e) => set("promoSeasonEnd", e.target.value)}
              />
            </Field>
          </div>
        </SettingsRow>
        <SettingsRow label="Top banner" description="{percent} and {season} fill in automatically.">
          <input
            className={inputCls}
            aria-label="Top banner"
            value={p.promoBarText}
            maxLength={160}
            onChange={(e) => set("promoBarText", e.target.value)}
          />
        </SettingsRow>
        <SettingsRow label="Popup message" description="{percent} and {season} fill in automatically.">
          <textarea
            className={`${inputCls} min-h-[88px] resize-y`}
            aria-label="Popup message"
            value={p.promoPopupText}
            maxLength={400}
            onChange={(e) => set("promoPopupText", e.target.value)}
          />
        </SettingsRow>
      </Section>
    </>
  );
}
