import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { Check, Clock, TriangleAlert } from "lucide-react";

import {
  createAppointment,
  getBookingFormOptions,
  getOpenSlots,
} from "@/lib/api/appointments.functions";
import { EditorModal, FieldRow } from "./EditorModal";
import { TabBar } from "./TabBar";
import { Button, ErrorNote, Field, Select, Toggle, hours, inputCls, money, time12h } from "./ui";

type Options = Awaited<ReturnType<typeof getBookingFormOptions>>;

type Draft = {
  /** "" = a new customer typed in below. */
  clientId: string;
  name: string;
  email: string;
  phone: string;
  serviceId: string;
  addOnIds: string[];
  location: "mobile" | "shop";
  address: string;
  date: string;
  startTime: string;
  /** Typed time rather than an open slot — skips the availability check. */
  customTime: boolean;
  make: string;
  model: string;
  year: string;
  color: string;
  notes: string;
  overrideOn: boolean;
  price: number;
  sendConfirmation: boolean;
};

function blankDraft(serviceId = ""): Draft {
  return {
    clientId: "",
    name: "",
    email: "",
    phone: "",
    serviceId,
    addOnIds: [],
    location: "shop",
    address: "",
    // The browser's own date, in the YYYY-MM-DD shape the input wants.
    date: new Date().toLocaleDateString("en-CA"),
    startTime: "",
    customTime: false,
    make: "",
    model: "",
    year: "",
    color: "",
    notes: "",
    overrideOn: false,
    price: 0,
    sendConfirmation: true,
  };
}

// --------------------------------------------------------------------------
// Booking-form pieces. The kit has no chip-toggle, slot grid or price summary,
// and both this dialog and the Edit/Reschedule dialogs on the Appointments
// page need the same ones, so they live here (exported) rather than being
// copied into two files that drift apart.
// --------------------------------------------------------------------------

/** A labelled group that isn't a <label> — clicking the caption must not
    fire the first button inside it. */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-[12.5px] font-medium text-foreground/85">{label}</span>
      {children}
    </div>
  );
}

/**
 * A titled block inside a long dialog. Long forms read as a few short ones
 * when they're split by a hairline and a plain heading, the way the
 * reference kits group a record's fields.
 */
