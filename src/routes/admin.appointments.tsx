import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Car,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  StickyNote,
  Store,
  Trash2,
  Pencil,
  Play,
  Plus,
  Undo2,
  Upload,
  UserCog,
  Wallet,
  X,
} from "lucide-react";

import {
  getRescheduleOptions,
  listAppointments,
  removeAppointment,
  rescheduleAppointment,
  setBookingStatus,
} from "@/lib/api/admin.functions";
import {
  assignAppointment,
  listAdminAgents,
  listAdminLocations,
} from "@/lib/api/operations.functions";
import { PhotoUploader, QuickPhotoCapture } from "@/components/admin/PhotoUploader";
import { TabBar } from "@/components/admin/TabBar";
import { EditorModal } from "@/components/admin/EditorModal";
import { AppointmentImport } from "@/components/admin/AppointmentImport";
import {
  ChoiceChip,
  FormSection,
  Group,
  NewAppointmentDialog,
  PriceBox,
  SlotGrid,
} from "@/components/admin/NewAppointmentDialog";
import {
  getAppointmentDetail,
  updateAppointment,
} from "@/lib/api/appointments.functions";
import {
  Avatar,
  Badge,
  Button,
  DetailField,
  DetailGroup,
  DetailPanel,
  EmptyState,
  ErrorNote,
  Field,
  PageHeader,
  SearchInput,
  Select,
  Spinner,
  StatTile,
  StatusPill,
  TableWrap,
  Td,
  Th,
  Toolbar,
  hours,
  inputCls,
  money,
  prettyDate,
  time12h,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/appointments")({
  ...adminRoute,
  loader: adminLoader(() => listAppointments()),
  component: Appointments,
});

type Row = Awaited<ReturnType<typeof listAppointments>>["bookings"][number];
type Detail = Awaited<ReturnType<typeof getAppointmentDetail>>;
type EditDraft = {
  id: string;
  serviceId: string;
  addOnIds: string[];
  location: "mobile" | "shop";
  address: string;
  make: string;
  model: string;
  year: string;
  color: string;
  notes: string;
  overrideOn: boolean;
  price: number;
};
type Filter = "all" | "confirmed" | "completed" | "cancelled";

