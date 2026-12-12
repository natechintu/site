import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarClock, Clock, Loader2, Package, Pencil, Plus, Trash2 } from "lucide-react";

import { listCatalog } from "@/lib/api/admin.functions";
import { usePreloaded, type Preloaded } from "./preload";

export type Catalog = Awaited<ReturnType<typeof listCatalog>>;
import { EditorModal, FieldRow } from "./EditorModal";
import {
  Button,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  PageHeader,
  Section,
  SuccessNote,
  Th,
  Toggle,
  ToggleChip,
  hours,
  inputCls,
  money,
} from "./ui";

// One editor drives both /admin/services and /admin/addons — they're the
// same shape (title, blurb, price, duration, active) with different labels
// and a different save/delete pair.
//
// Layout (2026-12 redesign): the editor owns the page header, because the
// primary "New …" action lives there and opens this component's dialog.
// Items are a dense table on desktop and stacked rows on phones, so price,
// next-season price, duration and live/hidden read without opening anything.

export type CatalogItem = {
  id: string;
  title: string;
  detail: string;
  price: number;
  durationMinutes: number;
  active: boolean;
  sortOrder: number;
  /** Services only — pills on the booking form and homepage card. */
  features?: string[];
  description?: string;
  /** Services only — product cost per job, for the margin view on Finance. */
  materialCost?: number;
  /** Services only — price from the scheduled change date; null = no change. */
  nextPrice?: number | null;
};

type Props = {
  kind: "service" | "addon";
  /** Page title and subtitle; the add button is placed in this header. */
  header: { title: string; subtitle: string };
  labels: {
    titleField: string;
    detailField: string;
    detailHint: string;
    addButton: string;
    emptyTitle: string;
    emptyBody: string;
  };
  onSave: (item: CatalogItem) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  /** The catalog from the route loader, when it has it. */
  preloaded?: Preloaded<Catalog>;
};

const blank = (sortOrder: number): CatalogItem => ({
  id: "",
  title: "",
  detail: "",
  price: 0,
  durationMinutes: 60,
  active: true,
  sortOrder,
  features: [],
  description: "",
  materialCost: 0,
});

/** URL/id-safe slug generated from the title for brand-new items. */
function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/** "1.5 hr", or a plain note for add-ons that don't extend the job. */
function durationLabel(minutes: number): string {
  return minutes > 0 ? hours(minutes) : "No extra time";
}

/** A next-season price worth showing: set, and different from today's. */
function hasNextPrice(item: CatalogItem): item is CatalogItem & { nextPrice: number } {
  return item.nextPrice != null && item.nextPrice !== item.price;
}

