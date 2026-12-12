import { useEffect, useState, type InputHTMLAttributes } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Check, Copy, Loader2 } from "lucide-react";

import { getAdminSettings, saveSchedule } from "@/lib/api/admin.functions";
import {
  Button,
  ErrorNote,
  Section,
  Select,
  SettingsRow,
  Toggle,
  inputCls,
} from "./ui";

type Settings = Awaited<ReturnType<typeof getAdminSettings>>["settings"];
type Week = Settings["weeklySchedule"];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** 13 -> "1 PM". Hour-granularity only, which is all the schedule needs. */
function hourLabel(h: number): string {
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  if (h === 24) return "12 AM";
  return h > 12 ? `${h - 12} PM` : `${h} AM`;
}

// --------------------------------------------------------------------------
// Small pieces shared by the Settings cards (Schedule, Availability, Policy
// and the Settings page itself). They live here rather than in ui.tsx because
// the shared kit is owned separately; if they prove useful elsewhere they can
// move there.
// --------------------------------------------------------------------------

/**
 * Number input with its unit written inside the field ("days", "min", "$"),
 * so a row reads "2 days" instead of a bare 2 with the unit buried in a label.
 */
export function UnitInput({
  unit,
  prefix,
  className = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { unit?: string; prefix?: string }) {
  return (
    <div className={`relative w-full max-w-[200px] ${className}`}>
      {prefix && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">
          {prefix}
        </span>
      )}
      <input
        type="number"
        {...rest}
        className={`${inputCls} tnum ${prefix ? "pl-7" : ""} ${unit ? "pr-14" : ""} disabled:cursor-not-allowed disabled:opacity-55`}
      />
      {unit && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted-foreground">
          {unit}
        </span>
      )}
    </div>
  );
}

/**
 * The left side of a Section footer: what just happened ("Saved", or the
 * error), otherwise a quiet note about what the button saves. Sits next to
 * the button that caused it, so the answer appears where the person looked.
 */
