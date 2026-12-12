import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, Receipt } from "lucide-react";

import { getSales } from "@/lib/api/admin.functions";
import { TabBar } from "@/components/admin/TabBar";
import { ChartModeToggle, RevenueChart, type ChartMode } from "@/components/admin/RevenueChart";
import { jobColor } from "@/components/admin/calendar/model";
import { Avatar, Button, ErrorNote, Spinner, Th, Td, money, prettyDate } from "@/components/admin/ui";
import { Card, CardEmpty, DashHeader, FootStat, HeadLink, Kpi, Muted } from "@/components/admin/dash";
import { adminLoader, adminRoute, freshValue, useSkipFirst } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/sales")({
  ...adminRoute,
  loader: adminLoader(() => getSales({ data: { months: 12 } })),
  component: Sales,
});

type Data = Awaited<ReturnType<typeof getSales>>;

// --------------------------------------------------------------------------
// Sales (rebuilt 2026-12 on the dashboard grid, see docs/admin-design.md).
//
//   four KPI cards (this month vs last)
//   revenue chart (2/3)            | booked ahead, next 8 weeks (1/3)
//   packages | add-ons | top customers      (same months as the chart)
//   recent sales
//
// Revenue counts completed jobs only. Confirmed work is pipeline, shown on
// its own so the headline can't be inflated by bookings that may cancel.
// --------------------------------------------------------------------------

// Values are strings because TabBar keys are strings.
const RANGES = [
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "24", label: "24 months" },
] as const;

function change(now: number, before: number): number | null {
  if (before <= 0) return null;
  return ((now - before) / before) * 100;
}

function Sales() {
  const pre = Route.useLoaderData();
  const [data, setData] = useState<Data | null>(() => freshValue(pre));
  const [error, setError] = useState<string | null>(null);
  const skipFirst = useSkipFirst(pre);
  const [months, setMonths] = useState(12);
  const [chartMode, setChartMode] = useState<ChartMode>("bars");

  useEffect(() => {
    if (skipFirst()) return;
    let cancelled = false;
    setData(null);
    getSales({ data: { months } })
      .then((r) => !cancelled && setData(r))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Couldn't load sales."));
    return () => {
      cancelled = true;
    };
  }, [months]);

  // The header stays put while a new range loads.
  const header = (
    <DashHeader
      eyebrow={`Completed jobs, last ${months} months`}
      title="Sales"
      actions={
        <>
          <TabBar
            layoutId="sales-range"
            size="sm"
            value={String(months) as (typeof RANGES)[number]["value"]}
            onChange={(v) => setMonths(Number(v))}
            tabs={RANGES.map((r) => ({ value: r.value, label: r.label }))}
          />
          {data && (
            <Button size="sm" onClick={() => exportCsv(data)}>
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
            </Button>
          )}
        </>
      }
    />
  );

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data)
    return (
      <>
        {header}
        <Spinner label="Adding up sales…" />
      </>
    );

  const { totals } = data;
  const ms = data.months;
  const cur = ms[ms.length - 1];
  const prev = ms[ms.length - 2] ?? { revenue: 0, jobs: 0, tips: 0 };
  const avg = (m: { revenue: number; jobs: number }) => (m.jobs ? m.revenue / m.jobs : 0);
  const windowRevenue = ms.reduce((s, m) => s + m.revenue, 0);

  return (
    <>
      {header}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <Kpi
          label="Revenue this month"
          value={money(cur.revenue)}
          delta={change(cur.revenue, prev.revenue)}
          foot="vs last month"
          bars={ms.map((m) => m.revenue)}
        />
        <Kpi
          label="Jobs this month"
          value={String(cur.jobs)}
          delta={change(cur.jobs, prev.jobs)}
          foot="vs last month"
          bars={ms.map((m) => m.jobs)}
        />
        <Kpi
          label="Average job"
          value={cur.jobs ? money(Math.round(avg(cur))) : "—"}
          delta={cur.jobs && prev.jobs ? change(avg(cur), avg(prev)) : null}
          foot="vs last month"
          bars={ms.map(avg)}
        />
        <Kpi
          label="Tips"
          value={money(totals.windowTips)}
          foot={`last ${months} months`}
          bars={ms.map((m) => m.tips)}
        />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={
            <>
              Revenue <Muted>per month</Muted>
            </>
          }
          action={<ChartModeToggle mode={chartMode} onChange={setChartMode} />}
        >
          <dl className="grid grid-cols-3 divide-x divide-[var(--line-1)] border-b border-[var(--line-1)]">
            <Figure label={`${months} months`} value={money(windowRevenue)} />
            <Figure label="Jobs" value={String(totals.windowJobs)} />
            <Figure label="All-time" value={money(totals.revenue)} />
          </dl>
          <div className="px-4 pb-4 pt-5">
            <RevenueChart
              mode={chartMode}
              showBooked={false}
              height={232}
              data={ms.map((m) => ({ key: m.key, label: m.label, revenue: m.revenue, tips: m.tips, jobs: m.jobs }))}
            />
          </div>
        </Card>

        <AheadCard data={data} />
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <PackagesCard data={data} />
        <AddOnsCard data={data} />
        <CustomersCard data={data} />
      </div>

      <RecentCard data={data} />
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="truncate text-[12px] text-muted-foreground">{label}</dt>
      <dd className="tnum mt-0.5 truncate text-[17px] font-medium tracking-[-0.02em] text-foreground">{value}</dd>
    </div>
  );
}

