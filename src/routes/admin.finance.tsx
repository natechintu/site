import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Boxes,
  Download,
  Info,
  Landmark,
  Plus,
  Trash2,
  Wrench,
} from "lucide-react";

import { getFinance, listAdminExpenses, removeExpense, saveExpense } from "@/lib/api/finance.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import { TabBar } from "@/components/admin/TabBar";
import {
  ChartFrame,
  ChartTooltip,
  LegendDot,
  labelVisibility,
  niceScale,
  tooltipAnchor,
} from "@/components/admin/RevenueChart";
import { Card, CardEmpty, DashHeader, HeadLink, Kpi, Muted } from "@/components/admin/dash";
import { jobColor } from "@/components/admin/calendar/model";
import {
  Badge,
  Button,
  Delta,
  ErrorNote,
  Field,
  IconButton,
  Select,
  Spinner,
  SuccessNote,
  inputCls,
  money,
  prettyDate,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, freshValue, useSkipFirst } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/finance")({
  ...adminRoute,
  loader: adminLoader(() =>
    Promise.all([getFinance({ data: { months: 12, unit: "month" } }), listAdminExpenses({ data: {} })]),
  ),
  component: Finance,
});

type Finance = Awaited<ReturnType<typeof getFinance>>;
type Expenses = Awaited<ReturnType<typeof listAdminExpenses>>;

const TYPE_LABEL: Record<string, string> = {
  cogs: "Cost of goods",
  operating: "Operating",
  equipment: "Equipment",
};

// One colour per expense type, used by the chart, the category bars and the
// ledger chips alike, so "amber means supplies" holds across the whole page.
const TYPE_DOT: Record<string, string> = {
  cogs: "bg-[var(--viz-amber)]",
  operating: "bg-[var(--viz-sky)]",
  equipment: "bg-[var(--viz-grey)]",
};

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Today as a local calendar date, for finding the bucket we're currently in. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Percent change, or null when there is no baseline to compare against. */
function change(now: number, before: number): number | null {
  return before !== 0 ? ((now - before) / Math.abs(before)) * 100 : null;
}

type Draft = {
  id?: string;
  date: string;
  description: string;
  category: string;
  vendor: string;
  type: "cogs" | "operating" | "equipment";
  amount: number;
  quantity: string;
  unitCost: string;
  assetId: string;
  paymentMethod: string;
  notes: string;
  restock: boolean;
};

function blankDraft(categories: string[]): Draft {
  return {
    date: todayISO(),
    description: "",
    category: categories[0] ?? "Other",
    vendor: "",
    type: "cogs",
    amount: 0,
    quantity: "",
    unitCost: "",
    assetId: "",
    paymentMethod: "",
    notes: "",
    restock: false,
  };
}

