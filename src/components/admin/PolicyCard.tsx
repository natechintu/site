import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, MessageSquareQuote } from "lucide-react";

import { getPolicy, savePolicy } from "@/lib/api/admin.functions";
import { describePolicy, depositFor } from "@/lib/policy";
import { SaveStatus, SectionLoading, UnitInput } from "@/components/admin/ScheduleCard";
import {
  Button,
  ErrorNote,
  Field,
  Section,
  Select,
  SettingsRow,
  Toggle,
} from "@/components/admin/ui";

type Policy = Awaited<ReturnType<typeof getPolicy>>;

/**
 * Deposits and the cancellation policy.
 *
 * Deliberately its own card and its own save: these are the settings that
 * decide what a customer is charged, and they should not ride along with a
 * change to the shop's phone number.
 */
export function PolicyCard() {
  const [p, setP] = useState<Policy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPolicy()
      .then(setP)
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the policy."));
  }, []);

  if (!p && !error) return <SectionLoading title="Deposits & cancellation" label="Loading policy…" />;
  if (!p)
    return (
      <Section title="Deposits & cancellation">
        <ErrorNote>{error}</ErrorNote>
      </Section>
    );

  const set = <K extends keyof Policy>(k: K, v: Policy[K]) => setP({ ...p, [k]: v });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await savePolicy({
        data: {
          depositEnabled: p.depositEnabled,
          depositType: p.depositType,
          depositValue: p.depositValue,
          selfServiceEnabled: p.selfServiceEnabled,
          cancelFreeHours: p.cancelFreeHours,
          cancelFeeType: p.cancelFeeType,
          cancelFeeValue: p.cancelFeeValue,
          cancelLockHours: p.cancelLockHours,
          rescheduleMinHours: p.rescheduleMinHours,
        },
      });
      setOk("Policy saved.");
      setTimeout(() => setOk(null), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  // A worked example beats any amount of explanation.
  const sample = 200;
  const deposit = depositFor(p, sample);

  return (
    <Section
      title="Deposits & cancellation"
      description="What you take up front, and what happens when someone cancels late."
      footer={
        <>
          <SaveStatus ok={ok} error={error} idle="Changes apply to new bookings." />
          <Button variant="primary" loading={busy} onClick={save}>
            Save policy
          </Button>
        </>
      }
    >
      {!p.stripeReady && (
        <div className="mb-3 flex items-start gap-2.5 rounded-[12px] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-3 ring-1 ring-inset ring-[color-mix(in_srgb,var(--warning)_26%,transparent)]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
          <p className="text-[12.5px] leading-relaxed text-foreground">
            Stripe isn't connected, so deposits and fees can't be switched on yet — there'd be no
            way to take the money. Connect it under Integrations first.
          </p>
        </div>
      )}

      {/* ------------------------- deposits -------------------------- */}
      <SettingsRow
        label="Deposit"
        description="The customer gets a payment link on the confirmation screen and in their email. The balance is still due on the day."
      >
        <Toggle
          checked={p.depositEnabled}
          onChange={(v: boolean) => set("depositEnabled", v)}
          disabled={!p.stripeReady}
          label="Take a deposit at booking"
        />

        <AnimatePresence initial={false}>
          {p.depositEnabled && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.2 }}
              className="mt-4 grid gap-3 sm:grid-cols-2"
            >
              <Field label="Deposit type">
                <Select
                  value={p.depositType}
                  onChange={(e) => set("depositType", e.target.value as "percent" | "fixed")}
                >
                  <option value="percent">Percentage of the total</option>
                  <option value="fixed">Fixed amount</option>
                </Select>
              </Field>
              <Field
                label="Deposit"
                hint={`A $${sample} job would take ${deposit === 0 ? "nothing" : `$${deposit}`} up front.`}
              >
                <UnitInput
                  className="max-w-none"
                  unit={p.depositType === "percent" ? "%" : undefined}
                  prefix={p.depositType === "percent" ? undefined : "$"}
                  min={0}
                  max={p.depositType === "percent" ? 100 : undefined}
                  value={p.depositValue}
                  onChange={(e) => set("depositValue", Number(e.target.value))}
                />
              </Field>
            </motion.div>
          )}
        </AnimatePresence>
      </SettingsRow>

      {/* ---------------------- self-service ------------------------- */}
      <SettingsRow
        label="Self-service changes"
        description="Each confirmation carries a private link to their booking. Switch this off and the link only shows the details."
      >
        <Toggle
          checked={p.selfServiceEnabled}
          onChange={(v: boolean) => set("selfServiceEnabled", v)}
          label="Let customers change or cancel their own booking"
        />
      </SettingsRow>

      {p.selfServiceEnabled && (
        <>
          <SettingsRow
            label="Free cancellation"
            description="Up to this many hours before. Cancel earlier than this and there's nothing to pay."
          >
            <UnitInput
              unit="hours"
              aria-label="Free cancellation up to this many hours before"
              min={0}
              value={p.cancelFreeHours}
              onChange={(e) => set("cancelFreeHours", Number(e.target.value))}
            />
          </SettingsRow>

          <SettingsRow
            label="Rescheduling"
            description="They can move a booking up to this many hours before. 0 = they can move it right up to the appointment."
          >
            <UnitInput
              unit="hours"
              aria-label="Can move a booking up to this many hours before"
              min={0}
              value={p.rescheduleMinHours}
              onChange={(e) => set("rescheduleMinHours", Number(e.target.value))}
            />
          </SettingsRow>

          <SettingsRow
            label="Late cancellation fee"
            description="Charged when someone cancels inside the free window. 0 = no fee, cancelling is always free."
          >
            <div className="flex flex-wrap gap-2">
              <Select
                aria-label="Late cancellation fee type"
                className="min-w-0 flex-1 basis-52"
                value={p.cancelFeeType}
                disabled={!p.stripeReady}
                onChange={(e) => set("cancelFeeType", e.target.value as "percent" | "fixed")}
              >
                <option value="percent">Percentage of the total</option>
                <option value="fixed">Fixed amount</option>
              </Select>
              <UnitInput
                className="max-w-[140px]"
                aria-label={p.cancelFeeType === "percent" ? "Fee (%)" : "Fee ($)"}
                unit={p.cancelFeeType === "percent" ? "%" : undefined}
                prefix={p.cancelFeeType === "percent" ? undefined : "$"}
                min={0}
                max={p.cancelFeeType === "percent" ? 100 : undefined}
                value={p.cancelFeeValue}
                disabled={!p.stripeReady}
                onChange={(e) => set("cancelFeeValue", Number(e.target.value))}
              />
            </div>
          </SettingsRow>

          <SettingsRow
            label="No online cancelling inside"
            description="They have to call instead. 0 = they can always cancel online. Must be shorter than the free window."
          >
            <UnitInput
              unit="hours"
              aria-label="No online cancelling inside this many hours"
              min={0}
              value={p.cancelLockHours}
              onChange={(e) => set("cancelLockHours", Number(e.target.value))}
            />
          </SettingsRow>

          {/* What the customer will actually read, built from the values above. */}
          <div className="mt-4 flex items-start gap-3 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-4 py-3.5">
            <MessageSquareQuote className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-muted-foreground">Customers will see</p>
              <p className="mt-1 text-[13px] leading-relaxed text-foreground">
                {describePolicy(p) || "No cancellation policy."}
              </p>
            </div>
          </div>
        </>
      )}
    </Section>
  );
}