// ------------------------------ Booked ahead -------------------------------

function AheadCard({ data }: { data: Data }) {
  const weeks = data.pipelineWeeks;
  const max = Math.max(...weeks, 1);
  const { totals } = data;
  return (
    <Card title="Booked ahead" action={<HeadLink to="/admin/calendar">Calendar</HeadLink>}>
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div>
          <p className="tnum text-[26px] font-medium leading-none tracking-[-0.03em] text-foreground">
            {money(totals.pipeline)}
          </p>
          <p className="mt-1.5 text-[12.5px] text-muted-foreground">
            {totals.pipelineJobs} confirmed job{totals.pipelineJobs === 1 ? "" : "s"}, not done yet
          </p>
        </div>

        {/* Next eight weeks. items-stretch on the row, items-end inside (CLAUDE.md #23). */}
        <div className="flex h-[120px] items-stretch gap-1.5" aria-label="Booked value, next eight weeks">
          {weeks.map((v, i) => (
            <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <div className="flex w-full flex-1 items-end overflow-hidden rounded-[5px] bg-[var(--fill-2)]">
                <div
                  className={`w-full rounded-[5px] transition-[height] duration-500 ${
                    i === 0 ? "bg-foreground" : "bg-[var(--viz-sky)]"
                  }`}
                  style={{ height: `${(v / max) * 100}%` }}
                  title={money(v)}
                />
              </div>
              <span className="text-[10.5px] text-muted-foreground">{i === 0 ? "Now" : `+${i}w`}</span>
            </div>
          ))}
        </div>

        <dl className="mt-auto grid grid-cols-3 divide-x divide-[var(--line-1)] border-t border-[var(--line-1)] pt-4 text-center">
          <FootStat label="Unpaid" value={money(totals.outstanding)} />
          <FootStat label="Cancelled" value={String(totals.cancelled)} />
          <FootStat label="Discounts" value={money(totals.discounts)} />
        </dl>
      </div>
    </Card>
  );
}

// -------------------------------- Packages ---------------------------------

