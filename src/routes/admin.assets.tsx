import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Boxes,
  Minus,
  Package,
  Pencil,
  Plus,
  ReceiptText,
  ShoppingCart,
  Trash2,
  Wrench,
} from "lucide-react";

import {
  adjustStock,
  listAdminAssets,
  removeAsset,
  restockAsset,
  saveAsset,
} from "@/lib/api/operations.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import { TabBar } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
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

export const Route = createFileRoute("/admin/assets")({
  ...adminRoute,
  loader: adminLoader(() => listAdminAssets()),
  component: Assets,
});

type Data = Awaited<ReturnType<typeof listAdminAssets>>;
type Asset = Data["assets"][number];

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `a-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const blank = (kind: "consumable" | "equipment"): Asset => ({
  id: uid(),
  name: "",
  kind,
  category: "",
  unit: kind === "equipment" ? "unit" : "bottle",
  unitCost: 0,
  quantity: kind === "equipment" ? 1 : 0,
  reorderLevel: 0,
  supplier: undefined,
  notes: undefined,
  active: true,
  createdAt: new Date().toISOString(),
  stockValue: 0,
  spentToDate: 0,
  low: false,
});

/** Category · supplier · spend, the line under an item's name. */
function metaLabel(a: Asset): string {
  const parts = [a.category, a.supplier].filter(Boolean).join(" · ") || "No category";
  return a.spentToDate > 0 ? `${parts} · ${money(a.spentToDate)} spent to date` : parts;
}

function Assets() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<Asset | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [buying, setBuying] = useState<Asset | null>(null);
  const [buy, setBuy] = useState({
    quantity: "1",
    unitCost: "0",
    vendor: "",
    date: new Date().toISOString().slice(0, 10),
  });
  const [tab, setTab] = useState<"consumable" | "equipment">("consumable");
  // View-only search over the current tab.
  const [query, setQuery] = useState("");

  const loadWith = useCallback(async (given?: Awaited<ReturnType<typeof listAdminAssets>>) => {
    try {
      setData((given ?? (await listAdminAssets())));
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
    if (!draft.name.trim()) return setError("Give the item a name.");
    setSaving(true);
    setError(null);
    try {
      await saveAsset({
        data: {
          id: draft.id,
          name: draft.name.trim(),
          kind: draft.kind,
          category: draft.category.trim(),
          unit: draft.unit.trim() || "each",
          unitCost: Number(draft.unitCost) || 0,
          quantity: Number(draft.quantity) || 0,
          reorderLevel: Number(draft.reorderLevel) || 0,
          supplier: draft.supplier?.trim() || undefined,
          notes: draft.notes?.trim() || undefined,
          active: draft.active,
        },
      });
      setDraft(null);
      flash(isNew ? "Item added." : "Item updated.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save it.");
    } finally {
      setSaving(false);
    }
  };

  const del = async (a: Asset) => {
    if (!confirm(`Delete ${a.name}? Past expenses for it are kept.`)) return;
    try {
      await removeAsset({ data: { id: a.id } });
      flash("Item deleted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete it.");
    }
  };

  const nudge = async (a: Asset, delta: number) => {
    try {
      await adjustStock({ data: { id: a.id, delta } });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not adjust stock.");
    }
  };

  const doBuy = async () => {
    if (!buying) return;
    const quantity = Number(buy.quantity);
    const unitCost = Number(buy.unitCost);
    if (!Number.isFinite(quantity) || quantity <= 0)
      return setError("Enter a quantity above zero.");
    setSaving(true);
    setError(null);
    try {
      const res = await restockAsset({
        data: {
          id: buying.id,
          quantity,
          unitCost,
          vendor: buy.vendor.trim() || undefined,
          date: buy.date,
        },
      });
      setBuying(null);
      flash(`Logged ${money(res.amount)} and added ${quantity} to stock.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the purchase.");
    } finally {
      setSaving(false);
    }
  };

  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading inventory…" />;

  const openNew = () => {
    setDraft(blank(tab));
    setIsNew(true);
  };
  const openEdit = (a: Asset) => {
    setDraft(a);
    setIsNew(false);
  };
  const openBuy = (a: Asset) => {
    setBuying(a);
    setBuy({
      quantity: "1",
      unitCost: String(a.unitCost || 0),
      vendor: a.supplier ?? "",
      date: new Date().toISOString().slice(0, 10),
    });
  };

  const q = query.trim().toLowerCase();
  const shown = data.assets.filter(
    (a) =>
      a.kind === tab &&
      (!q || [a.name, a.category, a.supplier].some((v) => v?.toLowerCase().includes(q))),
  );
  const ofKind = data.assets.filter((a) => a.kind === tab).length;
  const lowItems = data.assets.filter((a) => a.low);
  const isSupplies = tab === "consumable";
  const dialogOpen = !!draft || !!buying;

  return (
    <>
      <PageHeader
        title="Assets"
        subtitle="Equipment you own and consumables you buy. Recording a purchase here also writes it to the expense ledger, so Finance stays accurate without double entry."
        actions={
          <Button variant="primary" onClick={openNew}>
            <Plus className="h-4 w-4" /> Add {tab === "equipment" ? "equipment" : "supply"}
          </Button>
        }
      />

      <AnimatePresence>
        {ok && (
          <div className="mb-4">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>
      {error && !dialogOpen && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <StatTile
          index={0}
          label="Stock value"
          value={money(data.totals.stockValue)}
          hint="consumables on hand"
          icon={Boxes}
          accent
        />
        <StatTile
          index={1}
          label="Equipment"
          value={money(data.totals.equipmentValue)}
          hint={`${data.totals.equipmentCount} item${data.totals.equipmentCount === 1 ? "" : "s"}`}
          icon={Wrench}
        />
        <StatTile
          index={2}
          label="Supplies"
          value={data.totals.consumableCount}
          hint="tracked products"
          icon={Package}
        />
        <StatTile
          index={3}
          label="Low stock"
          value={data.totals.lowCount}
          hint={data.totals.lowCount ? "reorder soon" : "all good"}
          icon={AlertTriangle}
        />
      </div>

      {/* Running low: the one thing on this page that asks for action, so it
          gets its own strip with a Buy button per item rather than hiding in
          a row badge. */}
      {lowItems.length > 0 && (
        <div className="mt-4 rounded-[14px] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] p-4 ring-1 ring-inset ring-[color-mix(in_srgb,var(--warning)_24%,transparent)] sm:px-5">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--warning)_14%,transparent)] text-[var(--warning)]">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-foreground">
                {lowItems.length} {lowItems.length === 1 ? "supply is" : "supplies are"} running low
              </p>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                At or below the level you asked to be warned at. Buying more logs the cost on
                Finance.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {lowItems.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => openBuy(a)}
                    className="inline-flex h-8 items-center gap-2 rounded-full bg-[var(--card)] pl-3 pr-1 text-[12.5px] font-medium text-foreground shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-2)] transition-colors hover:ring-[var(--line-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    <span className="max-w-[160px] truncate">{a.name}</span>
                    <span className="tnum text-muted-foreground">
                      {a.quantity} {a.unit}
                    </span>
                    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--fill-2)] px-2 text-[11.5px]">
                      <ShoppingCart className="h-3 w-3" /> Buy
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-4">
        {/* isolate: TabBar's pill sits at -z-10 and needs a stacking context above the sheet. */}
        <Toolbar className="isolate">
          <TabBar
            layoutId="assets-kind"
            value={tab}
            onChange={setTab}
            tabs={[
              {
                value: "consumable",
                label: "Supplies",
                count: data.assets.filter((a) => a.kind === "consumable").length,
              },
              {
                value: "equipment",
                label: "Equipment",
                count: data.assets.filter((a) => a.kind === "equipment").length,
              },
            ]}
          />
          {ofKind > 0 && (
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={isSupplies ? "Search supplies…" : "Search equipment…"}
              className="w-full sm:ml-auto sm:w-64"
            />
          )}
        </Toolbar>

        {ofKind === 0 ? (
          <EmptyState
            icon={tab === "equipment" ? Wrench : Package}
            title={tab === "equipment" ? "No equipment yet" : "No supplies yet"}
            body={
              tab === "equipment"
                ? "Add your polisher, extractor, pressure washer — anything durable you paid for."
                : "Add the products you buy: soap, sealant, pads, towels. Track what they cost and what's left."
            }
            action={
              <Button variant="primary" onClick={openNew}>
                <Plus className="h-4 w-4" /> Add {tab === "equipment" ? "equipment" : "supply"}
              </Button>
            }
          />
        ) : (
          <Section flush>
            {shown.length === 0 ? (
              <p className="px-6 py-12 text-center text-[13px] text-muted-foreground">
                Nothing matches "{query}". Clear the search to see everything.
              </p>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <Th className="pl-6">Item</Th>
                        <Th className={isSupplies ? "text-center" : "text-right"}>
                          {isSupplies ? "On hand" : "Qty"}
                        </Th>
                        {isSupplies && <Th className="text-right">Warn at</Th>}
                        <Th className="text-right">Unit cost</Th>
                        <Th className="text-right">{isSupplies ? "Stock value" : "Value"}</Th>
                        <Th className="pr-6 text-right">
                          <span className="sr-only">Actions</span>
                        </Th>
                      </tr>
                    </thead>
                    <tbody>
                      <AnimatePresence initial={false}>
                        {shown.map((a) => (
                          <motion.tr
                            key={a.id}
                            layout
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => openEdit(a)}
                            className="cursor-pointer border-b border-[var(--line-1)] transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                          >
                            <td className="max-w-0 py-3 pl-6 pr-4 align-middle">
                              <ItemCell asset={a} onOpen={() => openEdit(a)} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 align-middle">
                              {isSupplies ? (
                                <div className="flex items-center justify-center gap-2">
                                  <Stepper asset={a} onNudge={(d) => nudge(a, d)} />
                                  {a.low && (
                                    <Badge tone="warning" variant="soft">
                                      Low
                                    </Badge>
                                  )}
                                </div>
                              ) : (
                                <p className="tnum text-right text-[13px] text-foreground">
                                  {a.quantity}{" "}
                                  <span className="text-muted-foreground">{a.unit}</span>
                                </p>
                              )}
                            </td>
                            {isSupplies && (
                              <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[12.5px] text-muted-foreground">
                                {a.reorderLevel > 0 ? `${a.reorderLevel} ${a.unit}` : "Off"}
                              </td>
                            )}
                            <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[13px] text-muted-foreground">
                              {money(a.unitCost)}
                            </td>
                            <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[13px] font-semibold tracking-[-0.02em] text-foreground">
                              {money(a.stockValue)}
                            </td>
                            <td className="py-3 pl-4 pr-6 align-middle">
                              <RowActions
                                name={a.name}
                                onBuy={() => openBuy(a)}
                                onEdit={() => openEdit(a)}
                                onDelete={() => del(a)}
                              />
                            </td>
                          </motion.tr>
                        ))}
                      </AnimatePresence>
                    </tbody>
                  </table>
                </div>

                {/* Phone rows: name first, then stock and value with the actions. */}
                <ul className="md:hidden">
                  <AnimatePresence initial={false}>
                    {shown.map((a) => (
                      <motion.li
                        key={a.id}
                        layout
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => openEdit(a)}
                        className="cursor-pointer border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                      >
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <ItemCell asset={a} onOpen={() => openEdit(a)} />
                          </div>
                          <p className="tnum shrink-0 pt-0.5 text-[13.5px] font-semibold tracking-[-0.02em] text-foreground">
                            {money(a.stockValue)}
                          </p>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 sm:pl-12">
                          {isSupplies ? (
                            <div className="flex items-center gap-2">
                              <Stepper asset={a} onNudge={(d) => nudge(a, d)} />
                              {a.low && (
                                <Badge tone="warning" variant="soft">
                                  Low
                                </Badge>
                              )}
                            </div>
                          ) : (
                            <p className="tnum text-[12.5px] text-muted-foreground">
                              {a.quantity} {a.unit} · {money(a.unitCost)} each
                            </p>
                          )}
                          <RowActions
                            name={a.name}
                            onBuy={() => openBuy(a)}
                            onEdit={() => openEdit(a)}
                            onDelete={() => del(a)}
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
      </div>

      {/* ---- Add / edit ---- */}
      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={
          isNew
            ? `Add ${draft?.kind === "equipment" ? "equipment" : "a supply"}`
            : `Edit ${draft?.name}`
        }
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={save}>
              {isNew ? "Add item" : "Save changes"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

            <Field label="Name">
              <input
                className={inputCls}
                value={draft.name}
                maxLength={80}
                placeholder={
                  draft.kind === "equipment" ? "Rupes LHR15 polisher" : "Ceramic sealant"
                }
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>

            <FieldRow>
              <Field label="Type">
                <Select
                  value={draft.kind}
                  onChange={(e) => setDraft({ ...draft, kind: e.target.value as Asset["kind"] })}
                >
                  <option value="consumable">Consumable — gets used up</option>
                  <option value="equipment">Equipment — durable</option>
                </Select>
              </Field>
              <Field label="Category" hint="Optional">
                <input
                  className={inputCls}
                  value={draft.category}
                  maxLength={60}
                  placeholder="Chemicals"
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                />
              </Field>
            </FieldRow>

            <FormDivider title="Stock and cost" />

            <FieldRow>
              <Field label="Quantity on hand">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={inputCls}
                  value={draft.quantity}
                  onChange={(e) => setDraft({ ...draft, quantity: Number(e.target.value) })}
                />
              </Field>
              <Field label="Unit" hint="bottle, pad, litre…">
                <input
                  className={inputCls}
                  value={draft.unit}
                  maxLength={20}
                  onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field label="Cost per unit">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={inputCls}
                  value={draft.unitCost}
                  onChange={(e) => setDraft({ ...draft, unitCost: Number(e.target.value) })}
                />
              </Field>
              {draft.kind === "consumable" && (
                <Field label="Warn me at" hint="0 turns the warning off">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className={inputCls}
                    value={draft.reorderLevel}
                    onChange={(e) => setDraft({ ...draft, reorderLevel: Number(e.target.value) })}
                  />
                </Field>
              )}
            </FieldRow>

            <FormDivider title="Where it comes from" />

            <Field label="Supplier" hint="Optional">
              <input
                className={inputCls}
                value={draft.supplier ?? ""}
                maxLength={80}
                onChange={(e) => setDraft({ ...draft, supplier: e.target.value })}
              />
            </Field>

            <Field label="Notes" hint="Optional">
              <textarea
                className={`${inputCls} min-h-[70px] resize-y`}
                value={draft.notes ?? ""}
                maxLength={1000}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </Field>

            <div className="rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] px-4 py-3.5">
              <Toggle
                checked={draft.active}
                onChange={(next) => setDraft({ ...draft, active: next })}
                label="In use"
                hint="Retired items stay in reports but drop off this list."
              />
            </div>
          </>
        )}
      </EditorModal>

      {/* ---- Buy more ---- */}
      <EditorModal
        open={!!buying}
        onClose={() => setBuying(null)}
        title={`Buy more ${buying?.name ?? ""}`}
        footer={
          <>
            <Button onClick={() => setBuying(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={doBuy}>
              Record purchase
            </Button>
          </>
        }
      >
        {buying && (
          <>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

            <div className="flex items-start gap-3 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-4 py-3">
              <ReceiptText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                This adds stock <em className="not-italic text-foreground">and</em> logs the cost as{" "}
                <span className="font-semibold text-foreground">
                  {buying.kind === "equipment" ? "an equipment purchase" : "cost of goods"}
                </span>{" "}
                on the Finance page.
              </p>
            </div>

            <FieldRow>
              <Field label="Quantity">
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  className={inputCls}
                  value={buy.quantity}
                  onChange={(e) => setBuy({ ...buy, quantity: e.target.value })}
                />
              </Field>
              <Field label="Cost per unit">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={inputCls}
                  value={buy.unitCost}
                  onChange={(e) => setBuy({ ...buy, unitCost: e.target.value })}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field label="Date">
                <input
                  type="date"
                  className={inputCls}
                  value={buy.date}
                  onChange={(e) => setBuy({ ...buy, date: e.target.value })}
                />
              </Field>
              <Field label="Supplier" hint="Optional">
                <input
                  className={inputCls}
                  value={buy.vendor}
                  maxLength={80}
                  onChange={(e) => setBuy({ ...buy, vendor: e.target.value })}
                />
              </Field>
            </FieldRow>

            {/* The figure that will land in the ledger, set apart so it's
                checked before pressing Record. */}
            <div className="flex items-baseline justify-between gap-3 rounded-[12px] bg-[var(--fill-2)] px-4 py-3 ring-1 ring-inset ring-[var(--line-1)]">
              <span className="text-[12.5px] font-medium text-muted-foreground">Total to log</span>
              <span className="tnum text-[20px] font-semibold tracking-[-0.03em] text-foreground">
                {money(
                  Math.round((Number(buy.quantity) || 0) * (Number(buy.unitCost) || 0) * 100) / 100,
                )}
              </span>
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}

/** Icon, name, meta line and status; the name is the keyboard way into the editor. */
function ItemCell({ asset: a, onOpen }: { asset: Asset; onOpen: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
        {a.kind === "equipment" ? <Wrench className="h-4 w-4" /> : <Package className="h-4 w-4" />}
      </span>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            className={`min-w-0 truncate rounded-md text-left text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
              a.active ? "text-foreground" : "text-muted-foreground"
            }`}
          >
            {a.name}
          </button>
          {!a.active && <Badge tone="neutral">Retired</Badge>}
        </div>
        <p className="truncate text-[12px] text-muted-foreground">{metaLabel(a)}</p>
      </div>
    </div>
  );
}

/** − quantity + for a consumable. Each press is one adjustStock call, as before. */
function Stepper({ asset: a, onNudge }: { asset: Asset; onNudge: (delta: number) => void }) {
  return (
    <div
      className="inline-flex items-center rounded-full bg-[var(--card)] p-0.5 shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-2)]"
      onClick={(e) => e.stopPropagation()}
    >
      <IconButton label={`Use one ${a.name}`} size="sm" onClick={() => onNudge(-1)}>
        <Minus className="h-3.5 w-3.5" />
      </IconButton>
      <span className="tnum min-w-[64px] px-1 text-center text-[13px] font-semibold text-foreground">
        {a.quantity}
        <span className="ml-1 text-[11px] font-normal text-muted-foreground">{a.unit}</span>
      </span>
      <IconButton label={`Add one ${a.name}`} size="sm" onClick={() => onNudge(1)}>
        <Plus className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

/**
 * Buy, edit, delete. Delete used to appear only on hover, which left it
 * unreachable on a phone; it's always shown now, quietly.
 */
function RowActions({
  name,
  onBuy,
  onEdit,
  onDelete,
}: {
  name: string;
  onBuy: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-end gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <Button size="sm" onClick={onBuy}>
        <ShoppingCart className="h-3.5 w-3.5" /> Buy
      </Button>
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

/** A quiet sub-heading between groups of fields in the dialog. */
function FormDivider({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-3 pt-1">
      <p className="shrink-0 text-[12.5px] font-semibold text-foreground">{title}</p>
      <span className="h-px flex-1 bg-[var(--line-1)]" />
    </div>
  );
}
