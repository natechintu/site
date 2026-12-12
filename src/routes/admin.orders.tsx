import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import { Banknote, ChevronRight, Mail, Phone, Receipt, Wallet } from "lucide-react";

import { listOrders, recordPayment } from "@/lib/api/admin.functions";
import { TabBar } from "@/components/admin/TabBar";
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
  Section,
  Spinner,
  StatTile,
  StatusPill,
  Th,
  Td,
  Toolbar,
  inputCls,
  money,
  prettyDate,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/orders")({
  ...adminRoute,
  loader: adminLoader(() => listOrders()),
  component: Orders,
});

type Data = Awaited<ReturnType<typeof listOrders>>;
type Order = Data["orders"][number];
type PayStatus = "unpaid" | "partial" | "paid" | "refunded";

// Payment state as a dot colour on a neutral chip: a column of these reads as
// a calm list, with the one that needs attention (partial) standing out.
const payTone: Record<PayStatus, Tone> = {
  paid: "success",
  partial: "warning",
  unpaid: "neutral",
  refunded: "danger",
};

const PAY_LABEL: Record<PayStatus, string> = {
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  refunded: "Refunded",
};

function PayPill({ status }: { status: PayStatus }) {
  return <Badge tone={payTone[status] ?? "neutral"}>{PAY_LABEL[status] ?? status}</Badge>;
}

const FILTERS = ["all", "unpaid", "partial", "paid", "refunded"] as const;