function PackagesCard({ data }: { data: Data }) {
  const rows = data.byService;
  const total = rows.reduce((n, r) => n + r.revenue, 0);
  return (
    <Card title="By package" action={<HeadLink to="/admin/services">Packages</HeadLink>}>
      {rows.length === 0 ? (
        <CardEmpty title="No sales in this range" body="Completed jobs show up here by package." />
      ) : (
        <>
          {/* One stacked bar for the whole mix, then the rows that make it up. */}
          <div className="px-4 pt-4">
            <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-[var(--fill-2)]">
              {rows.map((r) => (
                <span
                  key={r.serviceId}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                  style={{ width: `${(r.revenue / Math.max(total, 1)) * 100}%`, background: jobColor({ serviceId: r.serviceId, serviceTitle: r.title }) }}
                />
              ))}
            </div>
          </div>
          <ul className="flex-1 px-1.5 py-2">
            {rows.map((r) => (
              <li key={r.serviceId} className="flex items-center gap-3 rounded-[8px] px-2.5 py-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: jobColor({ serviceId: r.serviceId, serviceTitle: r.title }) }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-foreground">{r.title}</p>
                  <p className="tnum text-[11.5px] text-muted-foreground">
                    {r.jobs} job{r.jobs === 1 ? "" : "s"} · {money(Math.round(r.revenue / r.jobs))} avg
                  </p>
                </div>
                <span className="tnum text-[13px] font-medium text-foreground">{money(r.revenue)}</span>
                <span className="tnum w-9 text-right text-[12px] text-muted-foreground">
                  {Math.round((r.revenue / Math.max(total, 1)) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

// --------------------------------- Add-ons ---------------------------------

function AddOnsCard({ data }: { data: Data }) {
  const { byAddOn, totals } = data;
  const jobs = totals.windowJobs;
  const share = jobs ? Math.round((totals.withAddOns / jobs) * 100) : null;
  return (
    <Card
      title={
        <>
          Add-ons <Muted>attach rate</Muted>
        </>
      }
      action={<HeadLink to="/admin/addons">Add-ons</HeadLink>}
    >
      {byAddOn.length === 0 ? (
        <CardEmpty title="No add-ons sold yet" body="When a finished job includes an extra, it's counted here." />
      ) : (
        <>
          <ul className="flex-1 space-y-3.5 p-4">
            {byAddOn.map((a) => {
              const rate = jobs ? Math.round((a.count / jobs) * 100) : 0;
              return (
                <li key={a.title}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="truncate text-foreground">{a.title}</span>
                    <span className="tnum shrink-0 text-muted-foreground">
                      {a.count} · <span className="font-medium text-foreground">{rate}%</span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--fill-2)]">
                    <div className="h-full rounded-full bg-[var(--viz-amber)]" style={{ width: `${rate}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-[var(--line-1)] px-4 py-3 text-[12.5px] text-muted-foreground">
            <span className="tnum font-medium text-foreground">{share}%</span> of jobs had at least one extra.
          </p>
        </>
      )}
    </Card>
  );
}

// ------------------------------- Customers ---------------------------------

function CustomersCard({ data }: { data: Data }) {
  const { topCustomers, totals } = data;
  return (
    <Card title="Top customers" action={<HeadLink to="/admin/customers">Customers</HeadLink>}>
      {topCustomers.length === 0 ? (
        <CardEmpty title="No customers in this range" body="Your best customers by spend appear here." />
      ) : (
        <ol className="flex-1 px-1.5 py-1.5">
          {topCustomers.slice(0, 6).map((c, i) => (
            <li key={c.name + i} className="flex items-center gap-3 rounded-[8px] px-2.5 py-2">
              <span className="[&>span]:h-7 [&>span]:w-7 [&>span]:text-[10.5px]">
                <Avatar name={c.name} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-foreground">{c.name}</p>
                <p className="text-[11.5px] text-muted-foreground">
                  {c.jobs} job{c.jobs === 1 ? "" : "s"}
                </p>
              </div>
              <span className="tnum text-[13px] font-medium text-foreground">{money(c.spend)}</span>
            </li>
          ))}
        </ol>
      )}
      <dl className="grid grid-cols-2 divide-x divide-[var(--line-1)] border-t border-[var(--line-1)] py-3 text-center">
        <FootStat label="Came back" value={String(totals.repeatCustomers)} />
        <FootStat label="Mobile jobs" value={totals.windowJobs ? `${totals.mobileShare}%` : "—"} />
      </dl>
    </Card>
  );
}

// --------------------------------- Recent ----------------------------------

function RecentCard({ data }: { data: Data }) {
  const { recent } = data;
  return (
    <Card
      className="mt-3"
      title={
        <>
          Recent sales <Muted>{recent.length}</Muted>
        </>
      }
      action={<HeadLink to="/admin/orders">Orders</HeadLink>}
    >
      {recent.length === 0 ? (
        <CardEmpty
          icon={<Receipt className="h-4 w-4" />}
          title="Nothing completed yet"
          body="Mark an appointment complete and it appears here."
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Package</Th>
                  <Th>Date</Th>
                  <Th>Reference</Th>
                  <Th className="text-right">Tip</Th>
                  <Th className="text-right">Total</Th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--line-1)] last:border-0 hover:bg-[var(--fill-1)]">
                    <Td className="max-w-[220px] truncate py-2.5 font-medium text-foreground">{r.client}</Td>
                    <Td className="py-2.5">
                      <span className="inline-flex items-center gap-2 text-muted-foreground">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: jobColor({ serviceId: "", serviceTitle: r.service }) }}
                        />
                        {r.service}
                      </span>
                    </Td>
                    <Td className="tnum whitespace-nowrap py-2.5 text-muted-foreground">{prettyDate(r.date)}</Td>
                    <Td className="py-2.5">
                      <span className="font-mono text-[11.5px] text-muted-foreground">{r.reference}</span>
                    </Td>
                    <Td className="tnum py-2.5 text-right text-muted-foreground">
                      {r.tip > 0 ? <span className="text-[var(--success)]">+{money(r.tip)}</span> : "—"}
                    </Td>
                    <Td className="tnum py-2.5 text-right font-medium text-foreground">{money(r.total)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="sm:hidden">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center gap-3 border-b border-[var(--line-1)] px-4 py-3 last:border-0">
                <span
                  className="h-8 w-1 shrink-0 rounded-full"
                  style={{ background: jobColor({ serviceId: "", serviceTitle: r.service }) }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-foreground">{r.client}</p>
                  <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                    {prettyDate(r.date)} · {r.service}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tnum text-[13.5px] font-medium text-foreground">{money(r.total)}</p>
                  {r.tip > 0 && <p className="tnum text-[11.5px] text-[var(--success)]">+{money(r.tip)} tip</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function exportCsv(data: Data) {
  const rows = [
    ["Month", "Revenue", "Tips", "Jobs"],
    ...data.months.map((m) => [m.key, String(m.revenue), String(m.tips), String(m.jobs)]),
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `sales-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