function Finance() {
  const pre = Route.useLoaderData();
  const [fin, setFin] = useState<Finance | null>(() => freshValue(pre)?.[0] ?? null);
  const [exp, setExp] = useState<Expenses | null>(() => freshValue(pre)?.[1] ?? null);
  const skipFirst = useSkipFirst(pre);
  const [months, setMonths] = useState(12);
  const [unit, setUnit] = useState<"week" | "month">("month");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [f, e] = await Promise.all([
        getFinance({ data: { months, unit } }),
        listAdminExpenses({ data: {} }),
      ]);
      setFin(f);
      setExp(e);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    }
  }, [months, unit]);

  useEffect(() => {
    // The first run is covered by the route loader when its data is fresh.
    if (skipFirst()) return;
    void load();
  }, [load]);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 2600);
  };

  // Amount is derived whenever both quantity and unit cost are filled in, so
  // a per-unit purchase can't be entered inconsistently with its total.
  const derivedAmount = useMemo(() => {
    if (!draft) return null;
    const q = Number(draft.quantity);
    const u = Number(draft.unitCost);
    if (!draft.quantity || !draft.unitCost || !Number.isFinite(q) || !Number.isFinite(u)) return null;
    return Math.round(q * u * 100) / 100;
  }, [draft]);

  const save = async () => {
    if (!draft) return;
    const amount = derivedAmount ?? Number(draft.amount);
    if (!draft.description.trim()) return setError("Give the expense a description.");
    if (!Number.isFinite(amount) || amount <= 0) return setError("Enter an amount above zero.");

    setSaving(true);
    setError(null);
    try {
      await saveExpense({
        data: {
          id: draft.id,
          date: draft.date,
          description: draft.description.trim(),
          category: draft.category,
          vendor: draft.vendor.trim() || undefined,
          type: draft.type,
          amount,
          quantity: draft.quantity ? Number(draft.quantity) : undefined,
          unitCost: draft.unitCost ? Number(draft.unitCost) : undefined,
          assetId: draft.assetId || undefined,
          paymentMethod: draft.paymentMethod.trim() || undefined,
          notes: draft.notes.trim() || undefined,
          restock: draft.restock && !!draft.assetId,
        },
      });
      setDraft(null);
      flash("Expense recorded.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save it.");
    } finally {
      setSaving(false);
    }
  };

  const del = async (id: string) => {
    if (!confirm("Delete this expense? The P&L will change.")) return;
    try {
      await removeExpense({ data: { id } });
      flash("Expense deleted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete it.");
    }
  };

  const exportCsv = () => {
    if (!exp) return;
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [
      ["Date", "Description", "Category", "Type", "Vendor", "Amount"],
      ...exp.expenses.map((e) => [e.date, e.description, e.category, e.type, e.vendor ?? "", e.amount]),
    ];
    const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `expenses-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (error && !fin) return <ErrorNote>{error}</ErrorNote>;
  if (!fin || !exp) return <Spinner label="Building the P&L…" />;

  const t = fin.totals;
  const peak = Math.max(1, ...fin.months.map((m) => Math.max(m.revenue, m.cogs + m.operating + m.equipment)));
  const span = `last ${months} ${unit === "week" ? "weeks" : "months"}`;
  const periodWord = unit === "week" ? "week" : "month";

  // The bucket we're in now and the one before it, read straight off the
  // chart's own buckets. The headline tiles are totals for the whole window,
  // which has nothing to compare against, so the only honest delta on this
  // page is this period so far against the previous one — and it's labelled
  // as exactly that, beside the chart it comes from.
  const today = localToday();
  const curIdx = fin.months.findIndex((m) => m.start <= today && today <= m.end);
  const cur = curIdx > 0 ? fin.months[curIdx] : null;
  const prev = curIdx > 0 ? fin.months[curIdx - 1] : null;
  const spendOf = (m: Finance["months"][number]) => m.cogs + m.operating + m.equipment;

  return (
    <>
      <DashHeader
        eyebrow={`Profit and loss, ${span}`}
        title="Finance"
        actions={
          <>
            <TabBar
              layoutId="fin-unit"
              size="sm"
              value={unit}
              onChange={(u) => {
                setUnit(u);
                // A sensible span for each: a quarter of weeks, or a year.
                setMonths(u === "week" ? 12 : 12);
              }}
              tabs={[
                { value: "week" as const, label: "Weekly" },
                { value: "month" as const, label: "Monthly" },
              ]}
            />
            <Select
              compact
              className="shrink-0"
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
              aria-label="How far back to look"
            >
              {(unit === "week" ? [4, 8, 12, 26] : [3, 6, 12, 24]).map((n) => (
                <option key={n} value={n}>
                  Last {n} {unit === "week" ? "weeks" : "months"}
                </option>
              ))}
            </Select>
            <div className="ml-auto flex items-center gap-2 sm:ml-0">
              <Button size="sm" onClick={exportCsv} aria-label="Export expenses as CSV">
                <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Export CSV</span>
              </Button>
              <Button size="sm" variant="primary" onClick={() => setDraft(blankDraft(exp.categories))}>
                <Plus className="h-3.5 w-3.5" /> Add expense
              </Button>
            </div>
          </>
        }
      />

      <AnimatePresence>
        {ok && (
          <div className="mb-3">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>
      {error && (
        <div className="mb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      {fin.outside.count > 0 && (
        <div className="mb-3 flex items-start gap-2.5 rounded-[12px] border border-[var(--line-2)] bg-[var(--card)] px-4 py-2.5 text-[12.5px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {fin.outside.count} expense{fin.outside.count === 1 ? "" : "s"} totalling{" "}
            <span className="tnum font-medium text-foreground">{money(fin.outside.amount)}</span> fall
            outside this period and aren't counted. Widen the range to include them.
          </span>
        </div>
      )}

      {/* Row 1: the P&L in four figures, all for the same window as the chart. */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi
          label="Revenue"
          value={money(t.revenue)}
          foot={`${t.jobs} jobs · ${money(t.avgTicket)} average`}
          bars={fin.months.map((m) => m.revenue)}
        />
        <Kpi
          label="Gross profit"
          value={money(t.grossProfit)}
          tone={t.grossProfit < 0 ? "text-destructive" : undefined}
          foot={t.grossMargin === null ? "No revenue yet" : `${t.grossMargin}% margin after supplies`}
          bars={fin.months.map((m) => m.revenue - m.cogs)}
        />
        <Kpi
          label="Net profit"
          value={money(t.netProfit)}
          tone={t.netProfit < 0 ? "text-destructive" : undefined}
          foot={t.netMargin === null ? "No revenue yet" : `${t.netMargin}% margin after running costs`}
          bars={fin.months.map((m) => m.net)}
        />
        <Kpi
          label="Total spend"
          value={money(t.totalSpend)}
          foot={`${t.expenseCount} expense${t.expenseCount === 1 ? "" : "s"} logged`}
          bars={fin.months.map(spendOf)}
        />
      </div>

      {/* Row 2: revenue against spend, and how revenue becomes profit. */}
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={<>Revenue vs spend <Muted>per {periodWord}</Muted></>}>
          {cur && prev && (
            <dl className="grid grid-cols-3 divide-x divide-[var(--line-1)] border-b border-[var(--line-1)]">
              <PeriodFigure label={`${cur.label} revenue`} value={cur.revenue} delta={change(cur.revenue, prev.revenue)} />
              <PeriodFigure
                label="Spend"
                value={spendOf(cur)}
                delta={change(spendOf(cur), spendOf(prev))}
                goodWhen="down"
              />
              <PeriodFigure label="Net" value={cur.net} delta={change(cur.net, prev.net)} />
            </dl>
          )}
          <div className="px-4 pb-4 pt-4">
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <LegendDot className="bg-primary" label="Revenue" />
              <LegendDot className={TYPE_DOT.cogs} label="Supplies" />
              <LegendDot className={TYPE_DOT.operating} label="Running costs" />
              <LegendDot className={TYPE_DOT.equipment} label="Equipment" />
              {cur && prev && (
                <span className="ml-auto hidden text-[12px] text-muted-foreground sm:inline">
                  Figures above: {unit === "week" ? `week of ${cur.label}` : cur.label} so far vs{" "}
                  {unit === "week" ? `week of ${prev.label}` : prev.label}
                </span>
              )}
            </div>
            <PnlChart rows={fin.months} peak={peak} unit={unit} />
          </div>
        </Card>

        <Card title="Where the money goes">
          {t.revenue === 0 && t.totalSpend === 0 ? (
            <CardEmpty title="Nothing to show yet" body="Complete a job or log an expense and this fills in." />
          ) : (
            <div className="flex flex-1 flex-col px-4 py-2">
              <Waterfall label="Revenue" amount={t.revenue} total={Math.max(t.revenue, 1)} tone="revenue" />
              <Waterfall label="Supplies" sign="−" amount={t.cogs} total={Math.max(t.revenue, 1)} tone="cogs" />
              <Waterfall
                label="Gross profit"
                sign="="
                amount={t.grossProfit}
                total={Math.max(t.revenue, 1)}
                tone="gross"
                emphasis
                note={t.grossMargin === null ? undefined : `${t.grossMargin}%`}
              />
              <Waterfall label="Running costs" sign="−" amount={t.operating} total={Math.max(t.revenue, 1)} tone="operating" />
              <Waterfall
                label="Net profit"
                sign="="
                amount={t.netProfit}
                total={Math.max(t.revenue, 1)}
                tone="net"
                emphasis
                note={t.netMargin === null ? undefined : `${t.netMargin}%`}
              />
              {t.equipment > 0 && (
                <div className="border-t border-dashed border-[var(--line-2)]">
                  <Waterfall
                    label="Equipment, kept separate"
                    amount={t.equipment}
                    total={Math.max(t.revenue, 1)}
                    tone="equipment"
                  />
                </div>
              )}
              <p className="mt-auto pb-2 pt-3 text-[12px] leading-relaxed text-muted-foreground">
                Equipment stays out of net profit, so one big purchase doesn't sink a month.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Row 3: where it goes, what earns, what you hold. */}
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Card title={<>Spend by category <Muted>{money(t.totalSpend)}</Muted></>}>
          {fin.byCategory.length === 0 ? (
            <CardEmpty title="No expenses yet" body="Log what you spend and this shows where the money goes." />
          ) : (
            <div className="flex flex-1 flex-col">
              <ul className="space-y-3 px-4 py-4">
                {fin.byCategory.map((c) => (
                  <li key={c.category}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${TYPE_DOT[c.type] ?? TYPE_DOT.equipment}`} />
                        <span className="truncate text-foreground">{c.category}</span>
                      </span>
                      <span className="tnum shrink-0 text-muted-foreground">
                        <span className="font-medium text-foreground">{money(c.amount)}</span> · {c.share}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--fill-2)]">
                      <div
                        className={`h-full rounded-full ${TYPE_DOT[c.type] ?? TYPE_DOT.equipment}`}
                        style={{ width: `${Math.min(100, c.share)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              {fin.topVendors.length > 0 && (
                <div className="mt-auto border-t border-[var(--line-1)] px-4 pb-3 pt-3">
                  <p className="text-[12px] text-muted-foreground">Top suppliers</p>
                  <ul className="mt-1.5">
                    {fin.topVendors.map((v) => (
                      <li key={v.vendor} className="flex items-baseline justify-between gap-3 py-1 text-[13px]">
                        <span className="truncate text-foreground">{v.vendor}</span>
                        <span className="tnum shrink-0 font-medium text-foreground">{money(v.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card title="Profit by package" action={<HeadLink to="/admin/services">Packages</HeadLink>}>
          {fin.byService.length === 0 ? (
            <CardEmpty title="No completed jobs yet" body="Finished jobs show here with what each package earns." />
          ) : (
            <div className="flex flex-1 flex-col">
              <ul className="divide-y divide-[var(--line-1)]">
                {fin.byService.map((s) => (
                  <li key={s.title} className="flex items-center gap-3 px-4 py-3">
                    <span
                      aria-hidden
                      className="h-8 w-[3px] shrink-0 rounded-full"
                      style={{ background: jobColor({ serviceId: "", serviceTitle: s.title }) }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-foreground">{s.title}</p>
                      <p className="tnum truncate text-[12px] text-muted-foreground">
                        {s.jobs} job{s.jobs === 1 ? "" : "s"} · {money(s.avgTicket)} avg
                        {s.materialCost > 0 && ` · ${money(s.estCost)} cost`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tnum text-[13.5px] font-medium text-foreground">{money(s.revenue)}</p>
                      {s.materialCost > 0 && (
                        <p className="tnum text-[12px] text-[var(--success)]">
                          {money(s.estProfit)}
                          {s.estMargin !== null && ` · ${s.estMargin}%`}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-auto flex items-start gap-1.5 border-t border-[var(--line-1)] px-4 py-3 text-[12px] leading-relaxed text-muted-foreground">
                <Info className="mt-[2px] h-3 w-3 shrink-0" />
                {fin.hasMaterialCosts
                  ? "Profit is estimated from the product cost set on each package, not from logged expenses."
                  : "Set a product cost on each package in Services to see profit per package."}
              </p>
            </div>
          )}
        </Card>

        <Card title="Cash and stock" action={<HeadLink to="/admin/assets">Inventory</HeadLink>}>
          <div className="flex flex-1 flex-col">
            <ul className="divide-y divide-[var(--line-1)]">
              <CashRow icon={Landmark} label="Outstanding" sub="Owed on jobs not yet paid" value={money(t.outstanding)} />
              <CashRow icon={Boxes} label="Stock value" sub="Consumables on the shelf, at cost" value={money(t.stockValue)} />
              <CashRow icon={Wrench} label="Equipment" sub={`Bought in the ${span}`} value={money(t.equipment)} />
            </ul>
            {fin.lowStock.length > 0 && (
              <div className="mt-auto border-t border-[var(--line-1)] px-4 py-3">
                <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--warning)]">
                  <AlertTriangle className="h-3.5 w-3.5" /> Running low
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {fin.lowStock.map((a) => (
                    <Badge key={a.id} tone="warning" variant="soft">
                      {a.name}
                      <span className="tnum opacity-75">
                        {a.quantity} {a.unit}
                      </span>
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Row 4: the ledger. */}
      <Card
        className="mt-3"
        title={
          <>
            Expenses <Muted>{exp.expenses.length} · {money(exp.total)}</Muted>
          </>
        }
        action={
          <Button size="sm" onClick={() => setDraft(blankDraft(exp.categories))}>
            <Plus className="h-3.5 w-3.5" /> Add
          </Button>
        }
      >
        {exp.expenses.length === 0 ? (
          <CardEmpty
            title="Nothing logged yet"
            body="Add what you spend on chemicals, pads, fuel and insurance and the profit figures become real."
          />
        ) : (
          <>
            {/* Desktop and tablet: a dense table. */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] text-[13.5px]">
                <thead>
                  <tr className="border-b border-[var(--line-1)] bg-[var(--fill-1)] text-left text-[12.5px] text-muted-foreground">
                    <th className="w-[120px] px-4 py-2 font-normal">Date</th>
                    <th className="px-4 py-2 font-normal">Description</th>
                    <th className="px-4 py-2 font-normal">Category</th>
                    <th className="px-4 py-2 font-normal">Type</th>
                    <th className="px-4 py-2 text-right font-normal">Amount</th>
                    <th className="w-12 px-2 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence initial={false}>
                    {exp.expenses.map((e) => (
                      <motion.tr
                        key={e.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="border-b border-[var(--line-1)] last:border-0 hover:bg-[var(--fill-1)]"
                      >
                        <td className="tnum whitespace-nowrap px-4 py-2.5 text-muted-foreground">{prettyDate(e.date)}</td>
                        <td className="max-w-[320px] px-4 py-2.5">
                          <p className="truncate font-medium text-foreground">{e.description}</p>
                          {(e.vendor || e.assetName) && (
                            <p className="truncate text-[12px] text-muted-foreground">
                              {[e.vendor, e.assetName].filter(Boolean).join(" · ")}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{e.category}</td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[6px] bg-[var(--fill-2)] px-1.5 py-0.5 text-[12px] font-medium text-foreground">
                            <span className={`h-1.5 w-1.5 rounded-full ${TYPE_DOT[e.type] ?? TYPE_DOT.equipment}`} />
                            {TYPE_LABEL[e.type] ?? e.type}
                          </span>
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-2.5 text-right font-medium text-foreground">
                          {money(e.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <IconButton
                            size="sm"
                            label={`Delete ${e.description}`}
                            onClick={() => del(e.id)}
                            className="hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </td>
                      </motion.tr>
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>

            {/* Phones: one row per expense, amount on the right. */}
            <ul className="divide-y divide-[var(--line-1)] sm:hidden">
              <AnimatePresence initial={false}>
                {exp.expenses.map((e) => (
                  <motion.li
                    key={e.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center gap-3 py-3 pl-4 pr-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium text-foreground">{e.description}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-muted-foreground">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TYPE_DOT[e.type] ?? TYPE_DOT.equipment}`} />
                        {prettyDate(e.date)} · {e.category}
                        {e.assetName && ` · ${e.assetName}`}
                      </p>
                    </div>
                    <span className="tnum shrink-0 text-[14px] font-medium text-foreground">{money(e.amount)}</span>
                    <IconButton label={`Delete ${e.description}`} onClick={() => del(e.id)}>
                      <Trash2 className="h-4 w-4" />
                    </IconButton>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </>
        )}
      </Card>

      {/* ---- Add / edit expense ---- */}
      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Edit expense" : "Add an expense"}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={save}>
              Save expense
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <Field label="Description">
              <input
                className={inputCls}
                value={draft.description}
                maxLength={200}
                placeholder="Ceramic sealant, 5L"
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>

            <FieldRow>
              <Field label="Date">
                <input
                  type="date"
                  className={inputCls}
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </Field>
              <Field label="Amount" hint={derivedAmount !== null ? "Calculated from qty × unit cost" : undefined}>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={`${inputCls} tnum disabled:opacity-60`}
                  value={derivedAmount !== null ? derivedAmount : (draft.amount || "")}
                  disabled={derivedAmount !== null}
                  onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field label="Category">
                <Select
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                >
                  {exp.categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Counts as"
                hint={
                  draft.type === "cogs"
                    ? "Subtracted to get gross profit"
                    : draft.type === "operating"
                      ? "Subtracted after gross, to get net"
                      : "Kept out of net profit"
                }
              >
                <Select
                  value={draft.type}
                  onChange={(e) => setDraft({ ...draft, type: e.target.value as Draft["type"] })}
                >
                  <option value="cogs">Cost of goods (supplies used on jobs)</option>
                  <option value="operating">Operating cost (running the business)</option>
                  <option value="equipment">Equipment (durable purchase)</option>
                </Select>
              </Field>
            </FieldRow>

            <FieldRow>
              <Field label="Quantity" hint="Optional">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={`${inputCls} tnum`}
                  value={draft.quantity}
                  onChange={(e) => setDraft({ ...draft, quantity: e.target.value })}
                />
              </Field>
              <Field label="Unit cost" hint="Optional">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={`${inputCls} tnum`}
                  value={draft.unitCost}
                  onChange={(e) => setDraft({ ...draft, unitCost: e.target.value })}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field label="Supplier" hint="Optional">
                <input
                  className={inputCls}
                  value={draft.vendor}
                  maxLength={80}
                  onChange={(e) => setDraft({ ...draft, vendor: e.target.value })}
                />
              </Field>
              <Field label="Paid with" hint="Optional">
                <input
                  className={inputCls}
                  value={draft.paymentMethod}
                  maxLength={40}
                  placeholder="Card, cash, e-transfer"
                  onChange={(e) => setDraft({ ...draft, paymentMethod: e.target.value })}
                />
              </Field>
            </FieldRow>

            {exp.assets.length > 0 && (
              <Field label="Link to an inventory item" hint="Optional — lets you add the stock at the same time">
                <Select
                  value={draft.assetId}
                  onChange={(e) => setDraft({ ...draft, assetId: e.target.value })}
                >
                  <option value="">Not linked</option>
                  {exp.assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.kind})
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            {draft.assetId && (
              <label className="flex cursor-pointer items-start gap-3 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3.5 py-3 transition-colors hover:bg-[var(--panel)]">
                <input
                  type="checkbox"
                  checked={draft.restock}
                  onChange={(e) => setDraft({ ...draft, restock: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                />
                <span className="text-[13px] font-medium text-foreground">
                  Add {draft.quantity || "0"} to stock
                  <span className="mt-0.5 block text-[12px] font-normal text-muted-foreground">
                    Raises the item's quantity by the amount above.
                  </span>
                </span>
              </label>
            )}
          </>
        )}
      </EditorModal>
    </>
  );
}

/** One figure in the "this period so far" strip along the top of the chart card. */
function PeriodFigure({
  label,
  value,
  delta,
  goodWhen = "up",
}: {
  label: string;
  value: number;
  delta: number | null;
  goodWhen?: "up" | "down";
}) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="truncate text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="tnum text-[16px] font-medium tracking-[-0.02em] text-foreground sm:text-[18px]">
          {money(value)}
        </span>
        {delta !== null && <Delta value={delta} goodWhen={goodWhen} />}
      </dd>
    </div>
  );
}

