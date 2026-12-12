import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Building2,
  Info,
  Map,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Truck,
} from "lucide-react";

import { listAdminLocations, removeLocation, saveLocation } from "@/lib/api/operations.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import { TabBar } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  GlassCard,
  IconButton,
  PageHeader,
  SearchInput,
  Section,
  Select,
  Spinner,
  StatTile,
  SuccessNote,
  Th,
  Toggle,
  Toolbar,
  inputCls,
  money,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/locations")({
  ...adminRoute,
  loader: adminLoader(() => listAdminLocations()),
  component: Locations,
});

type Data = Awaited<ReturnType<typeof listAdminLocations>>;
type Loc = Data["locations"][number];

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `l-${Date.now()}-${Math.random().toString(16).slice(2)}`;

function blank(kind: "shop" | "zone", sortOrder: number, fallbackFee: number): Loc {
  return {
    id: uid(),
    name: "",
    kind,
    address: "",
    city: "",
    postalCode: "",
    travelFee: kind === "zone" ? fallbackFee : 0,
    radiusKm: 0,
    notes: undefined,
    active: true,
    sortOrder,
    createdAt: new Date().toISOString(),
    jobs: 0,
    revenue: 0,
  };
}

type Filter = "all" | "zone" | "shop";

/** The one line under a location's name: address for a shop, reach for a zone. */
function whereLabel(l: Loc): string {
  return l.kind === "shop"
    ? [l.address, l.city].filter(Boolean).join(", ") || "No address"
    : l.radiusKm > 0
      ? `${l.radiusKm} km radius`
      : l.city || "Service zone";
}

