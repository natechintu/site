import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CalendarDays,
  CalendarX2,
  Camera,
  CheckCircle2,
  ChevronRight,
  MapPin,
  Plus,
  Store,
  Wallet,
} from "lucide-react";

import { getDashboard, getIntegrations } from "@/lib/api/admin.functions";
import { TabBar } from "@/components/admin/TabBar";
import { ChartModeToggle, RevenueChart, type ChartMode } from "@/components/admin/RevenueChart";
import { NewAppointmentDialog } from "@/components/admin/NewAppointmentDialog";
import { PACKAGE_LAYERS, jobColor, packageOf, vehicleLine } from "@/components/admin/calendar/model";
import { Button, ErrorNote, Spinner, money, prettyDate, time12h } from "@/components/admin/ui";
import { Card, CardEmpty, Donut, FootStat, HeadLink, Kpi, Muted } from "@/components/admin/dash";
import { adminLoader, adminRoute, freshValue, useSkipFirst } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/")({
  ...adminRoute,
  loader: adminLoader(() => getDashboard({ data: { unit: "month", count: 6 } })),
  component: Dashboard,
});

type Data = Awaited<ReturnType<typeof getDashboard>>;
type Job = Data["today"][number];

// --------------------------------------------------------------------------
// The dashboard (rebuilt 2026-12).
//
// Composed the way the reference dashboards are (Billables home, BoardUI
// dashboard, Panelo overview), not as a pile of widgets:
//
//   row 1  four identical KPI cards: figure, change, mini chart
//   row 2  the main chart (2/3) + what sells, as a donut (1/3)
//   row 3  three equal list cards: today, next 7 days, needs attention
//   row 4  the upcoming jobs table
//
// Every block is the same card shell (`Card`): white, hairline border, a 44px
// header with the title left and a "View" link right. No cards inside cards.
// --------------------------------------------------------------------------

function Dashboard() {
  const navigate = useNavigate();
  const pre = Route.useLoaderData();
  const [data, setData] = useState<Data | null>(() => freshValue(pre));
  const [error, setError] = useState<string | null>(null);
  const skipFirst = useSkipFirst(pre);
  const [unit, setUnit] = useState<"week" | "month">("month");
  const [count, setCount] = useState(6);
  const [chartMode, setChartMode] = useState<ChartMode>("bars");
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (skipFirst()) return;
    let cancelled = false;
    getDashboard({ data: { unit, count } })
      .then((res) => !cancelled && setData(res))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Failed to load."));
    return () => {
      cancelled = true;
    };
  }, [unit, count, reload]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading dashboard…" />;

  const { stats, today, upcoming, months, byService, week, extra } = data;
  const later = upcoming.filter((b) => b.date !== extra.today);

  // Month-on-month changes, null when there's nothing to compare with.
  const change = (now: number | null, before: number | null) =>
    now !== null && before ? ((now - before) / before) * 100 : null;

  return (
    <>
      <Header onNew={() => setCreating(true)} />

      {/* Row 1: KPIs. */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi
          label="Revenue this month"
          value={money(stats.revenueThisMonth)}
          delta={change(stats.revenueThisMonth, stats.revenueLastMonth)}
          foot="vs last month"
          bars={months.map((m) => m.revenue)}
        />
        <Kpi
          label="Booked ahead"
          value={money(stats.pipeline)}
          foot={`${stats.upcomingCount} confirmed ${stats.upcomingCount === 1 ? "job" : "jobs"}`}
          bars={week.map((d) => d.value)}
        />
        <Kpi
          label="Jobs done this month"
          value={String(extra.jobsThisMonth)}
          delta={change(extra.jobsThisMonth, extra.jobsLastMonth)}
          foot="vs last month"
          bars={months.map((m) => m.jobs)}
        />
        <Kpi
          label="Average job"
          value={extra.avgTicket === null ? "—" : money(extra.avgTicket)}
          delta={change(extra.avgTicket, extra.avgLastMonth)}
          foot={stats.tipsThisMonth ? `${money(stats.tipsThisMonth)} in tips` : "vs last month"}
          bars={months.map((m) => (m.jobs ? m.revenue / m.jobs : 0))}
        />
      </div>

      {/* Row 2: revenue over time, and what it's made of. */}
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Revenue"
          action={
            <div className="flex items-center gap-2">
              <TabBar
                layoutId="dash-unit"
                size="sm"
                value={unit}
                onChange={(u) => {
                  setUnit(u);
                  // A sensible span for each: 8 weeks or 6 months.
                  setCount(u === "week" ? 8 : 6);
                }}
                tabs={[
                  { value: "week" as const, label: "Weekly" },
                  { value: "month" as const, label: "Monthly" },
                ]}
              />
              <span className="hidden sm:block">
                <ChartModeToggle mode={chartMode} onChange={setChartMode} />
              </span>
            </div>
          }
        >
          <div className="px-4 pb-4 pt-5">
            <RevenueChart
              data={months.map((m) => ({
                key: m.month,
                label: m.label,
                revenue: m.revenue,
                booked: m.booked,
                jobs: m.jobs,
                bookedJobs: m.bookedJobs,
                start: m.start,
                end: m.end,
              }))}
              mode={chartMode}
            />
          </div>
        </Card>
        <MixCard byService={byService} extra={extra} />
      </div>

      {/* Row 3: the day, the week, the to-do list. */}
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <TodayCard jobs={today} next={later[0]} />
        <WeekCard week={week} />
        <AttentionCard extra={extra} />
      </div>

      {/* Row 4: everything after today. */}
      <UpcomingCard jobs={later} onOpen={(id) => navigate({ to: "/admin/job/$id", params: { id } })} />

      <NewAppointmentDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          setReload((n) => n + 1);
        }}
      />
    </>
  );
}