/**
 * Revenue beside stacked spend for each period. Spend stacks COGS at the
 * base, then operating, then equipment, so the colour that matters most for
 * gross profit sits on the baseline where it's easiest to compare.
 *
 * Same frame (axis, gridlines, tooltip) as the Dashboard's RevenueChart, so
 * every chart in the admin reads the same way.
 */
function PnlChart({
  rows,
  peak,
  unit,
}: {
  rows: Finance["months"];
  peak: number;
  unit: "week" | "month";
}) {
  const [hover, setHover] = useState<number | null>(null);
  const height = 248;
  const plot = height - 22;
  const { max, ticks } = niceScale(peak);

  const active = hover !== null ? rows[hover] : null;
  const anchor = hover !== null ? tooltipAnchor(hover, rows.length) : null;
  const activeTop = active
    ? Math.max(active.revenue, active.cogs + active.operating + active.equipment) / max
    : 0;

  return (
    <ChartFrame ticks={ticks} max={max} height={height}>
      <AnimatePresence>
        {active && anchor && (
          <ChartTooltip
            key="tip"
            title={`${unit === "week" ? `Week of ${active.label}` : active.label} · ${active.jobs} job${active.jobs === 1 ? "" : "s"}`}
            left={anchor.left}
            x={anchor.x}
            bottom={22 + activeTop * plot + 10}
            rows={[
              { dot: "bg-primary", label: "Revenue", value: money(active.revenue) },
              { dot: TYPE_DOT.cogs, label: "COGS", value: money(active.cogs) },
              { dot: TYPE_DOT.operating, label: "Operating", value: money(active.operating) },
              ...(active.equipment > 0
                ? [{ dot: TYPE_DOT.equipment, label: "Equipment", value: money(active.equipment) }]
                : []),
              {
                label: "Net",
                value: money(active.net),
                strong: true,
                tone: active.net >= 0 ? "text-[var(--success)]" : "text-destructive",
              },
            ]}
          />
        )}
      </AnimatePresence>

      {/* items-stretch so each column gets the container's full height —
          with items-end the columns size to content and every bar
          collapses to a sliver. */}
      <div className="relative flex h-full items-stretch">
        {rows.map((m, i) => {
          const spend = m.cogs + m.operating + m.equipment;
          const dim = hover !== null && hover !== i;
          return (
            <div
              key={m.key}
              className="relative flex flex-1 flex-col items-center"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <div
                className={`pointer-events-none absolute inset-x-[6%] top-0 rounded-[6px] bg-[var(--fill-1)] transition-opacity duration-150 ${
                  hover === i ? "opacity-100" : "opacity-0"
                }`}
                style={{ height: plot }}
              />
              <div
                className="relative flex w-full items-end justify-center gap-[3px] px-[14%]"
                style={{ height: plot, opacity: dim ? 0.45 : 1 }}
              >
                <div
                  className={`w-full max-w-[22px] rounded-t-[4px] transition-[height] duration-500 ease-out ${
                    m.revenue > 0 ? "bg-primary" : "bg-[var(--fill-3)]"
                  }`}
                  style={{ height: `${(m.revenue / max) * 100}%`, minHeight: 2 }}
                />
                {/* Spend: segments stack from the bottom (flex-col-reverse). */}
                <div
                  className={`flex w-full max-w-[22px] flex-col-reverse overflow-hidden rounded-t-[4px] transition-[height] duration-500 ease-out ${
                    spend > 0 ? "" : "bg-[var(--fill-3)]"
                  }`}
                  style={{ height: `${(spend / max) * 100}%`, minHeight: 2 }}
                >
                  {spend > 0 && (
                    <>
                      <div className={TYPE_DOT.cogs} style={{ height: `${(m.cogs / spend) * 100}%` }} />
                      <div className={TYPE_DOT.operating} style={{ height: `${(m.operating / spend) * 100}%` }} />
                      <div className={TYPE_DOT.equipment} style={{ height: `${(m.equipment / spend) * 100}%` }} />
                    </>
                  )}
                </div>
              </div>
              <span
                className={`mt-auto whitespace-nowrap text-[10.5px] leading-none transition-colors ${
                  hover === i ? "text-foreground" : "text-muted-foreground"
                } ${labelVisibility(i, rows.length)}`}
              >
                {m.label}
              </span>
            </div>
          );
        })}
      </div>
    </ChartFrame>
  );
}