export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-[var(--line-1)] pt-5 first:border-0 first:pt-0">
      <div className="mb-3.5">
        <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
        {description && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/** Pill that toggles one option on or off (add-ons). */
export function ChoiceChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
        on
          ? "bg-primary/12 text-primary ring-primary/35"
          : "bg-[var(--card)] text-muted-foreground shadow-[var(--edge-light)] ring-[var(--line-2)] hover:text-foreground hover:ring-[var(--line-3)]"
      }`}
    >
      {on && <Check className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}

/** Grid of open start times. The picked one takes the accent. */
export function SlotGrid({
  slots,
  value,
  onPick,
}: {
  slots: { startTime: string }[];
  value: string | null;
  onPick: (startTime: string) => void;
}) {
  return (
    <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain p-px sm:grid-cols-4">
      {slots.map((s) => {
        const on = value === s.startTime;
        return (
          <button
            key={s.startTime}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(s.startTime)}
            className={`tnum h-9 rounded-full text-[12.5px] font-medium ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              on
                ? "bg-primary text-primary-foreground ring-transparent"
                : "bg-[var(--card)] text-foreground shadow-[var(--edge-light)] ring-[var(--line-2)] hover:bg-[var(--fill-2)] hover:ring-[var(--line-3)]"
            }`}
          >
            {time12h(s.startTime)}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Live price for a booking form, with the custom-price override. Shown
 * before saving so the effect of a change is visible before it's committed.
 */
export function PriceBox({
  label,
  computed,
  minutes,
  overrideOn,
  price,
  onOverride,
  onPrice,
}: {
  label: string;
  computed: number;
  minutes: number;
  overrideOn: boolean;
  price: number;
  onOverride: (next: boolean) => void;
  onPrice: (next: number) => void;
}) {
  return (
    <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12px] text-muted-foreground">{label}</p>
          <p className="tnum mt-1 text-[26px] font-semibold leading-none tracking-[-0.035em] text-foreground">
            {money(overrideOn ? price : computed)}
          </p>
        </div>
        <span className="tnum inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <Clock className="h-3.5 w-3.5" />
          {hours(minutes)} of calendar time
        </span>
      </div>
      {overrideOn && (
        <p className="tnum mt-2 text-[11.5px] text-muted-foreground">
          Catalog price is {money(computed)}
        </p>
      )}

      <div className="mt-4 border-t border-[var(--line-1)] pt-4">
        <Toggle
          checked={overrideOn}
          onChange={onOverride}
          label="Charge a custom price for this job"
          hint="Replaces the catalog price on this booking only."
        />
        {overrideOn && (
          <div className="mt-3 sm:pl-14">
            <input
              type="number"
              min={0}
              step="1"
              aria-label="Custom price"
              className={`${inputCls} tnum`}
              value={price}
              onChange={(e) => onPrice(Number(e.target.value))}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Book a job by hand — a phone call, a walk-in, a regular. Offers the same
 * open slots a customer would see, or a custom time that overrides them.
 */
export function NewAppointmentDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (bookingId: string) => void;
}) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [draft, setDraft] = useState<Draft>(blankDraft());
  const [slots, setSlots] = useState<{ startTime: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A fresh form and fresh options on every open — prices and the customer
  // list may have changed since last time.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setOpts(null);
    getBookingFormOptions()
      .then((o) => {
        setOpts(o);
        setDraft(blankDraft(o.services[0]?.id ?? ""));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the form."));
  }, [open]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const addOnKey = draft.addOnIds.join(",");

  // Open times depend on the day, the job's length and mobile vs shop hours.
  useEffect(() => {
    if (!open || !draft.serviceId || !draft.date) return;
    let cancelled = false;
    setSlots(null);
    getOpenSlots({
      data: {
        date: draft.date,
        serviceId: draft.serviceId,
        addOnIds: draft.addOnIds,
        location: draft.location,
      },
    })
      .then((r) => {
        if (cancelled) return;
        setSlots(r.slots);
        // A picked slot that no longer fits (longer job, other day) is dropped
        // rather than silently submitted.
        setDraft((d) =>
          d.customTime || r.slots.some((s) => s.startTime === d.startTime)
            ? d
            : { ...d, startTime: "" },
        );
      })
      .catch(() => !cancelled && setSlots([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft.date, draft.serviceId, addOnKey, draft.location]);

  const svc = opts?.services.find((s) => s.id === draft.serviceId);
  const picked = opts?.addOns.filter((a) => draft.addOnIds.includes(a.id)) ?? [];
  const travel = draft.location === "mobile" ? (opts?.travelFee ?? 0) : 0;
  const computed = (svc?.priceValue ?? 0) + picked.reduce((s, a) => s + a.price, 0) + travel;
  const minutes =
    (svc?.durationMinutes ?? 0) + picked.reduce((s, a) => s + a.durationMinutes, 0);
  const existing = opts?.clients.find((c) => c.id === draft.clientId);
  const hasEmail = draft.clientId ? !!existing?.email : !!draft.email.trim();

  const submit = async () => {
    setError(null);
    if (!draft.clientId && !draft.name.trim()) {
      setError("Enter the customer's name, or pick an existing customer.");
      return;
    }
    if (!draft.serviceId) {
      setError("Pick a package.");
      return;
    }
    if (!draft.startTime) {
      setError("Pick a time.");
      return;
    }
    if (draft.location === "mobile" && draft.address.trim().length < 5) {
      setError("Add the address for a mobile job.");
      return;
    }
    setBusy(true);
    try {
      const res = await createAppointment({
        data: {
          clientId: draft.clientId || undefined,
          name: draft.name.trim(),
          email: draft.email.trim(),
          phone: draft.phone.trim(),
          date: draft.date,
          startTime: draft.startTime,
          serviceId: draft.serviceId,
          addOnIds: draft.addOnIds,
          location: draft.location,
          address: draft.location === "mobile" ? draft.address.trim() : undefined,
          vehicle: {
            make: draft.make.trim(),
            model: draft.model.trim(),
            year: draft.year.trim(),
            color: draft.color.trim(),
          },
          notes: draft.notes.trim() || undefined,
          priceOverride: draft.overrideOn ? draft.price : undefined,
          force: draft.customTime,
          sendConfirmation: draft.sendConfirmation && hasEmail,
        },
      });
      onCreated(res.booking.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the appointment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <EditorModal
      open={open}
      onClose={onClose}
      width="lg"
      title="New appointment"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!opts} onClick={submit}>
            Create appointment
          </Button>
        </>
      }
    >
      {!opts ? (
        error ? (
          <ErrorNote>{error}</ErrorNote>
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Loading the form…</p>
        )
      ) : (
        <>
          <FormSection title="Customer" description="Pick someone on file, or add them as you book.">
            <Field label="Customer">
              <Select value={draft.clientId} onChange={(e) => set({ clientId: e.target.value })}>
                <option value="">+ New customer</option>
                {opts.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.phone ? ` · ${c.phone}` : c.email ? ` · ${c.email}` : ""}
                  </option>
                ))}
              </Select>
            </Field>

            {!draft.clientId && (
              <>
                <FieldRow>
                  <Field label="Name">
                    <input
                      className={inputCls}
                      value={draft.name}
                      maxLength={120}
                      autoComplete="off"
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  </Field>
                  <Field label="Phone">
                    <input
                      className={inputCls}
                      type="tel"
                      value={draft.phone}
                      maxLength={30}
                      onChange={(e) => set({ phone: e.target.value })}
                    />
                  </Field>
                </FieldRow>
                <Field label="Email" hint="Optional. Without one, no confirmation email is sent.">
                  <input
                    className={inputCls}
                    type="email"
                    value={draft.email}
                    maxLength={255}
                    onChange={(e) => set({ email: e.target.value })}
                  />
                </Field>
              </>
            )}
          </FormSection>

          <FormSection title="Service">
            <Field label="Package">
              <Select value={draft.serviceId} onChange={(e) => set({ serviceId: e.target.value })}>
                {opts.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} — ${s.priceValue}
                  </option>
                ))}
              </Select>
            </Field>

            {opts.addOns.length > 0 && (
              <Group label="Add-ons">
                <div className="flex flex-wrap gap-1.5">
                  {opts.addOns.map((a) => {
                    const on = draft.addOnIds.includes(a.id);
                    return (
                      <ChoiceChip
                        key={a.id}
                        on={on}
                        onClick={() =>
                          set({
                            addOnIds: on
                              ? draft.addOnIds.filter((x) => x !== a.id)
                              : [...draft.addOnIds, a.id],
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
            )}
          </FormSection>

          <FormSection title="When and where">
            <Group label="Where">
              <TabBar
                layoutId="new-appt-where"
                size="sm"
                value={draft.location}
                onChange={(v) => set({ location: v })}
                tabs={[
                  { value: "shop" as const, label: "At the shop" },
                  { value: "mobile" as const, label: `Mobile (+$${opts.travelFee})` },
                ]}
              />
            </Group>
            {draft.location === "mobile" && (
              <Field label="Address">
                <input
                  className={inputCls}
                  value={draft.address}
                  maxLength={200}
                  onChange={(e) => set({ address: e.target.value })}
                />
              </Field>
            )}

            <Field label="Date">
              <input
                type="date"
                className={inputCls}
                value={draft.date}
                onChange={(e) => set({ date: e.target.value })}
              />
            </Field>

            <Group label="Time">
              {draft.customTime ? (
                <>
                  <input
                    type="time"
                    step={300}
                    aria-label="Custom start time"
                    className={inputCls}
                    value={draft.startTime}
                    onChange={(e) => set({ startTime: e.target.value })}
                  />
                  <p className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--warning)]">
                    <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                    A custom time skips the availability check, so it can fall outside your hours or
                    overlap another job.
                  </p>
                  <button
                    type="button"
                    className="mt-1.5 text-[12.5px] font-medium text-primary hover:underline"
                    onClick={() => set({ customTime: false, startTime: "" })}
                  >
                    Back to open times
                  </button>
                </>
              ) : (
                <>
                  {!slots ? (
                    <p className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3 py-2.5 text-[12.5px] text-muted-foreground">
                      Checking open times…
                    </p>
                  ) : slots.length === 0 ? (
                    <p className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3 py-2.5 text-[12.5px] text-muted-foreground">
                      Nothing open that day for a {hours(minutes)} job. Try another date, or use a
                      custom time.
                    </p>
                  ) : (
                    <SlotGrid
                      slots={slots}
                      value={draft.startTime}
                      onPick={(t) => set({ startTime: t })}
                    />
                  )}
                  <button
                    type="button"
                    className="mt-2 text-[12.5px] font-medium text-primary hover:underline"
                    onClick={() => set({ customTime: true, startTime: draft.startTime || "09:00" })}
                  >
                    Use a custom time instead
                  </button>
                </>
              )}
            </Group>
          </FormSection>

          <FormSection title="Vehicle">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Make">
                <input
                  className={inputCls}
                  value={draft.make}
                  maxLength={40}
                  onChange={(e) => set({ make: e.target.value })}
                />
              </Field>
              <Field label="Model">
                <input
                  className={inputCls}
                  value={draft.model}
                  maxLength={40}
                  onChange={(e) => set({ model: e.target.value })}
                />
              </Field>
              <Field label="Year">
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={draft.year}
                  maxLength={4}
                  onChange={(e) => set({ year: e.target.value })}
                />
              </Field>
              <Field label="Colour">
                <input
                  className={inputCls}
                  value={draft.color}
                  maxLength={30}
                  onChange={(e) => set({ color: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Notes">
              <textarea
                className={`${inputCls} min-h-[70px] resize-y`}
                value={draft.notes}
                maxLength={1000}
                placeholder="Gate code, pet hair, anything to know before arriving…"
                onChange={(e) => set({ notes: e.target.value })}
              />
            </Field>
          </FormSection>

          <FormSection title="Price and confirmation">
            <PriceBox
              label="Price"
              computed={computed}
              minutes={minutes}
              overrideOn={draft.overrideOn}
              price={draft.price}
              onOverride={(next) =>
                set({
                  overrideOn: next,
                  price: next ? computed : draft.price,
                })
              }
              onPrice={(next) => set({ price: next })}
            />

            <Toggle
              checked={draft.sendConfirmation && hasEmail}
              disabled={!hasEmail}
              onChange={(next) => set({ sendConfirmation: next })}
              label="Email the customer a confirmation"
              hint={hasEmail ? undefined : "No email on file, so there's nowhere to send one."}
            />
          </FormSection>

          <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>
        </>
      )}
    </EditorModal>
  );
}