const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** "2026-12" -> "December 2026", for the month dividers in the list. */
function monthLabel(ym: string): string {
  return new Date(`${ym}-01T12:00:00`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

/** Completed but not settled — worth a flag on the row, so it gets chased. */
function unpaidBadge(b: Row): ReactNode {
  if (b.status !== "completed") return null;
  if (b.paymentStatus === "unpaid")
    return (
      <Badge tone="warning" variant="soft">
        Unpaid
      </Badge>
    );
  if (b.paymentStatus === "partial")
    return (
      <Badge tone="warning" variant="soft">
        Part paid
      </Badge>
    );
  return null;
}

function Appointments() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState<Row | null>(null);
  const [agents, setAgents] = useState<{ id: string; name: string; color: string }[]>([]);
  const [locations, setLocations] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [importing, setImporting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [photoRefresh, setPhotoRefresh] = useState(0);

  const loadWith = async (given?: Awaited<ReturnType<typeof listAppointments>>) => {
    try {
      const res = (given ?? (await listAppointments()));
      setRows(res.bookings);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load appointments.");
    }
  };
  const load = () => loadWith();

  // Assignment options. Loaded separately so a failure here can never stop
  // the appointments list itself from rendering.
  useEffect(() => {
    void (async () => {
      try {
        const [a, l] = await Promise.all([listAdminAgents(), listAdminLocations()]);
        setAgents(a.agents.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, color: x.color })));
        setLocations(
          l.locations.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, kind: x.kind })),
        );
      } catch {
        // Non-fatal: the assignment controls just stay hidden.
      }
    })();
  }, []);

  usePreloaded(Route.useLoaderData(), loadWith);

  // The itemised breakdown is per-booking, so it's fetched when one is
  // opened rather than for every row in the list.
  useEffect(() => {
    if (!openId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetail(null);
    getAppointmentDetail({ data: { id: openId } })
      .then((d) => !cancelled && setDetail(d))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [openId, rows]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = query.trim().toLowerCase();
    return rows.filter((b) => {
      if (filter !== "all" && b.status !== filter) return false;
      if (!q) return true;
      return [b.reference, b.client?.name, b.client?.email, b.client?.phone, b.serviceTitle, b.address]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, filter, query]);

  const counts = useMemo(() => {
    const c = { all: 0, confirmed: 0, completed: 0, cancelled: 0 };
    for (const b of rows ?? []) {
      c.all += 1;
      c[b.status] += 1;
    }
    return c;
  }, [rows]);

  // Headline figures, read straight off the list already loaded (no extra
  // request). Only the ones that change what you do next: what's coming, the
  // week ahead, what got done, and what's still waiting on payment.
  const kpi = useMemo(() => {
    const today = new Date().toLocaleDateString("en-CA");
    const weekOut = new Date(Date.now() + 7 * 86_400_000).toLocaleDateString("en-CA");
    const month = today.slice(0, 7);
    const k = { upcoming: 0, pipeline: 0, week: 0, doneThisMonth: 0, unpaid: 0 };
    for (const b of rows ?? []) {
      if (b.status === "confirmed" && b.date >= today) {
        k.upcoming += 1;
        k.pipeline += b.totalPrice ?? 0;
        if (b.date < weekOut) k.week += 1;
      }
      if (b.status === "completed") {
        if (b.date.startsWith(month)) k.doneThisMonth += 1;
        if (b.paymentStatus === "unpaid" || b.paymentStatus === "partial") k.unpaid += 1;
      }
    }
    return k;
  }, [rows]);

  // Month dividers. Grouped by consecutive runs, so whatever order the
  // server sends is kept exactly as it is.
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Row[] }[] = [];
    for (const b of filtered) {
      const ym = b.date.slice(0, 7);
      const last = out[out.length - 1];
      if (last && last.key.startsWith(`${ym}#`)) last.items.push(b);
      else out.push({ key: `${ym}#${out.length}`, label: monthLabel(ym), items: [b] });
    }
    return out;
  }, [filtered]);

  const open = rows?.find((b) => b.id === openId) ?? null;

  if (!rows && !error) return <Spinner label="Loading appointments…" />;

  return (
    <>
      <PageHeader
        title="Appointments"
        subtitle="Open any booking to see everything, edit it, or move it. Cancelling frees its slot for new bookings straight away."
        actions={
          <>
            <Button onClick={() => setImporting(true)}>
              <Upload className="h-3.5 w-3.5" /> Import past jobs
            </Button>
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus className="h-3.5 w-3.5" /> New appointment
            </Button>
          </>
        }
      />

      <NewAppointmentDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={async (id) => {
          setCreating(false);
          await load();
          setOpenId(id);
        }}
      />

      {!!rows?.length && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          <StatTile
            label="Upcoming"
            value={kpi.upcoming}
            hint={`${money(kpi.pipeline)} booked in`}
            icon={CalendarClock}
            accent
          />
          <StatTile
            label="Next 7 days"
            value={kpi.week}
            hint={kpi.week === 1 ? "confirmed job" : "confirmed jobs"}
            icon={CalendarDays}
          />
          <StatTile
            label="Completed this month"
            value={kpi.doneThisMonth}
            hint={new Date().toLocaleDateString("en-US", { month: "long" })}
            icon={CheckCircle2}
          />
          <StatTile
            label="Awaiting payment"
            value={kpi.unpaid}
            hint="completed, not yet paid"
            icon={Wallet}
          />
        </div>
      )}

      <Toolbar>
        <TabBar
          layoutId="appt-filter"
          size="sm"
          value={filter}
          onChange={setFilter}
          tabs={(["all", "confirmed", "completed", "cancelled"] as Filter[]).map((f) => ({
            value: f,
            label: FILTER_LABEL[f],
            count: counts[f],
          }))}
        />
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search name, ref, phone, address…"
          className="w-full sm:ml-auto sm:w-72"
        />
      </Toolbar>

      <AnimatePresence>
        {error && (
          <div className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </AnimatePresence>

      {filtered.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={rows?.length ? "Nothing matches" : "No appointments yet"}
          body={
            rows?.length
              ? "Try a different filter or search term."
              : "Bookings made on the site appear here automatically. You can also add one by hand."
          }
          action={
            rows?.length ? (
              <Button
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" /> New appointment
              </Button>
            )
          }
        />
      ) : (
        <>
          {/* Desktop and tablet: a dense table, month by month. */}
          <div className="hidden md:block">
            <TableWrap>
              <table className="w-full min-w-[760px] border-separate border-spacing-0">
                <thead>
                  <tr>
                    <Th>Customer</Th>
                    <Th>Date and time</Th>
                    <Th>Service</Th>
                    <Th>Where</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Total</Th>
                  </tr>
                </thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {groups.map((g) => (
                    <MonthRows key={g.key} label={g.label} count={g.items.length}>
                      {g.items.map((b) => (
                        <tr
                          key={b.id}
                          tabIndex={0}
                          onClick={() => setOpenId(b.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setOpenId(b.id);
                            }
                          }}
                          className={`group cursor-pointer transition-colors hover:bg-[var(--fill-1)] focus-visible:bg-[var(--fill-2)] focus-visible:outline-none ${
                            b.status === "cancelled" ? "text-muted-foreground" : ""
                          }`}
                        >
                          <Td className="border-b border-[var(--line-1)]">
                            <div className="flex items-center gap-3">
                              <Avatar name={b.client?.name ?? "?"} />
                              <div className="min-w-0">
                                <p
                                  className={`truncate font-medium ${
                                    b.status === "cancelled" ? "line-through decoration-[var(--line-3)]" : "text-foreground"
                                  }`}
                                >
                                  {b.client?.name ?? "—"}
                                </p>
                                <p className="tnum text-[11.5px] text-muted-foreground">{b.reference}</p>
                              </div>
                            </div>
                          </Td>
                          <Td className="border-b border-[var(--line-1)]">
                            <p className="whitespace-nowrap text-foreground">{prettyDate(b.date)}</p>
                            <p className="tnum whitespace-nowrap text-[11.5px] text-muted-foreground">
                              {time12h(b.startTime)} · {hours(b.durationMinutes)}
                            </p>
                          </Td>
                          <Td className="border-b border-[var(--line-1)]">
                            <p className="text-foreground">{b.serviceTitle}</p>
                            {!!b.addOnTitles?.length && (
                              <p className="text-[11.5px] text-muted-foreground">
                                +{b.addOnTitles.length} add-on{b.addOnTitles.length === 1 ? "" : "s"}
                              </p>
                            )}
                          </Td>
                          <Td className="border-b border-[var(--line-1)]">
                            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                              {b.location === "mobile" ? (
                                <MapPin className="h-3.5 w-3.5" />
                              ) : (
                                <Store className="h-3.5 w-3.5" />
                              )}
                              {b.location === "mobile" ? "Mobile" : "Shop"}
                            </span>
                          </Td>
                          <Td className="border-b border-[var(--line-1)]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusPill status={b.status} />
                              {unpaidBadge(b)}
                            </div>
                          </Td>
                          <Td className="border-b border-[var(--line-1)] text-right">
                            <span className="inline-flex items-center gap-2">
                              <span className="tnum font-semibold tracking-[-0.02em] text-foreground">
                                {money(b.totalPrice ?? 0)}
                              </span>
                              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40 transition-colors group-hover:text-foreground" />
                            </span>
                          </Td>
                        </tr>
                      ))}
                    </MonthRows>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>

          {/* Phones: one grouped list, a date tile anchoring each row. */}
          <div className="space-y-4 md:hidden">
            {groups.map((g) => (
              <section key={g.key}>
                <p className="mb-1.5 flex items-baseline justify-between px-1 text-[12px] font-medium text-muted-foreground">
                  {g.label}
                  <span className="tnum text-[11.5px]">{g.items.length}</span>
                </p>
                <div className="liquid-glass overflow-hidden rounded-[14px]">
                  {g.items.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setOpenId(b.id)}
                      className={`flex w-full items-center gap-3 border-b border-[var(--line-1)] px-3.5 py-3 text-left transition-colors last:border-0 active:bg-[var(--fill-2)] ${
                        b.status === "cancelled" ? "opacity-60" : ""
                      }`}
                    >
                      <DateTile iso={b.date} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold text-foreground">
                          {b.client?.name ?? "—"}
                        </p>
                        <p className="tnum truncate text-[12px] text-muted-foreground">
                          {time12h(b.startTime)} · {b.serviceTitle}
                          {b.addOnTitles?.length ? ` +${b.addOnTitles.length}` : ""}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <StatusPill status={b.status} />
                          {unpaidBadge(b)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="tnum text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                          {money(b.totalPrice ?? 0)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {b.location === "mobile" ? "Mobile" : "Shop"}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      <DetailPanel
        open={!!open}
        onClose={() => setOpenId(null)}
        eyebrow={open ? `${open.reference} · booked ${new Date(open.createdAt).toLocaleDateString()}` : ""}
        title={open?.client?.name ?? ""}
        footer={
          open && (
            <div className="space-y-2">
              {/* The main move for this booking, full width so it's the obvious one. */}
              {open.status !== "cancelled" && (
                <div className="flex gap-2">
                  <Link to="/admin/job/$id" params={{ id: open.id }} className="flex-1">
                    <Button variant="primary" className="w-full">
                      <Play className="h-3.5 w-3.5" />
                      {open.status === "completed" ? "Job summary" : "Start job"}
                    </Button>
                  </Link>
                  {open.status === "confirmed" && (
                    <Button
                      className="flex-1"
                      loading={busy}
                      onClick={() =>
                        act(() =>
                          setBookingStatus({ data: { bookingId: open.id, status: "completed" } }),
                        )
                      }
                    >
                      <Check className="h-3.5 w-3.5" /> Mark complete
                    </Button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Editing is available whatever the status — correcting the
                    record of a finished or cancelled job is just as valid as
                    changing an upcoming one. */}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setEditing({
                      id: open.id,
                      serviceId: open.serviceId,
                      addOnIds: [...(open.addOnIds ?? [])],
                      location: open.location,
                      address: open.address ?? "",
                      make: open.vehicle?.make ?? "",
                      model: open.vehicle?.model ?? "",
                      year: open.vehicle?.year ?? "",
                      color: open.vehicle?.color ?? "",
                      notes: open.notes ?? "",
                      overrideOn: false,
                      price: open.totalPrice ?? 0,
                    })
                  }
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                {open.status === "confirmed" && (
                  <Button size="sm" variant="ghost" onClick={() => setRescheduling(open)}>
                    <CalendarPlus className="h-3.5 w-3.5" /> Reschedule
                  </Button>
                )}

                <div className="ml-auto flex flex-wrap gap-1.5">
                  {open.status !== "cancelled" ? (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busy}
                      onClick={() =>
                        act(() =>
                          setBookingStatus({ data: { bookingId: open.id, status: "cancelled" } }),
                        )
                      }
                    >
                      <X className="h-3.5 w-3.5" /> Cancel booking
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        loading={busy}
                        onClick={() =>
                          act(() =>
                            setBookingStatus({ data: { bookingId: open.id, status: "confirmed" } }),
                          )
                        }
                      >
                        <Undo2 className="h-3.5 w-3.5" /> Restore
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        loading={busy}
                        onClick={() => {
                          if (!confirm(`Permanently delete ${open.reference}?`)) return;
                          setOpenId(null);
                          void act(() => removeAppointment({ data: { bookingId: open.id } }));
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )
        }
      >
        {open && (
          <>
            {/* Summary: when, what, and the money, readable at a glance
                before any of the detail below. */}
            <div className="mb-5 rounded-[14px] bg-[var(--fill-1)] p-4 ring-1 ring-inset ring-[var(--line-1)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="tnum text-[12px] text-muted-foreground">
                    {prettyDate(open.date)} · {time12h(open.startTime)}
                  </p>
                  <p className="mt-0.5 text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                    {open.serviceTitle}
                  </p>
                  <p className="tnum mt-0.5 text-[12px] text-muted-foreground">
                    {hours(open.durationMinutes)} · {open.location === "mobile" ? "Mobile" : "At the shop"}
                  </p>
                </div>
                <StatusPill status={open.status} />
              </div>
              <div className="mt-4 flex items-end justify-between gap-3 border-t border-[var(--line-1)] pt-3.5">
                <div>
                  <p className="text-[11.5px] text-muted-foreground">Total</p>
                  <p className="tnum text-[26px] font-semibold leading-tight tracking-[-0.035em] text-foreground">
                    {money(detail?.breakdown.grandTotal ?? (open.totalPrice ?? 0) + (open.tip ?? 0))}
                  </p>
                  {!!open.tip && (
                    <p className="tnum text-[11.5px] text-[var(--success)]">incl. {money(open.tip)} tip</p>
                  )}
                </div>
                {!!detail && detail.breakdown.balance > 0 && (
                  <Badge tone="warning" variant="soft">
                    {money(detail.breakdown.balance)} still owed
                  </Badge>
                )}
              </div>
            </div>

            {/* Camera first on a phone: during a job the before/after shots
                are the reason you opened this, and everything below is a long
                scroll away. Desktop keeps the full uploader further down. */}
            <QuickPhotoCapture
              bookingId={open.id}
              onUploaded={() => setPhotoRefresh((n) => n + 1)}
            />

            <DetailGroup title="Customer">
              <DetailField label="Name">{open.client?.name ?? "—"}</DetailField>
              <DetailField label="Phone" icon={Phone}>
                <a href={`tel:${open.client?.phone ?? ""}`} className="text-primary hover:underline">
                  {open.client?.phone ?? "—"}
                </a>
              </DetailField>
              <DetailField label="Email" icon={Mail}>
                <a
                  href={`mailto:${open.client?.email ?? ""}`}
                  className="break-all text-primary hover:underline"
                >
                  {open.client?.email ?? "—"}
                </a>
              </DetailField>
            </DetailGroup>

            <DetailGroup title="Appointment">
              <DetailField label="Date and time" icon={CalendarDays}>
                {prettyDate(open.date)} at {time12h(open.startTime)}
              </DetailField>
              <DetailField label="Duration" icon={Clock}>
                {hours(open.durationMinutes)} blocked on the calendar
              </DetailField>
              <DetailField label="Package" icon={Sparkles}>
                {open.serviceTitle}
              </DetailField>
              <DetailField label="Add-ons">
                {open.addOnTitles?.length ? (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {open.addOnTitles.map((a) => (
                      <Badge key={a} variant="soft">
                        {a}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </DetailField>
              <DetailField label="Location" icon={MapPin}>
                {open.location === "mobile" ? (
                  <>
                    Mobile service
                    <span className="mt-0.5 block text-muted-foreground">{open.address}</span>
                  </>
                ) : (
                  "At the shop"
                )}
              </DetailField>
            </DetailGroup>

            {open.vehicle && (
              <DetailGroup title="Vehicle">
                <DetailField label="Car" icon={Car}>
                  {open.vehicle.year} {open.vehicle.make} {open.vehicle.model}
                </DetailField>
                <DetailField label="Colour">{open.vehicle.color}</DetailField>
              </DetailGroup>
            )}

            {(open.notes || open.cancelReason) && (
              <DetailGroup title="Notes">
                {open.notes && (
                  <DetailField label="Customer notes" icon={StickyNote}>
                    <span className="whitespace-pre-line">{open.notes}</span>
                  </DetailField>
                )}
                {open.cancelReason && (
                  <DetailField label="Cancellation reason">{open.cancelReason}</DetailField>
                )}
              </DetailGroup>
            )}

            {(agents.length > 0 || locations.length > 0) && (
              <DetailGroup title="Assignment">
                {agents.length > 0 && (
                  <DetailField label="Detailer" icon={UserCog}>
                    <Select
                      className="mt-1"
                      value={open.agentId ?? ""}
                      disabled={busy}
                      onChange={(e) =>
                        act(() =>
                          assignAppointment({
                            data: { bookingId: open.id, agentId: e.target.value || null },
                          }),
                        )
                      }
                    >
                      <option value="">Nobody assigned</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </Select>
                  </DetailField>
                )}
                {locations.length > 0 && (
                  <DetailField label="Shop or zone" icon={MapPin}>
                    <Select
                      className="mt-1"
                      value={open.locationId ?? ""}
                      disabled={busy}
                      onChange={(e) =>
                        act(() =>
                          assignAppointment({
                            data: { bookingId: open.id, locationId: e.target.value || null },
                          }),
                        )
                      }
                    >
                      <option value="">Not tagged</option>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name} ({l.kind})
                        </option>
                      ))}
                    </Select>
                  </DetailField>
                )}
              </DetailGroup>
            )}

            {/* Itemised money. Fetched per booking so it can price against
                the live catalog rather than guessing from the stored total. */}
            <DetailGroup title="Price breakdown">
              {!detail ? (
                <p className="py-3 text-[12.5px] text-muted-foreground">Working it out…</p>
              ) : (
                <div className="mt-2 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3.5 py-1.5">
                  {detail.breakdown.lines.map((l, i) => (
                    <div
                      key={`${l.label}-${i}`}
                      className="flex items-baseline justify-between gap-3 border-b border-[var(--line-1)] py-2.5 last:border-0"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] text-foreground">{l.label}</span>
                        {l.detail && (
                          <span className="block text-[11px] text-muted-foreground">{l.detail}</span>
                        )}
                      </span>
                      <span
                        className={`tnum shrink-0 text-[12.5px] font-medium ${
                          l.amount < 0 ? "text-[var(--success)]" : "text-foreground"
                        }`}
                      >
                        {l.amount < 0 ? "−" : ""}
                        {money(Math.abs(l.amount))}
                      </span>
                    </div>
                  ))}

                  <div className="-mx-3.5 mt-1 flex items-baseline justify-between border-t border-[var(--line-2)] px-3.5 pb-1.5 pt-3">
                    <span className="text-[13px] font-semibold text-foreground">Total</span>
                    <span className="tnum text-[15px] font-semibold tracking-[-0.02em] text-foreground">
                      {money(detail.breakdown.grandTotal)}
                    </span>
                  </div>
                  {detail.breakdown.balance > 0 && (
                    <div className="flex items-baseline justify-between pb-2">
                      <span className="text-[12px] text-muted-foreground">Still owed</span>
                      <span className="tnum text-[12.5px] font-semibold text-[var(--warning)]">
                        {money(detail.breakdown.balance)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </DetailGroup>

            <DetailGroup title="Vehicle photos">
              <div className="pt-2">
                <PhotoUploader bookingId={open.id} refreshKey={photoRefresh} />
              </div>
            </DetailGroup>
          </>
        )}
      </DetailPanel>

      {/* ---- Edit an existing booking ---- */}
      <EditorModal
        open={!!editing}
        onClose={() => setEditing(null)}
        width="lg"
        title="Edit appointment"
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                if (!editing) return;
                const draft = editing;
                setEditing(null);
                await act(() =>
                  updateAppointment({
                    data: {
                      id: draft.id,
                      serviceId: draft.serviceId,
                      addOnIds: draft.addOnIds,
                      location: draft.location,
                      address: draft.address.trim() || undefined,
                      vehicle: {
                        make: draft.make.trim(),
                        model: draft.model.trim(),
                        year: draft.year.trim(),
                        color: draft.color.trim(),
                      },
                      notes: draft.notes.trim() || undefined,
                      priceOverride: draft.overrideOn ? draft.price : undefined,
                    },
                  }),
                );
              }}
            >
              Save changes
            </Button>
          </>
        }
      >
        {editing && !detail && (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Loading the booking…</p>
        )}
        {editing && detail && (
          <>
            <p className="flex items-start gap-2.5 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Changing the package or add-ons re-prices the job and resizes the block it takes in
                the calendar. To move it to a different day or time, use Reschedule instead.
              </span>
            </p>

            <FormSection title="Service">
              <Field label="Package">
                <Select
                  value={editing.serviceId}
                  onChange={(e) => setEditing({ ...editing, serviceId: e.target.value })}
                >
                  {detail.catalog.services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} — ${s.priceValue}
                    </option>
                  ))}
                </Select>
              </Field>

              <Group label="Add-ons">
                <div className="flex flex-wrap gap-1.5">
                  {detail.catalog.addOns.map((a) => {
                    const on = editing.addOnIds.includes(a.id);
                    return (
                      <ChoiceChip
                        key={a.id}
                        on={on}
                        onClick={() =>
                          setEditing({
                            ...editing,
                            addOnIds: on
                              ? editing.addOnIds.filter((x) => x !== a.id)
                              : [...editing.addOnIds, a.id],
                          })
                        }
                      >
                        {a.name}
                        <span className="tnum opacity-60">${a.price}</span>
                      </ChoiceChip>
                    );
                  })}
                </div>
              </Group>
            </FormSection>

            <FormSection title="Location">
              <Group label="Where">
                <TabBar
                  layoutId="edit-appt-where"
                  size="sm"
                  value={editing.location}
                  onChange={(v) => setEditing({ ...editing, location: v })}
                  tabs={[
                    { value: "shop" as const, label: "At the shop" },
                    { value: "mobile" as const, label: `Mobile (+$${detail.catalog.travelFee})` },
                  ]}
                />
              </Group>
              {editing.location === "mobile" && (
                <Field label="Address">
                  <input
                    className={inputCls}
                    value={editing.address}
                    maxLength={200}
                    onChange={(e) => setEditing({ ...editing, address: e.target.value })}
                  />
                </Field>
              )}
            </FormSection>

            <FormSection title="Vehicle and notes">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Field label="Make">
                  <input
                    className={inputCls}
                    value={editing.make}
                    maxLength={40}
                    onChange={(e) => setEditing({ ...editing, make: e.target.value })}
                  />
                </Field>
                <Field label="Model">
                  <input
                    className={inputCls}
                    value={editing.model}
                    maxLength={40}
                    onChange={(e) => setEditing({ ...editing, model: e.target.value })}
                  />
                </Field>
                <Field label="Year">
                  <input
                    className={inputCls}
                    value={editing.year}
                    maxLength={4}
                    onChange={(e) => setEditing({ ...editing, year: e.target.value })}
                  />
                </Field>
                <Field label="Colour">
                  <input
                    className={inputCls}
                    value={editing.color}
                    maxLength={30}
                    onChange={(e) => setEditing({ ...editing, color: e.target.value })}
                  />
                </Field>
              </div>

              <Field label="Notes">
                <textarea
                  className={`${inputCls} min-h-[70px] resize-y`}
                  value={editing.notes}
                  maxLength={1000}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                />
              </Field>
            </FormSection>

            {/* Live re-price, so the effect of a change is visible before saving. */}
            {(() => {
              const svc = detail.catalog.services.find((s) => s.id === editing.serviceId);
              const picked = detail.catalog.addOns.filter((a) => editing.addOnIds.includes(a.id));
              const travel = editing.location === "mobile" ? detail.catalog.travelFee : 0;
              const computed =
                (svc?.priceValue ?? 0) + picked.reduce((s, a) => s + a.price, 0) + travel;
              const minutes =
                (svc?.durationMinutes ?? 0) + picked.reduce((s, a) => s + a.durationMinutes, 0);
              return (
                <FormSection title="Price">
                  <PriceBox
                    label="New price"
                    computed={computed}
                    minutes={minutes}
                    overrideOn={editing.overrideOn}
                    price={editing.price}
                    onOverride={(next) =>
                      setEditing({
                        ...editing,
                        overrideOn: next,
                        price: next ? computed : editing.price,
                      })
                    }
                    onPrice={(next) => setEditing({ ...editing, price: next })}
                  />
                </FormSection>
              );
            })()}
          </>
        )}
      </EditorModal>

      <AppointmentImport
        open={importing}
        onClose={() => setImporting(false)}
        onDone={load}
      />


      <RescheduleDialog
        booking={rescheduling}
        onClose={() => setRescheduling(null)}
        onDone={async () => {
          setRescheduling(null);
          await load();
        }}
      />
    </>
  );
}

/**
 * One month's rows with a quiet divider row above them. A fragment, so the
 * table body stays one continuous <tbody> and the columns stay aligned.
 */
function MonthRows({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <>
      <tr>
        <td
          colSpan={6}
          className="border-b border-[var(--line-1)] bg-[var(--fill-1)] px-4 py-2 text-[12px] font-medium text-muted-foreground"
        >
          {label}
          <span className="tnum ml-2 opacity-60">{count}</span>
        </td>
      </tr>
      {children}
    </>
  );
}

/** Calendar-style day tile that anchors a row on phones. */
function DateTile({ iso }: { iso: string }) {
  const d = new Date(`${iso}T12:00:00`);
  return (
    <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[12px] bg-[var(--fill-2)] ring-1 ring-inset ring-[var(--line-1)]">
      <span className="text-[10px] font-medium leading-none text-muted-foreground">
        {d.toLocaleDateString("en-US", { weekday: "short" })}
      </span>
      <span className="tnum mt-0.5 text-[16px] font-semibold leading-none tracking-[-0.03em] text-foreground">
        {d.getDate()}
      </span>
    </span>
  );
}

function RescheduleDialog({
  booking,
  onClose,
  onDone,
}: {
  booking: Row | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<{ startTime: string }[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (booking) {
      setDate(booking.date);
      setPicked(null);
      setError(null);
    }
  }, [booking]);

  useEffect(() => {
    if (!booking || !date) return;
    let cancelled = false;
    setSlots(null);
    getRescheduleOptions({ data: { bookingId: booking.id, date } })
      .then((r) => !cancelled && setSlots(r.slots))
      .catch(() => !cancelled && setSlots([]));
    return () => {
      cancelled = true;
    };
  }, [booking, date]);

  const save = async () => {
    if (!booking || !picked) return;
    setBusy(true);
    setError(null);
    try {
      await rescheduleAppointment({ data: { bookingId: booking.id, date, startTime: picked } });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reschedule.");
    } finally {
      setBusy(false);
    }
  };

  // The shared dialog shell: same scrim, header and footer bar as every other
  // create/edit dialog, so moving a job doesn't look like a different app.
  return (
    <EditorModal
      open={!!booking}
      onClose={onClose}
      title="Reschedule"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!picked} onClick={save}>
            Move appointment
          </Button>
        </>
      }
    >
      {booking && (
        <>
          <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3.5 py-3">
            <p className="text-[13px] font-medium text-foreground">
              {booking.client?.name ?? booking.serviceTitle}
            </p>
            <p className="tnum mt-0.5 text-[12px] text-muted-foreground">
              {booking.reference} · {booking.serviceTitle} · {hours(booking.durationMinutes)}
            </p>
            <p className="tnum mt-0.5 text-[12px] text-muted-foreground">
              Currently {prettyDate(booking.date)} at {time12h(booking.startTime)}
            </p>
          </div>

          <Field label="New date">
            <input
              type="date"
              className={inputCls}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPicked(null);
              }}
            />
          </Field>

          <Group label="Available times">
            {!slots ? (
              <p className="text-[12.5px] text-muted-foreground">Checking…</p>
            ) : slots.length === 0 ? (
              <p className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3 py-2.5 text-[12.5px] text-muted-foreground">
                Nothing open that day for a {hours(booking.durationMinutes)} job. Try another date.
              </p>
            ) : (
              <SlotGrid slots={slots} value={picked} onPick={setPicked} />
            )}
          </Group>

          {error && <ErrorNote>{error}</ErrorNote>}
        </>
      )}
    </EditorModal>
  );
}
