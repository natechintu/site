import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BanknoteArrowUp,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Copy,
  ExternalLink,
  HandCoins,
  Info,
  Link as LinkIcon,
  Receipt,
  RotateCcw,
  Wallet,
} from "lucide-react";

import { listOrders, recordPayment, sendInvoice } from "@/lib/api/admin.functions";
import { createBookingPaymentLink } from "@/lib/api/finance.functions";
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
  Section,
  Select,
  Spinner,
  StatTile,
  SuccessNote,
  Th,
  Td,
  Toolbar,
  inputCls,
  money,
  prettyDate,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/payments")({
  ...adminRoute,
  loader: adminLoader(() => listOrders()),
  component: Payments,
});

type Data = Awaited<ReturnType<typeof listOrders>>;
type Order = Data["orders"][number];

const FILTERS = ["outstanding", "paid", "refunded", "all"] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_LABEL: Record<Filter, string> = {
  outstanding: "Owed",
  paid: "Paid",
  refunded: "Refunded",
  all: "Everything",
};

// Payment state as the dot on a neutral chip (tokens only, so it reads in
// light mode too). Partial is the one that wants attention.
const STATUS_TONE: Record<string, Tone> = {
  paid: "success",
  partial: "warning",
  unpaid: "neutral",
  refunded: "info",
};

const STATUS_LABEL: Record<string, string> = {
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  refunded: "Refunded",
};

const METHODS = ["Cash", "E-transfer", "Card", "Cheque", "Other"];