export function CatalogEditor({ kind, header, labels, onSave, onDelete, preloaded }: Props) {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState<CatalogItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async (given?: Catalog) => {
    try {
      const res = given ?? (await listCatalog());
      const source = kind === "service" ? res.services : res.addOns;
      setItems(
        source.map((s) =>
          "title" in s
            ? {
                id: s.id,
                title: s.title,
                detail: s.subtitle,
                price: s.priceValue,
                durationMinutes: s.durationMinutes,
                active: s.active,
                sortOrder: s.sortOrder,
                features: "features" in s ? (s.features ?? []) : [],
                description: "description" in s ? (s.description ?? "") : "",
                materialCost: "materialCost" in s ? (s.materialCost ?? 0) : 0,
                nextPrice: "nextPrice" in s ? (s.nextPrice ?? null) : null,
              }
            : {
                id: s.id,
                title: s.name,
                detail: s.detail,
                price: s.price,
                durationMinutes: s.durationMinutes,
                active: s.active,
                sortOrder: s.sortOrder,
              },
        ),
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
    }
  };

  // The route's loader hands over the catalog when it has it fresh, so the
  // list is there on the first paint (see preload.tsx).
  usePreloaded(preloaded, load);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const id = draft.id || slugify(draft.title);
      if (!id) throw new Error("Give it a name first.");
      if (isNew && items?.some((i) => i.id === id)) {
        throw new Error("Something with that name already exists.");
      }
      await onSave({ ...draft, id });
      setDraft(null);
      setSaved("Saved — the booking form is updated.");
      setTimeout(() => setSaved(null), 3500);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (item: CatalogItem) => {
    setError(null);
    try {
      await onSave({ ...item, active: !item.active });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update.");
    }
  };

  const remove = async (item: CatalogItem) => {
    if (
      !confirm(
        `Delete "${item.title}"? Existing bookings keep their saved price — this only removes it from the booking form.`,
      )
    )
      return;
    setError(null);
    try {
      await onDelete(item.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete.");
    }
  };

  const openNew = () => {
    setDraft(blank(items?.length ?? 0));
    setIsNew(true);
  };
  const openEdit = (item: CatalogItem) => {
    setDraft(item);
    setIsNew(false);
  };

  const isService = kind === "service";
  const noun = isService ? "package" : "add-on";
  const liveCount = items?.filter((i) => i.active).length ?? 0;
  const hiddenCount = (items?.length ?? 0) - liveCount;

  return (
    <>
      <PageHeader
        title={header.title}
        subtitle={header.subtitle}
        actions={
          <Button variant="primary" onClick={openNew}>
            <Plus className="h-4 w-4" /> {labels.addButton}
          </Button>
        }
      />

      {/* The dialog has its own copy of the error; this one covers toggles
          and deletes, which happen with no dialog open. */}
      <AnimatePresence>
        {error && !draft && (
          <div className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
        {saved && (
          <div className="mb-4">
            <SuccessNote>{saved}</SuccessNote>
          </div>
        )}
      </AnimatePresence>

      {items && items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={labels.emptyTitle}
          body={labels.emptyBody}
          action={
            <Button variant="primary" onClick={openNew}>
              <Plus className="h-4 w-4" /> {labels.addButton}
            </Button>
          }
        />
      ) : !items && error ? null : (
        <Section
          flush
          title={isService ? "Packages" : "All add-ons"}
          description={
            items
              ? `${liveCount} live${hiddenCount ? `, ${hiddenCount} hidden` : ""} · click a ${noun} to edit it`
              : undefined
          }
        >
          {!items ? (
            // Loading inside the card rather than a full-page spinner, so the
            // header and the sections below don't jump when the list lands.
            <div className="flex min-h-[220px] items-center justify-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : (
            <>
              {/* Desktop: a dense table. */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <Th className="pl-6">{isService ? "Package" : "Add-on"}</Th>
                      <Th className="text-right">Price</Th>
                      {isService && <Th className="text-right">Next season</Th>}
                      <Th className="text-right">{isService ? "Duration" : "Adds"}</Th>
                      <Th>Status</Th>
                      <Th className="pr-6 text-right">
                        <span className="sr-only">Actions</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    <AnimatePresence initial={false}>
                      {items.map((item) => (
                        <motion.tr
                          key={item.id}
                          layout
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          onClick={() => openEdit(item)}
                          className="cursor-pointer border-b border-[var(--line-1)] transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                        >
                          <td className="max-w-0 py-3 pl-6 pr-4 align-middle">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEdit(item);
                              }}
                              className="block w-full min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-md"
                            >
                              <span
                                className={`block truncate text-[13.5px] font-semibold ${
                                  item.active ? "text-foreground" : "text-muted-foreground"
                                }`}
                              >
                                {item.title}
                              </span>
                              <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                                {item.detail || "No description"}
                              </span>
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right align-middle">
                            <span className="tnum text-[14px] font-semibold tracking-[-0.03em] text-foreground">
                              {kind === "addon" ? "+" : ""}
                              {money(item.price)}
                            </span>
                          </td>
                          {isService && (
                            <td className="whitespace-nowrap px-4 py-3 text-right align-middle">
                              {hasNextPrice(item) ? (
                                <span className="tnum text-[13px] font-medium text-foreground">
                                  {money(item.nextPrice)}
                                  <span
                                    className={`ml-1.5 text-[11.5px] ${
                                      item.nextPrice > item.price
                                        ? "text-muted-foreground"
                                        : "text-[var(--success)]"
                                    }`}
                                  >
                                    {item.nextPrice > item.price ? "+" : "−"}
                                    {money(Math.abs(item.nextPrice - item.price))}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-[12.5px] text-muted-foreground">
                                  No change
                                </span>
                              )}
                            </td>
                          )}
                          <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[13px] text-muted-foreground">
                            {durationLabel(item.durationMinutes)}
                          </td>
                          <td className="px-4 py-3 align-middle">
                            <ToggleChip on={item.active} onChange={() => toggleActive(item)} />
                          </td>
                          <td className="py-3 pl-4 pr-6 align-middle">
                            <RowActions
                              title={item.title}
                              onEdit={() => openEdit(item)}
                              onDelete={() => remove(item)}
                            />
                          </td>
                        </motion.tr>
                      ))}
                    </AnimatePresence>
                  </tbody>
                </table>
              </div>

              {/* Phones: one stacked row per item, facts on a second line. */}
              <ul className="md:hidden">
                <AnimatePresence initial={false}>
                  {items.map((item) => (
                    <motion.li
                      key={item.id}
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => openEdit(item)}
                      className="flex cursor-pointer items-start gap-3 border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-[13.5px] font-semibold ${
                            item.active ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                          {item.detail || "No description"}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                          <span className="tnum text-[14px] font-semibold tracking-[-0.03em] text-foreground">
                            {kind === "addon" ? "+" : ""}
                            {money(item.price)}
                          </span>
                          {hasNextPrice(item) && (
                            <span className="tnum inline-flex items-center gap-1">
                              <CalendarClock className="h-3 w-3" />
                              {money(item.nextPrice)} next season
                            </span>
                          )}
                          <span className="tnum inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {durationLabel(item.durationMinutes)}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <ToggleChip on={item.active} onChange={() => toggleActive(item)} />
                        <RowActions
                          title={item.title}
                          onEdit={() => openEdit(item)}
                          onDelete={() => remove(item)}
                        />
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </>
          )}
        </Section>
      )}

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        width={isService ? "lg" : "md"}
        title={isNew ? labels.addButton : `Edit ${draft?.title ?? ""}`}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={save}>
              {isNew ? `Add ${noun}` : "Save changes"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

            <FormGroup title="Basics">
              <FieldRow>
                <Field label={labels.titleField}>
                  <input
                    className={inputCls}
                    value={draft.title}
                    maxLength={60}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  />
                </Field>
                <Field label={labels.detailField} hint={labels.detailHint}>
                  <input
                    className={inputCls}
                    value={draft.detail}
                    maxLength={120}
                    onChange={(e) => setDraft({ ...draft, detail: e.target.value })}
                  />
                </Field>
              </FieldRow>
            </FormGroup>

            <FormGroup
              title={isService ? "Price and time" : "Price and time added"}
              description={
                isService ? undefined : "Added on top of whichever package the customer picks."
              }
            >
              <FieldRow>
                <Field label="Price ($)">
                  <input
                    className={inputCls}
                    type="number"
                    min={0}
                    value={draft.price}
                    onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Minutes" hint="Blocks this much calendar time.">
                  <input
                    className={inputCls}
                    type="number"
                    min={kind === "service" ? 15 : 0}
                    step={15}
                    value={draft.durationMinutes}
                    onChange={(e) =>
                      setDraft({ ...draft, durationMinutes: Number(e.target.value) })
                    }
                  />
                </Field>
              </FieldRow>
              {kind === "service" && (
                <FieldRow>
                  <Field
                    label="Next season price ($)"
                    hint="Takes over on the date set under Next season prices. Leave blank to keep the current price."
                  >
                    <input
                      className={inputCls}
                      type="number"
                      min={0}
                      step="1"
                      value={draft.nextPrice ?? ""}
                      placeholder="No change"
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          nextPrice: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                  <Field
                    label="Product cost per job ($)"
                    hint="Roughly what the chemicals and pads cost you. Drives the margin estimate on Finance — leave at 0 to skip it."
                  >
                    <input
                      className={inputCls}
                      type="number"
                      min={0}
                      step="0.01"
                      value={draft.materialCost ?? 0}
                      onChange={(e) => setDraft({ ...draft, materialCost: Number(e.target.value) })}
                    />
                  </Field>
                </FieldRow>
              )}
            </FormGroup>

            {kind === "service" && (
              <FormGroup title="On the website">
                <Field
                  label="Description"
                  hint="Shown on the homepage card and under the name when booking."
                >
                  <textarea
                    className={`${inputCls} min-h-[80px] resize-y`}
                    value={draft.description ?? ""}
                    maxLength={600}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  />
                </Field>
                <Field label="Feature pills" hint="One per line. Shown as small pills.">
                  <textarea
                    className={`${inputCls} min-h-[90px] resize-y`}
                    value={(draft.features ?? []).join("\n")}
                    placeholder={"Foam pre-soak\nTwo-bucket hand wash"}
                    onChange={(e) => setDraft({ ...draft, features: e.target.value.split("\n") })}
                  />
                </Field>
              </FormGroup>
            )}

            <div className="rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] px-4 py-3.5">
              <Toggle
                checked={draft.active}
                onChange={(next) => setDraft({ ...draft, active: next })}
                label="Offer this on the booking form"
                hint={`Hidden ${noun}s stay here and on past bookings, but customers can't pick them.`}
              />
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}

/**
 * A titled group of fields inside the dialog. The dialog stacks its children
 * with space-y-4; this adds a heading and a hairline so a long form reads as
 * three or four short ones.
 */
function FormGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-4 border-t border-[var(--line-1)] pt-4 first:border-0 first:pt-0">
      <div>
        <p className="text-[13px] font-semibold text-foreground">{title}</p>
        {description && <p className="mt-0.5 text-[12px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** Edit / delete icons at the end of a row. Clicks don't reach the row. */
function RowActions({
  title,
  onEdit,
  onDelete,
}: {
  title: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
      <IconButton label={`Edit ${title}`} size="sm" onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton
        label={`Delete ${title}`}
        size="sm"
        onClick={onDelete}
        className="hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}