// ------------------------------- shell ------------------------------------

function Header({ onNew }: { onNew: () => void }) {
  const now = new Date();
  const h = now.getHours();
  const greeting = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[13px] text-muted-foreground">
          {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <h1 className="mt-0.5 text-[24px] font-semibold leading-tight tracking-[-0.025em] text-foreground sm:text-[26px]">
          {greeting}
        </h1>
      </div>
      <div className="flex items-center gap-2">
        <Link to="/admin/calendar">
          <Button>
            <CalendarDays className="h-4 w-4" /> Calendar
          </Button>
        </Link>
        <Button variant="primary" onClick={onNew}>
          <Plus className="h-4 w-4" /> New appointment
        </Button>
      </div>
    </div>
  );
}

// ------------------------------ What sells --------------------------------

function MixCard({ byService, extra }: { byService: Data["byService"]; extra: Data["extra"] }) {
  // Roll services up into the calendar's package families so the colours
  // match the calendar.
  const groups = PACKAGE_LAYERS.map((p) => {
    const rows = byService.filter((s) => packageOf({ serviceId: "", serviceTitle: s.title }) === p.label);
    return { ...p, count: rows.reduce((n, r) => n + r.count, 0), revenue: rows.reduce((n, r) => n + r.revenue, 0) };
  })
    .filter((g) => g.count > 0)
    .sort((a, b) => b.revenue - a.revenue);
  const total = groups.reduce((n, g) => n + g.revenue, 0);
  const jobs = groups.reduce((n, g) => n + g.count, 0);

  return (
    <Card title="What sells" action={<HeadLink to="/admin/sales">Sales</HeadLink>}>
      <div className="flex flex-1 flex-col gap-5 p-4">
        <div className="flex items-center gap-5">
          <Donut
            segments={groups.map((g) => ({ key: g.label, color: g.color, value: g.revenue }))}
            center={money(total)}
            caption="completed"
          />
          <ul className="min-w-0 flex-1 space-y-2.5">
            {groups.length === 0 ? (
              <li className="text-[13px] leading-relaxed text-muted-foreground">
                Finished jobs show up here by package.
              </li>
            ) : (
              groups.map((g) => (
                <li key={g.label} className="flex items-center gap-2 text-[13px]">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: g.color }} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{g.label}</span>
                  <span className="tnum font-medium text-foreground">{money(g.revenue)}</span>
                  <span className="tnum w-9 text-right text-muted-foreground">
                    {Math.round((g.revenue / Math.max(total, 1)) * 100)}%
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>
        <dl className="mt-auto grid grid-cols-3 divide-x divide-[var(--line-1)] border-t border-[var(--line-1)] pt-4 text-center">
          <FootStat label="Jobs" value={String(jobs)} />
          <FootStat label="Mobile" value={extra.mobileShare === null ? "—" : `${extra.mobileShare}%`} />
          <FootStat label="Add-ons" value={extra.addOnShare === null ? "—" : `${extra.addOnShare}%`} />
        </dl>
      </div>
    </Card>
  );
}

// -------------------------------- Today -----------------------------------

function minutesOf(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function hoursLabel(min: number) {
  if (min <= 0) return "0 h";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} m` : `${h} h`;
}

function TodayCard({ jobs, next }: { jobs: Job[]; next?: Job }) {
  const [now, setNow] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().getHours() * 60 + new Date().getMinutes()), 30_000);
    return () => clearInterval(t);
  }, []);
  const live = jobs.filter((j) => j.status !== "cancelled");
  const total = live.reduce((s, j) => s + (j.totalPrice ?? 0), 0);

  return (
    <Card
      title={
        <>
          Today{" "}
          {live.length > 0 && (
            <Muted>
              {live.length} {live.length === 1 ? "job" : "jobs"} · {money(total)}
            </Muted>
          )}
        </>
      }
      action={<HeadLink to="/admin/calendar">Calendar</HeadLink>}
    >
      {live.length === 0 ? (
        <CardEmpty
          title="No cars today"
          body={
            next
              ? `Next up: ${next.client?.name ?? "a booking"}, ${prettyDate(next.date)} at ${time12h(next.startTime)}.`
              : "New bookings from the site land here the moment they come in."
          }
        />
      ) : (
        <ul className="divide-y divide-[var(--line-1)]">
          {live.map((j) => {
            const start = minutesOf(j.startTime);
            const done = j.status === "completed";
            const underway = !done && now >= start && now < start + j.durationMinutes;
            return (
              <li key={j.id}>
                <Link
                  to="/admin/job/$id"
                  params={{ id: j.id }}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--fill-1)]"
                >
                  <span aria-hidden className="h-8 w-[3px] shrink-0 rounded-full" style={{ background: jobColor(j) }} />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-[13.5px] font-medium ${done ? "text-muted-foreground" : "text-foreground"}`}>
                      {j.client?.name ?? "Walk-in"}
                    </p>
                    <p className="truncate text-[12px] text-muted-foreground">
                      {[j.serviceTitle, vehicleLine(j).split(" · ")[0]].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tnum text-[13px] font-medium text-foreground">{time12h(j.startTime)}</p>
                    <p
                      className={`text-[12px] ${
                        done ? "text-[var(--success)]" : underway ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {done ? "Done" : underway ? "Underway" : j.location === "mobile" ? "Mobile" : "Shop"}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------- Next 7 days ---------------------------------

function WeekCard({ week }: { week: Data["week"] }) {
  const minutes = week.reduce((s, d) => s + d.bookedMinutes, 0);
  return (
    <Card
      title={
        <>
          Next 7 days <Muted>{hoursLabel(minutes)} booked</Muted>
        </>
      }
      action={<HeadLink to="/admin/calendar">Week</HeadLink>}
    >
      <ul className="flex flex-1 flex-col justify-between gap-1 px-4 py-3">
        {week.map((d, i) => {
          const date = new Date(`${d.date}T12:00:00`);
          // Fill against the regular weekly hours (rough gauge, not slot maths).
          const fill = d.openMinutes ? Math.min(100, (d.bookedMinutes / d.openMinutes) * 100) : d.jobs.length ? 100 : 0;
          const over = d.openMinutes > 0 && d.bookedMinutes > d.openMinutes;
          const closed = !d.open && d.jobs.length === 0;
          return (
            <li key={d.date} className="flex items-center gap-3 py-1 text-[13px]">
              <span className={`w-[52px] shrink-0 ${i === 0 ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                {i === 0 ? "Today" : `${date.toLocaleDateString("en-US", { weekday: "short" })} ${date.getDate()}`}
              </span>
              {closed ? (
                <span className="flex-1 text-[12px] text-muted-foreground/70">Closed</span>
              ) : (
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--fill-2)]">
                  <span
                    className={`block h-full rounded-full ${over ? "bg-[var(--warning)]" : "bg-primary"}`}
                    style={{ width: `${fill}%` }}
                  />
                </span>
              )}
              <span className="tnum w-[76px] shrink-0 text-right text-muted-foreground">
                {closed ? "" : `${d.jobs.length} · ${money(d.value)}`}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// --------------------------- Needs attention ------------------------------

/**
 * The short list of things that need the owner, each linking to where it gets
 * fixed. Calendar sync lives here because its failures are silent by design.
 */
function AttentionCard({ extra }: { extra: Data["extra"] }) {
  const [sync, setSync] = useState<{ connected: boolean; lastError: string } | null>(null);
  useEffect(() => {
    getIntegrations()
      .then((res) => setSync({ connected: res.google.connected, lastError: res.google.lastError }))
      .catch(() => setSync(null));
  }, []);

  const items = useMemo(() => {
    const out: { key: string; icon: ReactNode; tone: string; title: string; body: string; to: string }[] = [];
    if (extra.staleCount > 0)
      out.push({
        key: "stale",
        icon: <CalendarX2 className="h-3.5 w-3.5" />,
        tone: "bg-[var(--warning-soft)] text-[var(--warning)]",
        title: `${extra.staleCount} past ${extra.staleCount === 1 ? "job" : "jobs"} not marked done`,
        body: "Close them out so revenue is right",
        to: "/admin/appointments",
      });
    if (extra.unpaidCount > 0)
      out.push({
        key: "unpaid",
        icon: <Wallet className="h-3.5 w-3.5" />,
        tone: "bg-[var(--danger-soft)] text-destructive",
        title: `${money(extra.unpaidAmount)} still owed`,
        body: `${extra.unpaidCount} finished ${extra.unpaidCount === 1 ? "job" : "jobs"} not paid in full`,
        to: "/admin/payments",
      });
    if (extra.noPhotosCount > 0)
      out.push({
        key: "photos",
        icon: <Camera className="h-3.5 w-3.5" />,
        tone: "bg-[var(--info-soft)] text-[var(--info)]",
        title: `${extra.noPhotosCount} recent ${extra.noPhotosCount === 1 ? "job" : "jobs"} without photos`,
        body: "Before and after shots, for the gallery and disputes",
        to: "/admin/appointments",
      });
    if (sync && (!sync.connected || sync.lastError))
      out.push({
        key: "sync",
        icon: <CalendarDays className="h-3.5 w-3.5" />,
        tone: "bg-[var(--fill-2)] text-muted-foreground",
        title: sync.connected ? "Calendar sync is failing" : "Google Calendar not connected",
        body: sync.connected ? sync.lastError : "Bookings aren't copied, busy days aren't blocked",
        to: "/admin/integrations",
      });
    return out;
  }, [extra, sync]);

  return (
    <Card
      title={
        <>
          Needs attention{" "}
          {items.length > 0 && <Muted>{items.length}</Muted>}
        </>
      }
    >
      {items.length === 0 ? (
        <CardEmpty icon={<CheckCircle2 className="h-4 w-4" />} title="All caught up" body="Nothing is waiting on you." />
      ) : (
        <ul className="divide-y divide-[var(--line-1)]">
          {items.map((it) => (
            <li key={it.key}>
              <Link
                to={it.to}
                className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--fill-1)]"
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] ${it.tone}`}>
                  {it.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-foreground">{it.title}</p>
                  <p className="truncate text-[12px] text-muted-foreground">{it.body}</p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------ Coming up ---------------------------------

function UpcomingCard({ jobs, onOpen }: { jobs: Job[]; onOpen: (id: string) => void }) {
  return (
    <Card className="mt-3" title="Coming up" action={<HeadLink to="/admin/appointments">All appointments</HeadLink>}>
      {jobs.length === 0 ? (
        <CardEmpty title="Nothing booked after today" body="Confirmed jobs appear here in date order." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-[var(--line-1)] bg-[var(--fill-1)] text-left text-[12.5px] text-muted-foreground">
                <th className="px-4 py-2 font-normal">Date</th>
                <th className="px-4 py-2 font-normal">Customer</th>
                <th className="hidden px-4 py-2 font-normal md:table-cell">Vehicle</th>
                <th className="hidden px-4 py-2 font-normal sm:table-cell">Package</th>
                <th className="hidden px-4 py-2 font-normal lg:table-cell">Where</th>
                <th className="px-4 py-2 text-right font-normal">Price</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr
                  key={j.id}
                  onClick={() => onOpen(j.id)}
                  className="cursor-pointer border-b border-[var(--line-1)] transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                >
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className="block text-foreground sm:inline">{prettyDate(j.date)}</span>
                    <span className="block text-[12.5px] text-muted-foreground sm:ml-2 sm:inline sm:text-[13.5px]">
                      {time12h(j.startTime)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium text-foreground">{j.client?.name ?? "Walk-in"}</td>
                  <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">{vehicleLine(j) || "—"}</td>
                  <td className="hidden px-4 py-2.5 sm:table-cell">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-foreground">
                      <span className="h-2 w-2 rounded-full" style={{ background: jobColor(j) }} />
                      {j.serviceTitle}
                    </span>
                  </td>
                  <td className="hidden px-4 py-2.5 text-muted-foreground lg:table-cell">
                    <span className="inline-flex items-center gap-1.5">
                      {j.location === "mobile" ? <MapPin className="h-3.5 w-3.5" /> : <Store className="h-3.5 w-3.5" />}
                      {j.location === "mobile" ? "Mobile" : "Shop"}
                    </span>
                  </td>
                  <td className="tnum px-4 py-2.5 text-right font-medium text-foreground">{money(j.totalPrice ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
