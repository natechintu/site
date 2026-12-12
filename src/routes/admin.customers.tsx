import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import {
  CalendarDays,
  ChevronRight,
  DollarSign,
  Mail,
  Pencil,
  Phone,
  Plus,
  Repeat,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";

import {
  listAppointments,
  listCustomers,
  removeCustomer,
  saveCustomer,
} from "@/lib/api/admin.functions";
import { CsvImport } from "@/components/admin/CsvImport";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import {
  Avatar,
  Button,
  DetailField,
  DetailGroup,
  DetailPanel,
  EmptyState,
  ErrorNote,
  Field,
  PageHeader,
  SearchInput,
  Spinner,
  StatTile,
  StatusPill,
  TableWrap,
  Td,
  Th,
  Toolbar,
  inputCls,
  money,
  prettyDate,
  time12h,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/customers")({
  ...adminRoute,
  loader: adminLoader(() => Promise.all([listCustomers(), listAppointments()])),
  component: Customers,
});

type Row = Awaited<ReturnType<typeof listCustomers>>["clients"][number];
type Booking = Awaited<ReturnType<typeof listAppointments>>["bookings"][number];
type Draft = { id?: string; name: string; email: string; phone: string; notes: string };

const emptyDraft: Draft = { name: "", email: "", phone: "", notes: "" };

