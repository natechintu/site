import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarRange, Plus, Trash2 } from "lucide-react";

import { getAdminSettings, saveAvailability } from "@/lib/api/admin.functions";
import { SaveStatus, SectionLoading, WeekEditor } from "./ScheduleCard";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  Section,
  Toggle,
  inputCls,
} from "./ui";

type Settings = Awaited<ReturnType<typeof getAdminSettings>>["settings"];
type Range = Settings["availabilityRanges"][number];

const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const pretty = (iso: string) => (iso ? fmt.format(new Date(`${iso}T12:00:00`)) : "…");

/**
 * Availability by date: ranges like "June 1 – July 20", each optionally with
 * its own weekly hours. With "only inside these ranges" on, every other date
 * is closed; off, ranges just change the hours for the dates they cover.
 */
export function AvailabilityRangesCard() {
  const [ranges, setRanges] = useState<Range[] | null>(null);
  const [only, setOnly] = useState(false);
  const [baseWeek, setBaseWeek] = useState<Settings["weeklySchedule"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAdminSettings()
      .then(({ settings: s }) => {
        setRanges(s.availabilityRanges ?? []);
        setOnly(Boolean(s.onlyInRanges));
        setBaseWeek(s.weeklySchedule);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load."));
  }, []);

  if (!ranges || !baseWeek) {
    return error ? (
      <Section title="Availability by date">
        <ErrorNote>{error}</ErrorNote>
      </Section>
    ) : (
      <SectionLoading title="Availability by date" label="Loading availability…" />
    );
  }

  const update = (id: string, patch: Partial<Range>) =>
    setRanges(ranges.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const add = () =>
    setRanges([
      ...ranges,
      { id: crypto.randomUUID().slice(0, 8), label: "", start: "", end: "", schedule: null },
    ]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveAvailability({ data: { onlyInRanges: only, availabilityRanges: ranges } });
      setRanges(res.settings.availabilityRanges);
      setOnly(res.settings.onlyInRanges);
      setOk("Availability saved. The booking calendar uses it straight away.");
      setTimeout(() => setOk(null), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Availability by date"
      description="Set date ranges, like June 1 to July 20, and optionally give each its own days and hours. Days off inside a range still come from Time off and your calendar."
      actions={
        ranges.length > 0 && (
          <Button size="sm" onClick={add}>
            <Plus className="h-3.5 w-3.5" /> Add a date range
          </Button>
        )
      }
      footer={
        <>
          <SaveStatus
            ok={ok}
            error={error}
            idle={
              ranges.length === 0
                ? "No ranges: your weekly hours apply all year."
                : `${ranges.length} ${ranges.length === 1 ? "range" : "ranges"}`
            }
          />
          <Button variant="primary" loading={busy} onClick={save}>
            Save availability
          </Button>
        </>
      }
    >
      <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-4 py-3.5">
        <Toggle
          checked={only}
          onChange={setOnly}
          label="Only take bookings inside these ranges"
          hint="On: every date outside your ranges is closed. Off: ranges only change the hours for the dates they cover; everything else follows your weekly schedule."
        />
      </div>

      <div className="mt-4 space-y-3">
        {ranges.length === 0 && (
          <EmptyState
            icon={CalendarRange}
            title="No date ranges yet"
            body="Add one to open for a stretch of dates or set special hours, like a shorter summer week."
            action={
              <Button onClick={add}>
                <Plus className="h-3.5 w-3.5" /> Add a date range
              </Button>
            }
          />
        )}

        <AnimatePresence initial={false}>
          {ranges.map((r) => (
            <motion.div
              key={r.id}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className="rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] shadow-[var(--edge-light)]"
            >
              {/* Range header: what it's called, the dates, and whether it
                  brings its own hours — readable without opening anything. */}
              <div className="flex items-start gap-3 border-b border-[var(--line-1)] px-4 py-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
                  <CalendarRange className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-foreground">
                    {r.label || "Untitled range"}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="tnum text-[12px] text-muted-foreground">
                      {pretty(r.start)} – {pretty(r.end)}
                    </span>
                    <Badge tone={r.schedule ? "accent" : "neutral"}>
                      {r.schedule ? "Custom hours" : "Weekly hours"}
                    </Badge>
                  </div>
                </div>
                <IconButton
                  label="Remove this range"
                  size="sm"
                  onClick={() => setRanges(ranges.filter((x) => x.id !== r.id))}
                  className="hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>

              <div className="space-y-4 px-4 py-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Name (optional)">
                    <input
                      className={inputCls}
                      value={r.label}
                      maxLength={60}
                      placeholder="Summer"
                      onChange={(e) => update(r.id, { label: e.target.value })}
                    />
                  </Field>
                  <Field label="Starts">
                    <input
                      className={inputCls}
                      type="date"
                      value={r.start}
                      onChange={(e) => update(r.id, { start: e.target.value })}
                    />
                  </Field>
                  <Field label="Ends">
                    <input
                      className={inputCls}
                      type="date"
                      value={r.end}
                      min={r.start || undefined}
                      onChange={(e) => update(r.id, { end: e.target.value })}
                    />
                  </Field>
                </div>

                <Toggle
                  checked={Boolean(r.schedule)}
                  onChange={(on) =>
                    update(r.id, { schedule: on ? baseWeek.map((d) => ({ ...d })) : null })
                  }
                  label="Custom days and hours for this range"
                  hint="Off: these dates use your regular weekly schedule."
                />

                <AnimatePresence initial={false}>
                  {r.schedule && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      transition={{ duration: 0.2 }}
                    >
                      <WeekEditor
                        week={r.schedule}
                        onChange={(week) => update(r.id, { schedule: week })}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Section>
  );
}