export function SaveStatus({
  ok,
  error,
  idle,
}: {
  ok: string | null;
  error: string | null;
  idle?: string;
}) {
  const text = error ?? ok;
  return (
    <div className="mr-auto min-w-0 flex-1 basis-48">
      <AnimatePresence mode="wait" initial={false}>
        {text ? (
          <motion.p
            key={error ? `e-${error}` : `o-${ok}`}
            role={error ? "alert" : "status"}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className={`flex items-start gap-1.5 text-[12.5px] font-medium leading-snug ${
              error ? "text-destructive" : "text-[var(--success)]"
            }`}
          >
            {error ? (
              <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
            ) : (
              <Check className="mt-px h-3.5 w-3.5 shrink-0" />
            )}
            <span>{text}</span>
          </motion.p>
        ) : idle ? (
          <motion.p
            key="idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="text-[12px] leading-snug text-muted-foreground"
          >
            {idle}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/**
 * Placeholder for a settings card that is still fetching. A full-height
 * Spinner per card stacked several 58vh blocks on one tab; this keeps the
 * card's title in place so the layout doesn't jump when the data lands.
 */
export function SectionLoading({ title, label }: { title: string; label: string }) {
  return (
    <Section title={title}>
      <p className="flex items-center gap-2 py-6 text-[13px] text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {label}
      </p>
    </Section>
  );
}

/** Small sentence-case label above a block inside a card. */
function BlockLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-[12.5px] font-medium text-muted-foreground">{children}</p>;
}

/**
 * Hours editor: one row per day with an open/closed switch, the opening and
 * closing time, and a shortcut to copy that day's hours to every open day.
 *
 * On a phone the times drop under the day name instead of squeezing beside
 * it. Opening or closing a day crossfades the times rather than animating
 * their width — only opacity moves (docs/admin-design.md, Motion).
 */
export function WeekEditor({
  week,
  onChange,
  disabled,
}: {
  week: Week;
  onChange: (next: Week) => void;
  disabled?: boolean;
}) {
  const set = (i: number, patch: Partial<Week[number]>) =>
    onChange(week.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));

  return (
    <div
      className={`overflow-hidden rounded-[12px] bg-[var(--card)] ring-1 ring-inset ring-[var(--line-1)] ${
        disabled ? "pointer-events-none opacity-40" : ""
      }`}
    >
      {week.map((day, i) => (
        <div
          key={i}
          className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-[var(--line-1)] px-3.5 py-3 last:border-0 sm:px-4"
        >
          <div className="w-[150px] shrink-0">
            <Toggle
              checked={day.open}
              onChange={(next) => set(i, { open: next })}
              label={DAYS[i]}
            />
          </div>

          <div className="order-3 flex min-h-8 basis-full items-center sm:order-2 sm:basis-auto sm:flex-1">
            <AnimatePresence mode="wait" initial={false}>
              {day.open ? (
                <motion.div
                  key="open"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Select
                    compact
                    aria-label={`${DAYS[i]} opening time`}
                    className="w-[104px]"
                    value={day.openHour}
                    onChange={(e) => set(i, { openHour: Number(e.target.value) })}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </Select>
                  <span className="text-[12px] text-muted-foreground">to</span>
                  <Select
                    compact
                    aria-label={`${DAYS[i]} closing time`}
                    className="w-[104px]"
                    value={day.closeHour}
                    onChange={(e) => set(i, { closeHour: Number(e.target.value) })}
                  >
                    {Array.from({ length: 24 }, (_, h) => h + 1).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </Select>
                  {day.closeHour <= day.openHour && (
                    <span className="text-[11.5px] font-medium text-destructive">
                      End must be later
                    </span>
                  )}
                </motion.div>
              ) : (
                <motion.span
                  key="closed"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="text-[12.5px] text-muted-foreground"
                >
                  Closed
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          {day.open && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                onChange(
                  week.map((d) =>
                    d.open ? { ...d, openHour: day.openHour, closeHour: day.closeHour } : d,
                  ),
                )
              }
              title="Apply these hours to every open day"
              aria-label={`Apply ${DAYS[i]}'s hours to every open day`}
              className="order-2 ml-auto sm:order-3"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Apply to all</span>
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Weekly hours and the booking rules that go with them. Two cards on the
 * page, one save: they go to the server together (saveSchedule), so both
 * footers carry the same button and the result shows under whichever one
 * was pressed.
 */
export function ScheduleCard() {
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Presentation only: which footer the last save came from.
  const [savedFrom, setSavedFrom] = useState<"hours" | "rules">("hours");

  const load = async () => {
    try {
      const res = await getAdminSettings();
      setS(res.settings);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (!s) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveSchedule({
        data: {
          weeklySchedule: s.weeklySchedule,
          mobileScheduleEnabled: s.mobileScheduleEnabled,
          mobileSchedule: s.mobileSchedule,
          slotIncrementMinutes: s.slotIncrementMinutes,
          leadDays: s.leadDays,
          bookingWindowDays: s.bookingWindowDays,
          bufferMinutes: s.bufferMinutes,
          maxJobsPerDay: s.maxJobsPerDay,
        },
      });
      setS(res.settings);
      setOk("Schedule saved. Booking availability updated.");
      setTimeout(() => setOk(null), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  if (!s && !error) return <SectionLoading title="Opening hours" label="Loading schedule…" />;
  if (!s)
    return (
      <Section title="Opening hours">
        <ErrorNote>{error}</ErrorNote>
      </Section>
    );

  const footer = (from: "hours" | "rules") => (
    <>
      <SaveStatus
        ok={savedFrom === from ? ok : null}
        error={savedFrom === from ? error : null}
        idle="Hours and booking rules save together."
      />
      <Button
        variant="primary"
        loading={busy && savedFrom === from}
        disabled={busy}
        onClick={() => {
          setSavedFrom(from);
          void save();
        }}
      >
        Save schedule
      </Button>
    </>
  );

  return (
    <>
      <Section
        title="Opening hours"
        description={
          <>
            Your base weekly hours — the schedule <em>before</em> Google Calendar is applied.
            Calendar events and existing bookings only ever remove time from this; they never add
            any. If a day is closed here, nothing can be booked on it.
          </>
        }
        footer={footer("hours")}
      >
        <div className="space-y-2">
          <BlockLabel>Shop hours</BlockLabel>
          <WeekEditor week={s.weeklySchedule} onChange={(w) => setS({ ...s, weeklySchedule: w })} />
        </div>

        <div className="mt-5 border-t border-[var(--line-1)] pt-5">
          <Toggle
            checked={s.mobileScheduleEnabled}
            onChange={(next) => setS({ ...s, mobileScheduleEnabled: next })}
            label="Separate hours for mobile jobs"
            hint="Useful if travel or daylight means you run a shorter day on the road."
          />
        </div>

        <AnimatePresence initial={false}>
          {s.mobileScheduleEnabled && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.2 }}
            >
              <div className="space-y-2 pt-4">
                <div className="flex items-center justify-between gap-3">
                  <BlockLabel>Mobile hours</BlockLabel>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setS({ ...s, mobileSchedule: s.weeklySchedule.map((d) => ({ ...d })) })
                    }
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy from shop hours
                  </Button>
                </div>
                <WeekEditor
                  week={s.mobileSchedule}
                  onChange={(w) => setS({ ...s, mobileSchedule: w })}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Section>

      <Section
        title="Booking rules"
        description="How start times are spaced, how much notice you need, and how much work a day can hold."
        footer={footer("rules")}
      >
        <SettingsRow label="Slot step" description="How far apart start times are.">
          <UnitInput
            unit="min"
            aria-label="Slot step in minutes"
            min={15}
            step={15}
            value={s.slotIncrementMinutes}
            onChange={(e) => setS({ ...s, slotIncrementMinutes: Number(e.target.value) })}
          />
        </SettingsRow>
        <SettingsRow label="Notice required" description="0 = same-day booking allowed.">
          <UnitInput
            unit="days"
            aria-label="Notice required in days"
            min={0}
            value={s.leadDays}
            onChange={(e) => setS({ ...s, leadDays: Number(e.target.value) })}
          />
        </SettingsRow>
        <SettingsRow label="Book ahead" description="How far out the calendar goes.">
          <UnitInput
            unit="days"
            aria-label="Book ahead in days"
            min={1}
            value={s.bookingWindowDays}
            onChange={(e) => setS({ ...s, bookingWindowDays: Number(e.target.value) })}
          />
        </SettingsRow>
        <SettingsRow
          label="Gap between jobs"
          description="Kept clear either side of every job, calendar event and block of time off — pack-up, travel and setup."
        >
          <UnitInput
            unit="min"
            aria-label="Gap between jobs in minutes"
            min={0}
            step={15}
            value={s.bufferMinutes}
            onChange={(e) => setS({ ...s, bufferMinutes: Number(e.target.value) })}
          />
        </SettingsRow>
        <SettingsRow
          label="Max jobs per day"
          description="0 = no limit. A hard cap, whatever the clock allows."
        >
          <UnitInput
            unit="jobs"
            aria-label="Maximum jobs per day"
            min={0}
            value={s.maxJobsPerDay}
            onChange={(e) => setS({ ...s, maxJobsPerDay: Number(e.target.value) })}
          />
        </SettingsRow>
      </Section>
    </>
  );
}