function Orders() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | PayStatus>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const loadWith = async (given?: Awaited<ReturnType<typeof listOrders>>) => {
    try {
      setData((given ?? (await listOrders())));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load orders.");
    }
  };
  const load = () => loadWith();

  usePreloaded(Route.useLoaderData(), loadWith);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.orders ?? []).filter((o) => {
      if (filter !== "all" && o.paymentStatus !== filter) return false;
      if (!q) return true;
      return [o.reference, o.client?.name, o.serviceTitle].some((v) =>
        String(v ?? "").toLowerCase().includes(q),
      );
    });
  }, [data, query, filter]);

  // Tab counts. Display only: the same status test the filter above uses.
  const counts = useMemo(() => {
    const all = data?.orders ?? [];
    return {
      all: all.length,
      unpaid: all.filter((o) => o.paymentStatus === "unpaid").length,
      partial: all.filter((o) => o.paymentStatus === "partial").length,
      paid: all.filter((o) => o.paymentStatus === "paid").length,
      refunded: all.filter((o) => o.paymentStatus === "refunded").length,
    };
  }, [data]);

  const open = data?.orders.find((o) => o.id === openId) ?? null;

  if (!data && !error) return <Spinner label="Loading orders…" />;
  if (error) return <ErrorNote>{error}</ErrorNote>;

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle="Every booking as an itemised order. Record what you were paid, and add tips here."
      />

      {/* Three figures, so the third spans the row on phones rather than
          leaving a hole beside it. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <StatTile
          index={0}
          label="Collected"
          value={money(data!.totals.collected)}
          hint="fully paid orders"
          icon={Wallet}
          accent
        />
        <StatTile
          index={1}
          label="Outstanding"
          value={money(data!.totals.outstanding)}
          hint="still owed"
          icon={Receipt}
        />
        <div className="col-span-2 sm:col-span-1">
          <StatTile
            index={2}
            label="Tips"
            value={money(data!.totals.tips)}
            hint="on top of job totals"
            icon={Banknote}
          />
        </div>
      </div>

      <Toolbar className="mt-4">
        <div className="max-w-full overflow-x-auto">
          <TabBar
            layoutId="orders-filter"
            size="sm"
            value={filter}
            onChange={setFilter}
            tabs={FILTERS.map((f) => ({
              value: f,
              label: f === "all" ? "All" : PAY_LABEL[f],
              count: counts[f],
            }))}
          />
        </div>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search ref or customer…"
          className="w-full sm:ml-auto sm:w-64"
        />
      </Toolbar>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={data!.orders.length === 0 ? "No orders" : "No orders match"}
          body={
            data!.orders.length === 0
              ? "Orders appear here as soon as bookings come in."
              : "Try another tab, or clear the search."
          }
        />
      ) : (
        <Section flush>
          {/* Desktop and tablet: a dense table. Each row opens the order. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Order</Th>
                  <Th>Date</Th>
                  <Th>Service</Th>
                  <Th>Payment</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Balance</Th>
                  <Th className="w-8">
                    <span className="sr-only">Open</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => {
                  const cancelled = o.status === "cancelled";
                  return (
                    <tr
                      key={o.id}
                      tabIndex={0}
                      onClick={() => setOpenId(o.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setOpenId(o.id);
                        }
                      }}
                      className={`group cursor-pointer border-b border-[var(--line-1)] last:border-0 hover:bg-[var(--fill-1)] focus-visible:bg-[var(--fill-1)] focus-visible:outline-none ${
                        cancelled ? "text-muted-foreground" : ""
                      }`}
                    >
                      <Td className="py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className={`[&>span]:h-8 [&>span]:w-8 [&>span]:text-[11px] ${cancelled ? "opacity-55" : ""}`}>
                            <Avatar name={o.client?.name ?? "?"} />
                          </span>
                          <span className={`truncate font-medium ${cancelled ? "" : "text-foreground"}`}>
                            {o.client?.name ?? "—"}
                          </span>
                        </div>
                      </Td>
                      <Td className="py-2.5">
                        <span className="font-mono text-[11.5px] text-muted-foreground">{o.reference}</span>
                      </Td>
                      <Td className="tnum whitespace-nowrap py-2.5 text-muted-foreground">{prettyDate(o.date)}</Td>
                      <Td className="max-w-[200px] truncate py-2.5 text-muted-foreground">{o.serviceTitle}</Td>
                      <Td className="py-2.5">
                        <div className="flex items-center gap-1.5">
                          <PayPill status={o.paymentStatus as PayStatus} />
                          {cancelled && <span className="text-[11.5px] text-muted-foreground">Cancelled</span>}
                        </div>
                      </Td>
                      <Td className="tnum whitespace-nowrap py-2.5 text-right">
                        <span className={`font-semibold ${cancelled ? "line-through decoration-[var(--line-3)]" : "text-foreground"}`}>
                          {money(o.grandTotal)}
                        </span>
                        {o.tip > 0 && (
                          <span className="block text-[11px] text-muted-foreground">incl. {money(o.tip)} tip</span>
                        )}
                      </Td>
                      <Td className="tnum whitespace-nowrap py-2.5 text-right">
                        {o.balance > 0 && !cancelled ? (
                          <span className="font-medium text-[var(--warning)]">{money(o.balance)}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </Td>
                      <Td className="py-2.5 pl-0 pr-3">
                        <ChevronRight className="h-4 w-4 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Phones: a scannable row per order that opens the same panel. */}
          <ul className="md:hidden">
            {filtered.map((o) => {
              const cancelled = o.status === "cancelled";
              return (
                <li key={o.id} className="border-b border-[var(--line-1)] last:border-0">
                  <button
                    type="button"
                    onClick={() => setOpenId(o.id)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--fill-1)] focus-visible:bg-[var(--fill-1)] focus-visible:outline-none ${
                      cancelled ? "opacity-55" : ""
                    }`}
                  >
                    <Avatar name={o.client?.name ?? "?"} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-foreground">{o.client?.name ?? "—"}</p>
                      <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                        {prettyDate(o.date)} · {o.serviceTitle}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <PayPill status={o.paymentStatus as PayStatus} />
                        <span className="font-mono text-[10.5px] text-muted-foreground">{o.reference}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tnum text-[14px] font-semibold text-foreground">{money(o.grandTotal)}</p>
                      {o.balance > 0 && !cancelled && (
                        <p className="tnum text-[11px] text-[var(--warning)]">{money(o.balance)} due</p>
                      )}
                      {o.tip > 0 && (
                        <p className="tnum text-[11px] text-muted-foreground">tip {money(o.tip)}</p>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <OrderPanel order={open} onClose={() => setOpenId(null)} onSaved={load} />
    </>
  );
}

function OrderPanel({
  order,
  onClose,
  onSaved,
}: {
  order: Order | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [tip, setTip] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [paid, setPaid] = useState(0);
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState<PayStatus>("unpaid");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    setTip(order.tip);
    setDiscount(order.discount);
    setPaid(order.amountPaid);
    setMethod(order.paymentMethod ?? "");
    setStatus(order.paymentStatus as PayStatus);
    setErr(null);
  }, [order]);

  const newTotal = order ? order.subtotal - discount + tip : 0;

  const save = async () => {
    if (!order) return;
    setBusy(true);
    setErr(null);
    try {
      await recordPayment({
        data: {
          bookingId: order.id,
          tip,
          discount,
          amountPaid: paid,
          paymentStatus: status,
          paymentMethod: method.trim() || undefined,
        },
      });
      await onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const balance = newTotal - paid;

  return (
    <DetailPanel
      open={!!order}
      onClose={onClose}
      eyebrow={order ? `${order.reference} · ${prettyDate(order.date)}` : ""}
      title={order?.client?.name ?? ""}
      footer={
        order && (
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={save}>
              Save payment
            </Button>
          </div>
        )
      }
    >
      {order && (
        <>
          {/* Summary: the figure you came for, and where it stands. Updates
              live as the payment fields below change. */}
          <div className="mb-6 rounded-[14px] bg-[var(--card)] p-4 shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] text-muted-foreground">Order total</p>
                <p className="tnum mt-1 text-[28px] font-semibold leading-none tracking-[-0.035em] text-foreground">
                  {money(newTotal)}
                </p>
              </div>
              <PayPill status={status} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--line-1)] pt-3 text-[12px]">
              <div>
                <p className="text-muted-foreground">Received</p>
                <p className="tnum mt-0.5 text-[14px] font-medium text-foreground">{money(paid)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Balance</p>
                <p
                  className={`tnum mt-0.5 text-[14px] font-medium ${
                    balance > 0 && status !== "refunded" ? "text-[var(--warning)]" : "text-foreground"
                  }`}
                >
                  {money(Math.max(0, balance))}
                </p>
              </div>
            </div>
          </div>

          <DetailGroup title="Line items">
            <div className="mt-1.5 overflow-hidden rounded-[12px] ring-1 ring-inset ring-[var(--line-1)]">
              {order.lines.map((l, i) => (
                <div
                  key={i}
                  className="flex items-start justify-between gap-3 border-b border-[var(--line-1)] px-3.5 py-2.5 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-foreground">{l.label}</p>
                    {l.detail && (
                      <p className="text-[11.5px] text-muted-foreground">{l.detail}</p>
                    )}
                  </div>
                  <span
                    className={`tnum shrink-0 text-[13px] font-medium ${
                      l.amount < 0 ? "text-[var(--success)]" : "text-foreground"
                    }`}
                  >
                    {l.amount === 0 ? "—" : money(l.amount)}
                  </span>
                </div>
              ))}
              <div className="flex items-baseline justify-between bg-[var(--fill-1)] px-3.5 py-2.5">
                <span className="text-[13px] font-semibold text-foreground">Order total</span>
                <span className="tnum text-[15px] font-semibold text-primary">{money(newTotal)}</span>
              </div>
            </div>
          </DetailGroup>

          <DetailGroup title="Payment">
            <div className="mt-1.5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Tip ($)" hint="Adds to revenue.">
                  <input
                    className={`${inputCls} tnum`}
                    type="number"
                    min={0}
                    value={tip}
                    onChange={(e) => setTip(Math.max(0, Number(e.target.value)))}
                  />
                </Field>
                <Field label="Discount ($)">
                  <input
                    className={`${inputCls} tnum`}
                    type="number"
                    min={0}
                    value={discount}
                    onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))}
                  />
                </Field>
                <Field label="Amount received ($)">
                  <input
                    className={`${inputCls} tnum`}
                    type="number"
                    min={0}
                    value={paid}
                    onChange={(e) => setPaid(Math.max(0, Number(e.target.value)))}
                  />
                </Field>
                <Field label="Method">
                  <input
                    className={inputCls}
                    value={method}
                    placeholder="Cash, e-transfer…"
                    onChange={(e) => setMethod(e.target.value)}
                  />
                </Field>
              </div>

              <div>
                <p className="mb-1.5 text-[12.5px] font-medium text-foreground/85">Payment status</p>
                <TabBar
                  layoutId="order-pay-status"
                  size="sm"
                  value={status}
                  onChange={(s) => {
                    setStatus(s);
                    // Marking paid should fill the amount for you.
                    if (s === "paid") setPaid(newTotal);
                  }}
                  tabs={(["unpaid", "partial", "paid", "refunded"] as PayStatus[]).map((s) => ({
                    value: s,
                    label: PAY_LABEL[s],
                  }))}
                />
              </div>

              {newTotal - paid > 0 && status !== "refunded" && (
                <Badge variant="soft" tone="warning" className="tnum">
                  Balance outstanding: {money(newTotal - paid)}
                </Badge>
              )}
            </div>
          </DetailGroup>

          <DetailGroup title="Booking">
            <DetailField label="Service">{order.serviceTitle}</DetailField>
            <DetailField label="Status">
              <StatusPill status={order.status} />
            </DetailField>
            <DetailField label="Customer">
              <span className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{order.client?.email}</span>
              </span>
              {order.client?.phone && (
                <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
                  <Phone className="h-3.5 w-3.5 shrink-0" />
                  {order.client?.phone}
                </span>
              )}
            </DetailField>
          </DetailGroup>

          <AnimatePresence>{err && <ErrorNote>{err}</ErrorNote>}</AnimatePresence>
        </>
      )}
    </DetailPanel>
  );
}