function Waterfall({
  label,
  sign,
  amount,
  total,
  tone,
  emphasis = false,
  note,
}: {
  label: string;
  /** "−" or "=" before the label, so the statement reads as arithmetic. */
  sign?: string;
  amount: number;
  total: number;
  tone: string;
  emphasis?: boolean;
  /** Small figure beside the amount, e.g. the margin. */
  note?: string;
}) {
  const tones: Record<string, string> = {
    revenue: "bg-primary",
    cogs: "bg-[var(--viz-amber)]",
    gross: "bg-[var(--viz-green)]",
    operating: "bg-[var(--viz-sky)]",
    net: "bg-[var(--viz-green)]",
    equipment: "bg-[var(--viz-grey)]",
  };
  const width = Math.min(100, Math.abs(amount / total) * 100);
  const negative = amount < 0;

  return (
    <div className={`py-2.5 ${emphasis ? "border-t border-[var(--line-1)]" : ""}`}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span
          className={`flex items-baseline gap-1.5 text-[13px] ${
            emphasis ? "font-semibold text-foreground" : "text-muted-foreground"
          }`}
        >
          {/* Always rendered, so labels line up whether or not they carry a sign. */}
          <span className="tnum w-3 shrink-0 text-muted-foreground">{sign ?? ""}</span>
          {label}
        </span>
        <span className="flex items-baseline gap-2">
          {note && <span className="tnum text-[11.5px] text-muted-foreground">{note}</span>}
          <span
            className={`tnum text-[13px] ${emphasis ? "font-semibold" : "font-medium"} ${
              negative ? "text-destructive" : "text-foreground"
            }`}
          >
            {money(amount)}
          </span>
        </span>
      </div>
      <div className={`overflow-hidden rounded-full bg-[var(--fill-2)] ${emphasis ? "h-2" : "h-1.5"}`}>
        <div
          className={`h-full rounded-full transition-[width] duration-500 ease-out ${
            negative ? "bg-destructive" : tones[tone]
          }`}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

function CashRow({
  icon: Icon,
  label,
  sub,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  sub: string;
  value: string;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--fill-2)] text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-foreground">{label}</p>
        <p className="truncate text-[12px] text-muted-foreground">{sub}</p>
      </div>
      <span className="tnum shrink-0 text-[15px] font-medium tracking-[-0.02em] text-foreground">{value}</span>
    </li>
  );
}