function Locations() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<Loc | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  // View-only list filters.
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const loadWith = useCallback(async (given?: Awaited<ReturnType<typeof listAdminLocations>>) => {
    try {
      setData((given ?? (await listAdminLocations())));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    }
  }, []);
  const load = useCallback(() => loadWith(), [loadWith]);

  usePreloaded(Route.useLoaderData(), loadWith);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 2600);
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return setError("Give it a name.");
    setSaving(true);
    setError(null);
    try {
      await saveLocation({
        data: {
          id: draft.id,
          name: draft.name.trim(),
          kind: draft.kind,
          address: draft.address.trim(),
          city: draft.city.trim(),
          postalCode: draft.postalCode.trim(),
          travelFee: Number(draft.travelFee) || 0,
          radiusKm: Number(draft.radiusKm) || 0,
          notes: draft.notes?.trim() || undefined,
          active: draft.active,
          sortOrder: draft.sortOrder,
        },
      });
      setDraft(null);
      flash(isNew ? "Location added." : "Saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const del = async (l: Loc) => {
    if (!confirm(`Delete ${l.name}? Jobs stay, but lose their location tag.`)) return;
    try {
      await removeLocation({ data: { id: l.id } });
      flash("Deleted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete it.");
    }
  };

  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading locations…" />;

  const shops = data.locations.filter((l) => l.kind === "shop");
  const zones = data.locations.filter((l) => l.kind === "zone");

  const openNew = (kind: "shop" | "zone", sortOrder: number) => {
    setDraft(blank(kind, sortOrder, data.defaultTravelFee));
    setIsNew(true);
  };
  const openEdit = (l: Loc) => {
    setDraft(l);
    setIsNew(false);
  };

  const q = query.trim().toLowerCase();
  const shown = data.locations.filter(
    (l) =>
      (filter === "all" || l.kind === filter) &&
      (!q || [l.name, l.address, l.city, l.postalCode].some((v) => v?.toLowerCase().includes(q))),
  );

  return (
    <>
      <PageHeader
        title="Locations"
        subtitle="Your shop or bays, and the mobile areas you cover. Zones can carry their own travel fee so a longer drive is priced for."
        actions={
          <>
            <Button onClick={() => openNew("shop", data.locations.length)}>
              <Building2 className="h-3.5 w-3.5" /> Add shop
            </Button>
            <Button variant="primary" onClick={() => openNew("zone", data.locations.length)}>
              <Plus className="h-4 w-4" /> Add zone
            </Button>
          </>
        }
      />

      <AnimatePresence>
        {ok && (
          <div className="mb-4">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>
      {error && !draft && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <StatTile
          index={0}
          label="Shops"
          value={shops.length}
          hint="fixed premises"
          icon={Building2}
        />
        <StatTile
          index={1}
          label="Service zones"
          value={zones.length}
          hint="mobile areas"
          icon={Map}
          accent
        />
        <StatTile
          index={2}
          label="Default travel fee"
          value={money(data.defaultTravelFee)}
          hint="used when no zone applies"
          icon={Truck}
        />
        <StatTile
          index={3}
          label="Untagged jobs"
          value={data.unassigned}
          hint="no location set"
          icon={MapPin}
        />
      </div>

      <div className="mt-4">
        {data.locations.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="No locations yet"
            body="Add a shop if you work from a unit, and a zone for each area you'll drive to. Zones let you charge more for the far ones."
            action={
              <Button variant="primary" onClick={() => openNew("zone", 0)}>
                <Plus className="h-4 w-4" /> Add a zone
              </Button>
            }
          />
        ) : (
          <>
            {/* isolate: TabBar's pill sits at -z-10 and needs a stacking context above the sheet. */}
            <Toolbar className="isolate">
              <TabBar
                layoutId="locations-filter"
                value={filter}
                onChange={setFilter}
                tabs={[
                  { value: "all", label: "All", count: data.locations.length },
                  { value: "zone", label: "Zones", count: zones.length },
                  { value: "shop", label: "Shops", count: shops.length },
                ]}
              />
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search locations…"
                className="w-full sm:ml-auto sm:w-64"
              />
            </Toolbar>

            <Section flush>
              {shown.length === 0 ? (
                <p className="px-6 py-12 text-center text-[13px] text-muted-foreground">
                  No locations match. Clear the search or pick another filter.
                </p>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr>
                          <Th className="pl-6">Location</Th>
                          <Th>Type</Th>
                          <Th className="text-right">Travel fee</Th>
                          <Th className="text-right">Jobs</Th>
                          <Th className="text-right">Revenue</Th>
                          <Th>Status</Th>
                          <Th className="pr-6 text-right">
                            <span className="sr-only">Actions</span>
                          </Th>
                        </tr>
                      </thead>
                      <tbody>
                        <AnimatePresence initial={false}>
                          {shown.map((l) => (
                            <motion.tr
                              key={l.id}
                              layout
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              onClick={() => openEdit(l)}
                              className="cursor-pointer border-b border-[var(--line-1)] transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                            >
                              <td className="max-w-0 py-3 pl-6 pr-4 align-middle">
                                <NameCell loc={l} onOpen={() => openEdit(l)} />
                              </td>
                              <td className="px-4 py-3 align-middle">
                                <Badge tone={l.kind === "zone" ? "accent" : "neutral"}>
                                  {l.kind === "zone" ? "Zone" : "Shop"}
                                </Badge>
                              </td>
                              <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[13px] text-foreground">
                                {l.kind === "zone" ? (
                                  money(l.travelFee)
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                              <td className="tnum px-4 py-3 text-right align-middle text-[13px] text-foreground">
                                {l.jobs}
                              </td>
                              <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[13px] font-semibold tracking-[-0.02em] text-foreground">
                                {money(l.revenue)}
                              </td>
                              <td className="px-4 py-3 align-middle">
                                <Badge tone={l.active ? "success" : "neutral"}>
                                  {l.active ? "Active" : "Paused"}
                                </Badge>
                              </td>
                              <td className="py-3 pl-4 pr-6 align-middle">
                                <RowActions
                                  name={l.name}
                                  onEdit={() => openEdit(l)}
                                  onDelete={() => del(l)}
                                />
                              </td>
                            </motion.tr>
                          ))}
                        </AnimatePresence>
                      </tbody>
                    </table>
                  </div>

                  {/* Phone rows */}
                  <ul className="md:hidden">
                    <AnimatePresence initial={false}>
                      {shown.map((l) => (
                        <motion.li
                          key={l.id}
                          layout
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          onClick={() => openEdit(l)}
                          className="cursor-pointer border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                        >
                          <div className="flex items-start gap-3">
                            <div className="min-w-0 flex-1">
                              <NameCell loc={l} onOpen={() => openEdit(l)} />
                            </div>
                            <RowActions
                              name={l.name}
                              onEdit={() => openEdit(l)}
                              onDelete={() => del(l)}
                            />
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-12 text-[12px] text-muted-foreground">
                            {!l.active && <Badge tone="neutral">Paused</Badge>}
                            {l.kind === "zone" && (
                              <span className="tnum">
                                Travel{" "}
                                <span className="font-semibold text-foreground">
                                  {money(l.travelFee)}
                                </span>
                              </span>
                            )}
                            <span className="tnum">
                              {l.jobs} job{l.jobs === 1 ? "" : "s"}
                            </span>
                            <span className="tnum font-semibold text-foreground">
                              {money(l.revenue)}
                            </span>
                          </div>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                </>
              )}
            </Section>
          </>
        )}
      </div>

      <GlassCard className="mt-4 flex flex-wrap items-center gap-4 p-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
          <Info className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-foreground">What customers see today</p>
          <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground">
            The booking form still offers the simple mobile-or-shop choice and charges the single
            default travel fee of {money(data.defaultTravelFee)}. Zones here are for your own
            planning and reporting — pointing the public form at them is a separate change, so say
            the word if you want that. Your advertised area is "{data.serviceArea}".
          </p>
        </div>
        <Link to="/admin/settings">
          <Button>
            <Settings2 className="h-3.5 w-3.5" /> Edit travel fee
          </Button>
        </Link>
      </GlassCard>

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={
          isNew ? `Add ${draft?.kind === "shop" ? "a shop" : "a zone"}` : `Edit ${draft?.name}`
        }
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={save}>
              {isNew ? (draft?.kind === "shop" ? "Add shop" : "Add zone") : "Save changes"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

            <FieldRow>
              <Field label="Name">
                <input
                  className={inputCls}
                  value={draft.name}
                  maxLength={80}
                  placeholder={draft.kind === "shop" ? "Main bay" : "West end"}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </Field>
              <Field label="Type">
                <Select
                  value={draft.kind}
                  onChange={(e) => setDraft({ ...draft, kind: e.target.value as Loc["kind"] })}
                >
                  <option value="zone">Service zone — you drive there</option>
                  <option value="shop">Shop / bay — they come to you</option>
                </Select>
              </Field>
            </FieldRow>

            {draft.kind === "shop" ? (
              <>
                <Field label="Address">
                  <input
                    className={inputCls}
                    value={draft.address}
                    maxLength={200}
                    onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  />
                </Field>
                <FieldRow>
                  <Field label="City">
                    <input
                      className={inputCls}
                      value={draft.city}
                      maxLength={80}
                      onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                    />
                  </Field>
                  <Field label="Postal code">
                    <input
                      className={inputCls}
                      value={draft.postalCode}
                      maxLength={20}
                      onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })}
                    />
                  </Field>
                </FieldRow>
              </>
            ) : (
              <>
                <FieldRow>
                  <Field label="Area / city" hint="Where this zone covers">
                    <input
                      className={inputCls}
                      value={draft.city}
                      maxLength={80}
                      onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                    />
                  </Field>
                  <Field label="Radius (km)" hint="0 if not relevant">
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      className={inputCls}
                      value={draft.radiusKm}
                      onChange={(e) => setDraft({ ...draft, radiusKm: Number(e.target.value) })}
                    />
                  </Field>
                </FieldRow>
                <Field
                  label="Travel fee for this zone"
                  hint={`The site-wide default is ${money(data.defaultTravelFee)}`}
                >
                  <input
                    type="number"
                    min={0}
                    step="1"
                    className={inputCls}
                    value={draft.travelFee}
                    onChange={(e) => setDraft({ ...draft, travelFee: Number(e.target.value) })}
                  />
                </Field>
              </>
            )}

            <Field label="Notes" hint="Optional">
              <textarea
                className={`${inputCls} min-h-[70px] resize-y`}
                value={draft.notes ?? ""}
                maxLength={1000}
                placeholder="Parking is tight — park on the street"
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </Field>

            <div className="rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] px-4 py-3.5">
              <Toggle
                checked={draft.active}
                onChange={(next) => setDraft({ ...draft, active: next })}
                label="In service"
                hint="Turn off for an area you've stopped covering."
              />
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}

/** Icon, name and the address/reach line; the name opens the editor by keyboard. */
function NameCell({ loc: l, onOpen }: { loc: Loc; onOpen: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
        {l.kind === "shop" ? <Building2 className="h-4 w-4" /> : <Navigation className="h-4 w-4" />}
      </span>
      <div className="min-w-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className={`block max-w-full truncate rounded-md text-left text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
            l.active ? "text-foreground" : "text-muted-foreground"
          }`}
        >
          {l.name}
        </button>
        <p className="truncate text-[12px] text-muted-foreground">{whereLabel(l)}</p>
        {l.notes && (
          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground/80">{l.notes}</p>
        )}
      </div>
    </div>
  );
}

function RowActions({
  name,
  onEdit,
  onDelete,
}: {
  name: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-end gap-0.5"
      onClick={(e) => e.stopPropagation()}
    >
      <IconButton label={`Edit ${name}`} size="sm" onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton
        label={`Delete ${name}`}
        size="sm"
        onClick={onDelete}
        className="hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}