function Customers() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWith = async (given?: [Awaited<ReturnType<typeof listCustomers>>, Awaited<ReturnType<typeof listAppointments>>]) => {
    try {
      // Pull bookings too so a customer's history is one click away rather
      // than another round-trip when the panel opens.
      const [c, a] = (given ?? (await Promise.all([listCustomers(), listAppointments()])));
      setRows(c.clients);
      setBookings(a.bookings);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load customers.");
    }
  };
  const load = () => loadWith();

  usePreloaded(Route.useLoaderData(), loadWith);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows ?? [];
    return (rows ?? []).filter((c) =>
      [c.name, c.email, c.phone, c.notes].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [rows, query]);

  const open = rows?.find((c) => c.id === openId) ?? null;
  const history = useMemo(
    () =>
      bookings
        .filter((b) => b.clientId === openId)
        .sort((a, b) => `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`)),
    [bookings, openId],
  );

  // Headline figures from the list already loaded — no extra request. Who
  // comes back is the number that matters for a detailing business.
  const kpi = useMemo(() => {
    const month = new Date().toLocaleDateString("en-CA").slice(0, 7);
    const all = rows ?? [];
    const repeat = all.filter((c) => c.bookingCount >= 2).length;
    const newThisMonth = all.filter(
      (c) => new Date(c.createdAt).toLocaleDateString("en-CA").slice(0, 7) === month,
    ).length;
    const lifetime = all.reduce((s, c) => s + c.lifetimeValue, 0);
    return {
      total: all.length,
      repeat,
      repeatPct: all.length ? Math.round((repeat / all.length) * 100) : 0,
      newThisMonth,
      lifetime,
      average: all.length ? Math.round(lifetime / all.length) : 0,
    };
  }, [rows]);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      await saveCustomer({
        data: {
          id: draft.id,
          name: draft.name.trim(),
          email: draft.email.trim(),
          phone: draft.phone.trim(),
          notes: draft.notes.trim() || undefined,
        },
      });
      setDraft(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: Row) => {
    if (!confirm(`Delete ${row.name}? Their booking history stays.`)) return;
    setError(null);
    try {
      await removeCustomer({ data: { id: row.id } });
      setOpenId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete.");
    }
  };

  if (!rows && !error) return <Spinner label="Loading customers…" />;

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Open anyone to see their full history, contact details and notes."
        actions={
          <>
            <CsvImport onDone={load} />
            <Button variant="primary" onClick={() => setDraft({ ...emptyDraft })}>
              <Plus className="h-3.5 w-3.5" /> Add customer
            </Button>
          </>
        }
      />

      {!!rows?.length && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          <StatTile label="Customers" value={kpi.total} hint="on file" icon={Users} accent />
          <StatTile
            label="New this month"
            value={kpi.newThisMonth}
            hint={new Date().toLocaleDateString("en-US", { month: "long" })}
            icon={UserPlus}
          />
          <StatTile
            label="Repeat customers"
            value={kpi.repeat}
            hint={`${kpi.repeatPct}% booked more than once`}
            icon={Repeat}
          />
          <StatTile
            label="Lifetime value"
            value={money(kpi.lifetime)}
            hint={`${money(kpi.average)} per customer on average`}
            icon={DollarSign}
          />
        </div>
      )}

      <Toolbar>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search name, email, phone, notes…"
          className="w-full sm:w-80"
        />
        <p className="tnum ml-auto text-[12px] text-muted-foreground">
          {filtered.length} of {rows?.length ?? 0}
        </p>
      </Toolbar>

      {/* Page-level errors. While the edit dialog is open its own copy shows
          inside it instead, where it can actually be seen. */}
      <AnimatePresence>
        {error && !draft && (
          <div className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </AnimatePresence>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={rows?.length ? "No matches" : "No customers yet"}
          body={
            rows?.length
              ? "Try a different search."
              : "Anyone who books through the site is added here automatically."
          }
          action={
            <Button variant="primary" onClick={() => setDraft({ ...emptyDraft })}>
              <Plus className="h-3.5 w-3.5" /> Add one manually
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop and tablet: a table with the money column right-aligned. */}
          <div className="hidden md:block">
            <TableWrap>
              <table className="w-full min-w-[720px] border-separate border-spacing-0">
                <thead>
                  <tr>
                    <Th>Customer</Th>
                    <Th>Phone</Th>
                    <Th className="text-right">Bookings</Th>
                    <Th>Last visit</Th>
                    <Th className="text-right">Lifetime value</Th>
                  </tr>
                </thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {filtered.map((c) => (
                    <tr
                      key={c.id}
                      tabIndex={0}
                      onClick={() => setOpenId(c.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setOpenId(c.id);
                        }
                      }}
                      className="group cursor-pointer transition-colors hover:bg-[var(--fill-1)] focus-visible:bg-[var(--fill-2)] focus-visible:outline-none"
                    >
                      <Td className="border-b border-[var(--line-1)]">
                        <div className="flex items-center gap-3">
                          <Avatar name={c.name} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{c.name}</p>
                            <p className="truncate text-[11.5px] text-muted-foreground">{c.email}</p>
                          </div>
                        </div>
                      </Td>
                      <Td className="tnum whitespace-nowrap border-b border-[var(--line-1)] text-muted-foreground">
                        {c.phone || "—"}
                      </Td>
                      <Td className="tnum border-b border-[var(--line-1)] text-right text-foreground">
                        {c.bookingCount}
                      </Td>
                      <Td className="whitespace-nowrap border-b border-[var(--line-1)] text-muted-foreground">
                        {c.lastVisit ? prettyDate(c.lastVisit) : "—"}
                      </Td>
                      <Td className="border-b border-[var(--line-1)] text-right">
                        <span className="inline-flex items-center gap-2">
                          <span className="tnum font-semibold tracking-[-0.02em] text-foreground">
                            {money(c.lifetimeValue)}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40 transition-colors group-hover:text-foreground" />
                        </span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>

          {/* Phones: one grouped list. */}
          <div className="liquid-glass overflow-hidden rounded-[14px] md:hidden">
            {filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setOpenId(c.id)}
                className="flex w-full items-center gap-3 border-b border-[var(--line-1)] px-3.5 py-3 text-left transition-colors last:border-0 active:bg-[var(--fill-2)]"
              >
                <Avatar name={c.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-foreground">{c.name}</p>
                  <p className="truncate text-[12px] text-muted-foreground">{c.phone || c.email}</p>
                  {c.lastVisit && (
                    <p className="text-[11.5px] text-muted-foreground">Last visit {prettyDate(c.lastVisit)}</p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className="tnum text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                    {money(c.lifetimeValue)}
                  </p>
                  <p className="tnum text-[11px] text-muted-foreground">
                    {c.bookingCount} booking{c.bookingCount === 1 ? "" : "s"}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <DetailPanel
        open={!!open}
        onClose={() => setOpenId(null)}
        eyebrow={open ? `Customer since ${new Date(open.createdAt).toLocaleDateString()}` : ""}
        title={open?.name ?? ""}
        footer={
          open && (
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                className="flex-1 sm:flex-none"
                onClick={() =>
                  setDraft({
                    id: open.id,
                    name: open.name,
                    email: open.email,
                    phone: open.phone,
                    notes: open.notes ?? "",
                  })
                }
              >
                <Pencil className="h-3.5 w-3.5" /> Edit customer
              </Button>
              <Button variant="ghost" className="ml-auto" onClick={() => remove(open)}>
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </div>
          )
        }
      >
        {open && (
          <>
            {/* Three facts that sum the relationship up. */}
            <div className="mb-5 grid grid-cols-3 divide-x divide-[var(--line-1)] rounded-[14px] bg-[var(--fill-1)] py-3.5 ring-1 ring-inset ring-[var(--line-1)]">
              <PanelStat label="Lifetime value" value={money(open.lifetimeValue)} />
              <PanelStat label="Bookings" value={String(open.bookingCount)} />
              <PanelStat
                label="Last visit"
                value={open.lastVisit ? prettyDate(open.lastVisit).replace(/^\w+, /, "") : "—"}
              />
            </div>

            <DetailGroup title="Contact">
              <DetailField label="Email" icon={Mail}>
                <a href={`mailto:${open.email}`} className="break-all text-primary hover:underline">
                  {open.email}
                </a>
              </DetailField>
              <DetailField label="Phone" icon={Phone}>
                <a href={`tel:${open.phone}`} className="text-primary hover:underline">
                  {open.phone}
                </a>
              </DetailField>
              <DetailField label="Notes" icon={StickyNote}>
                {open.notes ? (
                  <span className="whitespace-pre-line">{open.notes}</span>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </DetailField>
            </DetailGroup>

            <DetailGroup title={`Booking history (${history.length})`}>
              {history.length === 0 ? (
                <p className="py-2 text-[13px] text-muted-foreground">
                  No bookings yet — added manually.
                </p>
              ) : (
                <div className="mt-2 overflow-hidden rounded-[12px] ring-1 ring-inset ring-[var(--line-1)]">
                  {history.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-start gap-3 border-b border-[var(--line-1)] bg-[var(--fill-1)] px-3.5 py-3 last:border-0"
                    >
                      <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[13px] font-medium text-foreground">
                            {b.serviceTitle}
                          </span>
                          <span className="tnum shrink-0 text-[13px] font-semibold text-foreground">
                            {money(b.totalPrice ?? 0)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="tnum text-[11.5px] text-muted-foreground">
                            {prettyDate(b.date)} · {time12h(b.startTime)}
                          </span>
                          <StatusPill status={b.status} />
                        </div>
                        {b.vehicle && (
                          <p className="mt-1 text-[11.5px] text-muted-foreground">
                            {b.vehicle.year} {b.vehicle.make} {b.vehicle.model} · {b.vehicle.color}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </DetailGroup>
          </>
        )}
      </DetailPanel>

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Edit customer" : "New customer"}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={save}>
              {draft?.id ? "Save changes" : "Add customer"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <Field label="Name">
              <input
                className={inputCls}
                value={draft.name}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <FieldRow>
              <Field label="Email">
                <input
                  className={inputCls}
                  type="email"
                  value={draft.email}
                  maxLength={255}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                />
              </Field>
              <Field label="Phone">
                <input
                  className={inputCls}
                  type="tel"
                  value={draft.phone}
                  maxLength={30}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                />
              </Field>
            </FieldRow>
            <Field label="Notes">
              <textarea
                className={`${inputCls} min-h-[90px] resize-y`}
                value={draft.notes}
                maxLength={1000}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Gate code, preferences, vehicle quirks…"
              />
            </Field>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>
          </>
        )}
      </EditorModal>
    </>
  );
}

/** One figure in the detail panel's summary strip. */
function PanelStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-3 text-center">
      <p className="tnum truncate text-[17px] font-semibold tracking-[-0.03em] text-foreground">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}