function Payments() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("outstanding");
  const [taking, setTaking] = useState<Order | null>(null);
  const [form, setForm] = useState({ amount: "", method: "Cash", tip: "" });
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [link, setLink] = useState<{ reference: string; url: string } | null>(null);

  /** Create a hosted Stripe link for the outstanding balance. */
  const [invoicing, setInvoicing] = useState<string | null>(null);

  /**
   * Email the customer an itemised invoice.
   *
   * Available whether or not there's a balance: a paid job still wants a
   * receipt, and the same email covers both — it says "paid in full" instead
   * of showing a Pay button.
   */
  const emailInvoice = async (o: Order) => {
    setInvoicing(o.id);
    setError(null);
    try {
      const res = await sendInvoice({ data: { bookingId: o.id } });
      setOk(
        res.balance > 0
          ? `Invoice sent to ${res.to}${res.hasPayLink ? " with a payment link." : "."}`
          : `Receipt sent to ${res.to}.`,
      );
      setTimeout(() => setOk(null), 4000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the invoice.");
    } finally {
      setInvoicing(null);
    }
  };

  const makeLink = async (o: Order) => {
    setLinking(o.id);
    setError(null);
    try {
      const res = await createBookingPaymentLink({ data: { bookingId: o.id } });
      setLink({ reference: o.reference, url: res.url });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't create a payment link. Check Stripe under Integrations.",
      );
    } finally {
      setLinking(null);
    }
  };

  const loadWith = useCallback(async (given?: Awaited<ReturnType<typeof listOrders>>) => {
    try {
      setData((given ?? (await listOrders())));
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

  const shown = useMemo(() => {
    if (!data) return [];
    const live = data.orders.filter((o) => o.status !== "cancelled");
    if (filter === "all") return data.orders;
    if (filter === "paid") return live.filter((o) => o.paymentStatus === "paid");
    if (filter === "refunded") return data.orders.filter((o) => o.paymentStatus === "refunded");
    return live.filter((o) => o.paymentStatus !== "paid" && o.paymentStatus !== "refunded");
  }, [data, filter]);

  // Tab counts, display only — each mirrors its branch in `shown` above.
  const counts = useMemo(() => {
    if (!data) return { outstanding: 0, paid: 0, refunded: 0, all: 0 };
    const live = data.orders.filter((o) => o.status !== "cancelled");
    return {
      outstanding: live.filter((o) => o.paymentStatus !== "paid" && o.paymentStatus !== "refunded").length,
      paid: live.filter((o) => o.paymentStatus === "paid").length,
      refunded: data.orders.filter((o) => o.paymentStatus === "refunded").length,
      all: data.orders.length,
    };
  }, [data]);

  const openTake = (o: Order) => {
    setTaking(o);
    setForm({ amount: String(o.balance || o.grandTotal), method: o.paymentMethod || "Cash", tip: "" });
    setError(null);
  };

  const take = async () => {
    if (!taking) return;
    const amount = Number(form.amount);
    const tip = form.tip ? Number(form.tip) : undefined;
    if (!Number.isFinite(amount) || amount < 0) return setError("Enter a valid amount.");

    setSaving(true);
    setError(null);
    try {
      const alreadyPaid = taking.amountPaid ?? 0;
      const nowPaid = alreadyPaid + amount;
      // The tip raises the grand total, so decide paid/partial against the
      // total this payment is actually settling.
      const target = taking.grandTotal + (tip ?? 0);

      await recordPayment({
        data: {
          bookingId: taking.id,
          amountPaid: nowPaid,
          tip: tip !== undefined ? (taking.tip ?? 0) + tip : undefined,
          paymentMethod: form.method,
          paymentStatus: nowPaid >= target - 0.005 ? "paid" : nowPaid > 0 ? "partial" : "unpaid",
        },
      });
      setTaking(null);
      flash(`Recorded ${money(amount)}${tip ? ` + ${money(tip)} tip` : ""}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record it.");
    } finally {
      setSaving(false);
    }
  };

  const markRefunded = async (o: Order) => {
    if (!confirm(`Mark ${o.reference} as refunded? This does not move any real money.`)) return;
    try {
      await recordPayment({ data: { bookingId: o.id, paymentStatus: "refunded" } });
      flash("Marked refunded.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update it.");
    }
  };

  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading payments…" />;

  const t = data.totals;
  const overdueCount = data.orders.filter(
    (o) => o.status === "completed" && o.paymentStatus !== "paid" && o.paymentStatus !== "refunded",
  ).length;

  /**
   * The row's actions, shared by the table and the phone rows so the two
   * can never offer different things. Conditions are unchanged from the
   * original single-list layout.
   */
  const actions = (o: Order) => (
    <>
      {o.status !== "cancelled" && o.paymentStatus !== "refunded" && (
        <Button size="sm" variant={o.balance > 0 ? "primary" : "outline"} onClick={() => openTake(o)}>
          <BanknoteArrowUp className="h-3.5 w-3.5" />
          {o.balance > 0 ? "Take payment" : "Adjust"}
        </Button>
      )}
      {o.status !== "cancelled" && o.balance > 0 && o.paymentStatus !== "refunded" && (
        <IconButton
          size="sm"
          label={`Create a card payment link for ${o.reference}`}
          onClick={() => makeLink(o)}
          disabled={linking === o.id}
        >
          <LinkIcon className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {o.status !== "cancelled" && (
        <IconButton
          size="sm"
          label={`Email an invoice for ${o.reference}`}
          onClick={() => emailInvoice(o)}
          disabled={invoicing === o.id}
        >
          <Receipt className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {o.paymentStatus === "paid" && (
        <IconButton size="sm" label={`Mark ${o.reference} refunded`} onClick={() => markRefunded(o)}>
          <RotateCcw className="h-3.5 w-3.5" />
        </IconButton>
      )}
    </>
  );

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="What you've collected and what's still owed. Recording a payment here updates the job, the Orders invoice and the Finance totals together."
      />

      <AnimatePresence>
        {ok && (
          <div className="mb-4">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>
      {error && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <StatTile index={0} label="Collected" value={money(t.collected)} hint="fully paid jobs" icon={Wallet} accent />
        <StatTile index={1} label="Outstanding" value={money(t.outstanding)} hint="still to come in" icon={Clock3} />
        <StatTile index={2} label="Tips" value={money(t.tips)} hint="on top of job totals" icon={HandCoins} />
        <StatTile
          index={3}
          label="Done but unpaid"
          value={overdueCount}
          hint={overdueCount ? "worth chasing" : "nothing outstanding"}
          icon={CircleDollarSign}
        />
      </div>

      <Toolbar className="mt-4">
        <TabBar
          layoutId="payments-filter"
          size="sm"
          value={filter}
          onChange={setFilter}
          tabs={FILTERS.map((f) => ({ value: f, label: FILTER_LABEL[f], count: counts[f] }))}
        />
      </Toolbar>

      {shown.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={filter === "outstanding" ? "Nothing outstanding" : "Nothing here"}
          body={
            filter === "outstanding"
              ? "Every job that isn't cancelled has been paid in full. Good place to be."
              : "No jobs match this filter yet."
          }
        />
      ) : (
        <Section flush>
          {/* Desktop: a dense table with the actions at the end of each row. */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th>Ref</Th>
                  <Th>Date</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Owed</Th>
                  <Th className="text-right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {shown.map((o) => (
                    <motion.tr
                      key={o.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className={`border-b border-[var(--line-1)] last:border-0 hover:bg-[var(--fill-1)] ${
                        o.status === "cancelled" ? "opacity-55" : ""
                      }`}
                    >
                      <Td className="max-w-[260px] py-2.5">
                        <p className="truncate font-medium text-foreground">{o.client?.name ?? "Unknown"}</p>
                        <p className="truncate text-[11.5px] text-muted-foreground">{o.serviceTitle}</p>
                      </Td>
                      <Td className="py-2.5">
                        <span className="font-mono text-[11.5px] text-muted-foreground">{o.reference}</span>
                      </Td>
                      <Td className="tnum whitespace-nowrap py-2.5 text-muted-foreground">{prettyDate(o.date)}</Td>
                      <Td className="py-2.5">
                        <Badge tone={STATUS_TONE[o.paymentStatus] ?? "neutral"}>
                          {STATUS_LABEL[o.paymentStatus] ?? o.paymentStatus}
                        </Badge>
                      </Td>
                      <Td className="tnum whitespace-nowrap py-2.5 text-right font-semibold text-foreground">
                        {money(o.grandTotal)}
                      </Td>
                      <Td className="tnum whitespace-nowrap py-2.5 text-right">
                        {o.balance > 0 && o.paymentStatus !== "refunded" ? (
                          <span className="font-medium text-[var(--warning)]">{money(o.balance)}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </Td>
                      <Td className="py-2 pr-3">
                        <div className="flex items-center justify-end gap-1">{actions(o)}</div>
                      </Td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>

          {/* Phones and tablets: summary on top, actions underneath, so the
              buttons get a full-width row instead of squeezing the name. */}
          <ul className="lg:hidden">
            <AnimatePresence initial={false}>
              {shown.map((o) => (
                <motion.li
                  key={o.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className={`border-b border-[var(--line-1)] px-4 py-3 last:border-0 ${
                    o.status === "cancelled" ? "opacity-55" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-foreground">
                        {o.client?.name ?? "Unknown"}
                      </p>
                      <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                        {prettyDate(o.date)} · {o.serviceTitle}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <Badge tone={STATUS_TONE[o.paymentStatus] ?? "neutral"}>
                          {STATUS_LABEL[o.paymentStatus] ?? o.paymentStatus}
                        </Badge>
                        <span className="font-mono text-[10.5px] text-muted-foreground">{o.reference}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tnum text-[14px] font-semibold text-foreground">{money(o.grandTotal)}</p>
                      {o.balance > 0 && o.paymentStatus !== "refunded" && (
                        <p className="tnum text-[11px] text-[var(--warning)]">{money(o.balance)} owed</p>
                      )}
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1">{actions(o)}</div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </Section>
      )}

      <Section className="mt-4">
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
            <Info className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold tracking-[-0.012em] text-foreground">Taking money online</p>
            <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-muted-foreground">
              Everything here is a record of payments you collect yourself — cash, e-transfer, or a card
              reader. The site does not charge cards or hold deposits, and nothing on this page moves
              real money. Card payments and deposits at booking time would need a Stripe or Square
              account wired in; ask and it can be added.
            </p>
          </div>
        </div>
      </Section>

      {/* Payment link result. Shown rather than auto-copied so it's obvious
          what's being sent to the customer. */}
      <EditorModal
        open={!!link}
        onClose={() => setLink(null)}
        title={`Payment link for ${link?.reference ?? ""}`}
        footer={<Button onClick={() => setLink(null)}>Done</Button>}
      >
        {link && (
          <>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              Send this to the customer. Stripe hosts the page and takes the card — nothing
              sensitive touches this site. Mark the job paid here once the money lands.
            </p>
            <div className="flex gap-2">
              <input
                readOnly
                value={link.url}
                className={`${inputCls} font-mono text-[12px]`}
                onFocus={(e) => e.target.select()}
              />
              <Button
                onClick={() => {
                  void navigator.clipboard?.writeText(link.url);
                  flash("Link copied.");
                }}
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
            </div>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-primary hover:underline"
            >
              Open it yourself <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </>
        )}
      </EditorModal>

      <EditorModal
        open={!!taking}
        onClose={() => setTaking(null)}
        title={`Payment for ${taking?.reference ?? ""}`}
        footer={
          <>
            <Button onClick={() => setTaking(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={take}>
              Record payment
            </Button>
          </>
        }
      >
        {taking && (
          <>
            {/* What this job stands at before the payment, as a short receipt. */}
            <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-4 py-3">
              <p className="mb-2 truncate text-[12px] text-muted-foreground">
                {taking.client?.name ?? "Unknown"} · {taking.serviceTitle} · {prettyDate(taking.date)}
              </p>
              <Row label="Job total" value={money(taking.grandTotal)} />
              {taking.amountPaid > 0 && <Row label="Already paid" value={money(taking.amountPaid)} />}
              <div className="mt-1.5 border-t border-[var(--line-1)] pt-1.5">
                <Row label="Outstanding" value={money(taking.balance)} strong />
              </div>
            </div>

            <FieldRow>
              <Field label="Amount received">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={`${inputCls} tnum`}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </Field>
              <Field label="Method">
                <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                  {METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
            </FieldRow>

            <Field label="Tip" hint="Optional — added on top of the job total">
              <input
                type="number"
                min={0}
                step="0.01"
                className={`${inputCls} tnum`}
                value={form.tip}
                onChange={(e) => setForm({ ...form, tip: e.target.value })}
              />
            </Field>
          </>
        )}
      </EditorModal>
    </>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between py-0.5 text-[13px]">
      <span className={strong ? "font-medium text-foreground" : "text-muted-foreground"}>{label}</span>
      <span className={`tnum ${strong ? "text-[15px] font-semibold text-foreground" : "text-foreground"}`}>
        {value}
      </span>
    </div>
  );
}
