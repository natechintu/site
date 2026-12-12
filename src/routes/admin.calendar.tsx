import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, type PanInfo } from "motion/react";
import {
  Ban,
  CalendarDays,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Play,
  Plus,
  SlidersHorizontal,
  Store,
  X,
} from "lucide-react";

import {
  getAdminSettings,
  getCalendarEvents,
  listAppointments,
  listTimeOffEntries,
  removeTimeOff,
  saveTimeOff,
} from "@/lib/api/admin.functions";
import {
  Button,
  DetailField,
  DetailGroup,
  DetailPanel,
  ErrorNote,
  Spinner,
  StatusPill,
  money,
} from "@/components/admin/ui";
import { NewAppointmentDialog } from "@/components/admin/NewAppointmentDialog";
import { TimeGrid, type GridDay } from "@/components/admin/calendar/TimeGrid";
import {
  PACKAGE_LAYERS,
  addDays,
  clock,
  buildContents,
  duration,
  fmt,
  jobColor,
  monthGrid,
  nowInZone,
  packageOf,
  range,
  toMinutes,
  vehicleLine,
  visibleHours,
  weekOf,
  type AllDayItem,
  type DayContents,
  type GEvent,
  type Hours,
  type Job,
  type TimedItem,
  type TimeOffEntry,
} from "@/components/admin/calendar/model";
import { adminLoader, adminRoute, freshValue, useSkipFirst } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/calendar")({
  ...adminRoute,
  // Jobs, time off and settings: everything the board needs to draw. Google
  // events load per visible range after the page opens, as before.
  loader: adminLoader(() =>
    Promise.all([
      listAppointments(),
      listTimeOffEntries().catch(() => ({ entries: [] as TimeOffEntry[] })),
      getAdminSettings().catch(() => null),
    ]),
  ),
  component: CalendarPage,
});

/*
  /admin/calendar, laid out like the Billables calendar the owner picked:
  one flat surface that fills the sheet — a title bar, a toolbar (Today,
  arrows, the date range; Month / Week / Day / Agenda and New appointment on
  the right), the board, and a right rail with a mini month, a where-switch,
  Layers with toggles, Calendars and the day's availability. Below xl the rail
  folds behind the sliders button; on a phone the Day view gets a strip of
  days and a floating +.
*/

type View = "day" | "week" | "month" | "agenda";
type Where = "all" | "mobile" | "shop";
type Settings = Awaited<ReturnType<typeof getAdminSettings>>["settings"];

/** What the board shows: hidden layers (package names, "google", "off") and where. */
interface Show {
  hidden: Set<string>;
  where: Where;
}

const PREFS_KEY = "dbn.admin.calendar.prefs";

const VIEWS: { value: View; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
  { value: "agenda", label: "Agenda" },
];
const WHERES: { value: Where; label: string }[] = [
  { value: "all", label: "Everywhere" },
  { value: "mobile", label: "Mobile" },
  { value: "shop", label: "Shop" },
];

function readPrefs(): { view: View; fit: boolean } {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    return {
      view: p.view === "week" || p.view === "month" || p.view === "agenda" ? p.view : "day",
      fit: p.fit !== false,
    };
  } catch {
    return { view: "day", fit: true };
  }
}

/**
 * The hours a date is open, honouring date ranges (Settings → Availability)
 * the same way availability.server.ts does: a range with its own schedule
 * wins, and with "only in ranges" on, a date outside every range is closed.
 */
function scheduleFor(date: string, s: Settings | null): Hours | undefined {
  if (!s) return undefined;
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const ranges = s.availabilityRanges ?? [];
  const hit = ranges.find((r) => r.start <= date && date <= r.end);
  if (!hit && s.onlyInRanges && ranges.length) return { open: false, openHour: 0, closeHour: 0 };
  return (hit?.schedule ?? s.weeklySchedule)?.[weekday];
}

function showJob(j: Job, show: Show): boolean {
  if (show.hidden.has(packageOf(j))) return false;
  if (show.where === "mobile") return j.location === "mobile";
  if (show.where === "shop") return j.location !== "mobile";
  return true;
}

/** Drop what the layers and the where-switch hide. */
function filterDay(day: DayContents | undefined, show: Show): DayContents {
  const d = day ?? { timed: [], allDay: [], jobs: [] };
  const keep = (k: "job" | "event" | "off", j?: Job) =>
    k === "job" ? showJob(j!, show) : !show.hidden.has(k === "event" ? "google" : "off");
  return {
    timed: d.timed.filter((t) => keep(t.kind, t.kind === "job" ? t.job : undefined)),
    allDay: d.allDay.filter((a) => keep(a.kind)),
    jobs: d.jobs.filter((j) => showJob(j, show)),
  };
}

/** Open stretches of at least `min` minutes between everything that blocks time. */
function freeGaps(day: DayContents | undefined, s: Hours | undefined, min = 60): [number, number][] {
  if (!s?.open || day?.allDay.some((a) => a.kind === "off")) return [];
  const blocks = (day?.timed ?? [])
    .filter((t) => t.kind !== "event" || !t.event.free)
    .map((t) => [t.start, t.end] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let cursor = s.openHour * 60;
  for (const [a, b] of blocks) {
    if (a > cursor) gaps.push([cursor, Math.min(a, s.closeHour * 60)]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < s.closeHour * 60) gaps.push([cursor, s.closeHour * 60]);
  return gaps.filter(([a, b]) => b - a >= min);
}

const net = (j: Job) => (j.totalPrice ?? 0) - (j.discount ?? 0);

/**
 * Phone-sized screen? Phones get the one-day grid and a week list; wider
 * screens get the seven-column week. Rendering one or the other — not both
 * hidden by CSS — keeps the page half the size. The calendar only renders
 * after its data loads client-side, so reading matchMedia during render never
 * meets the server.
 */
function useIsPhone(): boolean {
  const query = "(max-width: 767px)";
  const [phone, setPhone] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setPhone(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

/**
 * The calendar is exactly as tall as the screen leaves room for — down to the
 * bottom tab bar on a phone, or to the bottom of the sheet on a desktop — and
 * the hours scroll inside it, the way a native calendar does.
 *
 * Measured rather than hard-coded, because the top bar, the tab bar and the
 * iPhone home-indicator inset all vary. The negative bottom margin cancels the
 * padding <main> keeps at the bottom, which this layout fills itself.
 */
function useFitToScreen() {
  // A callback ref held in state, not useRef: the page only mounts after the
  // loading spinner, and an effect keyed on a plain ref never re-runs when it
  // finally appears (the same trap as the admin theme — CLAUDE.md #14).
  const [el, ref] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<{ height: number; marginBottom: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      if (!el) return;
      // offsetTop chain, not getBoundingClientRect: the page animates in with
      // a small translate, which would skew a rect read on the first frame.
      let top = 0;
      for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
      const nav = document.querySelector<HTMLElement>('nav[aria-label="Quick navigation"]');
      const navH = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().height : 0;
      const main = el.closest("main");
      const pb = main ? parseFloat(getComputedStyle(main).paddingBottom) : 0;
      // Desktop: the sheet stops 8px above the viewport edge.
      const below = navH;
      setBox({
        height: Math.max(480, window.innerHeight - top - below),
        marginBottom: -Math.max(0, navH ? pb - navH : pb),
      });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [el]);
  return { ref, box };
}

function CalendarPage() {
  const phone = useIsPhone();
  const fitBox = useFitToScreen();
  // Below xl the rail folds behind the sliders button.
  const [showTools, setShowTools] = useState(false);
  const pre = Route.useLoaderData();
  const preset = freshValue(pre);
  const [jobs, setJobs] = useState<Job[] | null>(() => preset?.[0].bookings ?? null);
  const [settings, setSettings] = useState<Settings | null>(() => preset?.[2]?.settings ?? null);
  const [error, setError] = useState<string | null>(null);
  const [timeOff, setTimeOff] = useState<TimeOffEntry[]>(() => preset?.[1].entries ?? []);
  const skipFirst = useSkipFirst(pre);
  const [gcal, setGcal] = useState<{ connected: boolean; events: GEvent[] }>({
    connected: false,
    events: [],
  });

  const timeZone = settings?.timezone || "America/Toronto";
  const [now, setNow] = useState(() => nowInZone(timeZone));
  const [anchor, setAnchor] = useState(now.date);
  const [view, setViewState] = useState<View>("day");
  const [fit, setFitState] = useState(true);
  const [show, setShow] = useState<Show>({ hidden: new Set(), where: "all" });
  const [openJob, setOpenJob] = useState<Job | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  // Which way the content slides: +1 forward in time, -1 back, 0 for a
  // change of view (a plain crossfade).
  const [dir, setDir] = useState<1 | -1 | 0>(0);
  // Once you have navigated, the late-arriving settings must not yank you
  // back to today (they used to, if you tapped Next in the first second).
  const moved = useRef(false);
  const goTo = (date: string) => {
    moved.current = true;
    setDir(date === anchor ? 0 : date > anchor ? 1 : -1);
    setAnchor(date);
  };

  // Restored after mount: localStorage doesn't exist during SSR.
  useEffect(() => {
    const p = readPrefs();
    setViewState(p.view);
    setFitState(p.fit);
    // A notification tap lands on /admin/calendar?date=YYYY-MM-DD: open that
    // day, in Day view, and keep the late-loading settings from moving us.
    const date = new URLSearchParams(window.location.search).get("date");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      moved.current = true;
      setAnchor(date);
      setViewState("day");
    }
  }, []);
  const save = (patch: Partial<{ view: View; fit: boolean }>) => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), ...patch }));
    } catch {
      // Not worth surfacing.
    }
  };
  const setView = (v: View) => {
    setDir(0);
    setViewState(v);
    save({ view: v });
  };
  const setFit = (v: boolean) => {
    setFitState(v);
    save({ fit: v });
  };
  const toggleLayer = (key: string) =>
    setShow((s) => {
      const hidden = new Set(s.hidden);
      if (hidden.has(key)) hidden.delete(key);
      else hidden.add(key);
      return { ...s, hidden };
    });

  // Keep the "now" line moving, and re-anchor once the shop timezone is known.
  useEffect(() => {
    const tick = () => setNow(nowInZone(timeZone));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [timeZone]);
  useEffect(() => {
    if (settings && !moved.current) setAnchor(nowInZone(settings.timezone || "America/Toronto").date);
  }, [settings]);

  const loadTimeOff = useCallback(() => {
    listTimeOffEntries()
      .then((r) => setTimeOff(r.entries))
      .catch(() => setTimeOff([]));
  }, []);
  const loadJobs = useCallback(() => {
    listAppointments()
      .then((r) => setJobs(r.bookings))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load."));
  }, []);

  useEffect(() => {
    if (skipFirst()) return;
    loadTimeOff();
    loadJobs();
    getAdminSettings()
      .then((r) => setSettings(r.settings))
      .catch(() => setSettings(null));
  }, [loadTimeOff, loadJobs]);

  const week = useMemo(() => weekOf(anchor), [anchor]);
  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const span = useMemo(() => {
    const all = [...week, ...grid].sort();
    return { from: all[0], to: addDays(all[all.length - 1], 1) };
  }, [week, grid]);

  // Google's side, loaded per span. It must never take the page down.
  useEffect(() => {
    let cancelled = false;
    getCalendarEvents({ data: span })
      .then((r) => !cancelled && setGcal({ connected: r.connected, events: r.events }))
      .catch(() => !cancelled && setGcal({ connected: false, events: [] }));
    return () => {
      cancelled = true;
    };
  }, [span]);

  const contents = useMemo(
    () =>
      jobs
        ? buildContents(new Set([...week, ...grid]), jobs, gcal.events, timeOff, timeZone)
        : new Map<string, DayContents>(),
    [jobs, gcal.events, timeOff, timeZone, week, grid],
  );

  const schedules = useMemo(() => {
    const map = new Map<string, Hours | undefined>();
    for (const d of new Set([...week, ...grid])) map.set(d, scheduleFor(d, settings));
    return map;
  }, [week, grid, settings]);

  const stepMonth = (by: 1 | -1) => {
    const d = new Date(`${anchor.slice(0, 7)}-01T12:00:00`);
    d.setMonth(d.getMonth() + by);
    goTo(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
  };
  const step = (by: 1 | -1) => {
    if (view === "day") goTo(addDays(anchor, by));
    else if (view === "week" || view === "agenda") goTo(addDays(anchor, 7 * by));
    else stepMonth(by);
  };

  /** Swipe the toolbar sideways on a phone to step, like turning a page. */
  const onSwipe = (_: unknown, info: PanInfo) => {
    const { x, y } = info.offset;
    if (Math.abs(x) > 56 && Math.abs(x) > Math.abs(y) * 1.4) step(x < 0 ? 1 : -1);
  };

  // Arrow keys step, T jumps to today — unless you are typing somewhere.
  const keys = useRef({ step, today: () => goTo(now.date) });
  keys.current = { step, today: () => goTo(now.date) };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, select, [contenteditable], [role=dialog]"))
        return;
      if (e.key === "ArrowLeft") keys.current.step(-1);
      else if (e.key === "ArrowRight") keys.current.step(1);
      else if (e.key === "t" || e.key === "T") keys.current.today();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const blockDay = async (date: string) => {
    setBusy(true);
    try {
      await saveTimeOff({ data: { startDate: date, endDate: date, allDay: true, reason: "" } });
      loadTimeOff();
    } finally {
      setBusy(false);
    }
  };
  const unblock = async (id: string) => {
    setBusy(true);
    try {
      await removeTimeOff({ data: { id } });
      loadTimeOff();
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!jobs) return <Spinner label="Loading calendar…" />;

  // Agenda runs from the chosen day to the end of what is loaded.
  const lastLoaded = [...week, ...grid].sort().at(-1)!;
  const agendaDays: string[] = [];
  for (let d = anchor; d <= lastLoaded; d = addDays(d, 1)) agendaDays.push(d);

  const showingToday =
    view === "day" || view === "agenda"
      ? anchor === now.date
      : view === "week"
        ? week.includes(now.date)
        : anchor.slice(0, 7) === now.date.slice(0, 7);

  // The range label beside the arrows, worded the way Billables words it.
  const label =
    view === "day"
      ? fmt(anchor, phone ? { weekday: "short", month: "short", day: "numeric" } : { weekday: "long", month: "short", day: "numeric" })
      : view === "week"
        ? `${fmt(week[0], { month: "short", day: "numeric" })} – ${fmt(week[6], {
            month: week[0].slice(5, 7) === week[6].slice(5, 7) ? undefined : "short",
            day: "numeric",
          })}, ${week[6].slice(0, 4)}`
        : view === "agenda"
          ? `From ${fmt(anchor, { weekday: "short", month: "short", day: "numeric" })}`
          : fmt(anchor, { month: "long", year: "numeric" });

  // What the period on screen adds up to, for the title bar.
  const periodDays =
    view === "day"
      ? [anchor]
      : view === "week"
        ? week
        : view === "agenda"
          ? agendaDays
          : grid.filter((d) => d.startsWith(anchor.slice(0, 7)));
  const periodJobs = periodDays.flatMap((d) => filterDay(contents.get(d), show).jobs);
  const periodValue = periodJobs.reduce((s, j) => s + net(j), 0);

  // Counts per layer for the period, before anything is hidden.
  const counts: Record<string, number> = { google: 0, off: 0 };
  for (const p of PACKAGE_LAYERS) counts[p.label] = 0;
  for (const d of periodDays) {
    const c = contents.get(d);
    if (!c) continue;
    for (const j of c.jobs) counts[packageOf(j)]++;
    counts.google += c.timed.filter((t) => t.kind === "event").length + c.allDay.filter((a) => a.kind === "event").length;
    counts.off += c.timed.filter((t) => t.kind === "off").length + c.allDay.filter((a) => a.kind === "off").length;
  }

  const day = filterDay(contents.get(anchor), show);
  const sched = schedules.get(anchor);

  /** Hours on the axis: your working day when "fit" is on, otherwise 6 AM – 10 PM. */
  const axis = (scheds: (Hours | undefined)[], items: TimedItem[]): [number, number] => {
    const fitted = visibleHours(scheds, items);
    return fit ? fitted : [Math.min(6, fitted[0]), Math.max(22, fitted[1])];
  };

  /** A day off (all-day time off) shows closed, whatever the weekly hours say. */
  const gridDay = (d: string): GridDay => {
    const c = filterDay(contents.get(d), show);
    const off = contents.get(d)?.allDay.some((a) => a.kind === "off");
    return {
      date: d,
      items: c.timed,
      allDay: c.allDay,
      schedule: off ? { open: false, openHour: 0, closeHour: 0 } : schedules.get(d),
      isToday: d === now.date,
    };
  };

  const pickDay = (d: string) => {
    goTo(d);
    setView("day");
  };

  const rail = (
    <RailControls
      show={show}
      onWhere={(where) => setShow((s) => ({ ...s, where }))}
      onToggle={toggleLayer}
      counts={counts}
      fit={fit}
      onFit={setFit}
      googleConnected={gcal.connected}
      availability={
        <TimeOffControls
          date={anchor}
          schedule={sched}
          offs={offsOf(contents.get(anchor))}
          jobs={day.jobs.length}
          busy={busy}
          onBlock={blockDay}
          onUnblock={unblock}
        />
      }
      date={anchor}
    />
  );

  return (
    <>
      <motion.div
        ref={fitBox.ref}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.22 }}
        className="-mx-4 -mt-6 flex flex-col overflow-clip sm:-mx-8 lg:-mx-8 lg:-mt-6"
        style={fitBox.box ? { height: fitBox.box.height, marginBottom: fitBox.box.marginBottom } : undefined}
      >
        {/* ------------------------------ title bar ----------------------------- */}
        {!phone && (
          <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-[var(--line-1)] px-5">
            <CalendarDays className="h-4 w-4 text-muted-foreground" />
            <h1 className="text-[14px] font-semibold tracking-[-0.01em] text-foreground">Calendar</h1>
            <p className="tnum ml-auto truncate text-[12.5px] text-muted-foreground">
              <span className="font-medium text-foreground">{periodJobs.length}</span> job
              {periodJobs.length === 1 ? "" : "s"} · <span className="font-medium text-foreground">{money(periodValue)}</span>{" "}
              booked
            </p>
          </header>
        )}

        {/* ------------------------------- toolbar ------------------------------ */}
        <motion.div
          onPanEnd={phone ? onSwipe : undefined}
          style={phone ? { touchAction: "pan-y" } : undefined}
          className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-[var(--line-1)] px-3 py-2 sm:px-5"
        >
          <button
            type="button"
            onClick={() => goTo(now.date)}
            disabled={showingToday}
            title="Today (T)"
            className="cal-btn h-8 px-3 text-[12.5px] font-medium disabled:text-muted-foreground"
          >
            Today
          </button>
          <button type="button" onClick={() => step(-1)} aria-label="Previous" title="Previous (←)" className="cal-icon-btn">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => step(1)} aria-label="Next" title="Next (→)" className="cal-icon-btn">
            <ChevronRight className="h-4 w-4" />
          </button>
          <p className="tnum ml-1 min-w-0 flex-1 truncate text-[14px] font-semibold tracking-[-0.012em] text-foreground">
            {label}
          </p>

          <button
            type="button"
            onClick={() => setShowTools((v) => !v)}
            aria-pressed={showTools}
            aria-label="Layers and display"
            title="Layers and display"
            className={`cal-icon-btn xl:hidden ${showTools ? "!bg-[var(--fill-3)] !text-foreground" : ""}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <div className={phone ? "w-full" : ""}>
            <Segmented value={view} options={VIEWS} onChange={setView} layoutId="cal-view" full={phone} />
          </div>
          {!phone && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--inverse)] px-3 text-[12.5px] font-medium text-[var(--inverse-foreground)] shadow-[inset_0_1px_0_oklch(1_0_0/0.18)] transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" /> New appointment
            </button>
          )}
        </motion.div>

        {/* Below xl: the rail's controls, folded under the toolbar. */}
        <AnimatePresence initial={false}>
          {showTools && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 40 }}
              className="admin-scroll max-h-[55vh] shrink-0 overflow-y-auto border-b border-[var(--line-1)] xl:hidden"
            >
              <div className="p-4 sm:px-5">{rail}</div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex min-h-0 flex-1">
          {/* ------------------------------- board ------------------------------ */}
          <section className="relative flex min-w-0 flex-1 flex-col">
            {phone && view === "day" && (
              <DayStrip
                days={week}
                selected={anchor}
                today={now.date}
                contents={contents}
                schedules={schedules}
                onPick={goTo}
              />
            )}

            <div className="relative min-h-0 flex-1">
              <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                <motion.div
                  key={`${view}-${view === "month" ? anchor.slice(0, 7) : view === "week" ? week[0] : anchor}`}
                  custom={dir}
                  variants={slide}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ type: "spring", stiffness: 380, damping: 38, mass: 0.7 }}
                  className="absolute inset-0 flex flex-col"
                >
                  {view === "day" && (
                    <TimeGrid
                      days={[gridDay(anchor)]}
                      hours={axis([sched], day.timed)}
                      hourHeight={phone ? 60 : 56}
                      nowMinute={now.minute}
                      showHeader={!phone}
                      showAllDay={day.allDay.length > 0}
                      onJob={setOpenJob}
                    />
                  )}

                  {view === "week" &&
                    (phone ? (
                      <Agenda
                        days={week}
                        contents={contents}
                        show={show}
                        schedules={schedules}
                        today={now.date}
                        showEmpty
                        onJob={setOpenJob}
                        onDay={pickDay}
                      />
                    ) : (
                      <TimeGrid
                        days={week.map(gridDay)}
                        hours={axis(
                          week.map((d) => schedules.get(d)),
                          week.flatMap((d) => filterDay(contents.get(d), show).timed),
                        )}
                        hourHeight={48}
                        nowMinute={now.minute}
                        onJob={setOpenJob}
                        onDay={pickDay}
                      />
                    ))}

                  {view === "month" && (
                    <MonthBody
                      phone={phone}
                      anchor={anchor}
                      days={grid}
                      contents={contents}
                      show={show}
                      today={now.date}
                      onDay={pickDay}
                      onJob={setOpenJob}
                    />
                  )}

                  {view === "agenda" && (
                    <Agenda
                      days={agendaDays}
                      contents={contents}
                      show={show}
                      schedules={schedules}
                      today={now.date}
                      onJob={setOpenJob}
                      onDay={pickDay}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Phones: a floating + over the board, like a native calendar. */}
            {phone && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => setCreating(true)}
                aria-label="New appointment"
                className="absolute bottom-4 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--inverse)] text-[var(--inverse-foreground)] shadow-[inset_0_1px_0_oklch(1_0_0/0.22),0_8px_24px_-8px_oklch(0_0_0/0.45)]"
              >
                <Plus className="h-6 w-6" />
              </motion.button>
            )}
          </section>

          {/* -------------------------------- rail -------------------------------- */}
          <aside className="admin-scroll hidden w-[284px] shrink-0 overflow-y-auto border-l border-[var(--line-1)] p-4 xl:block">
            <MiniMonth
              anchor={anchor}
              view={view}
              days={grid}
              today={now.date}
              contents={contents}
              onPick={goTo}
              onMonth={stepMonth}
            />
            <div className="mt-4">{rail}</div>
          </aside>
        </div>
      </motion.div>

      <JobPanel job={openJob} onClose={() => setOpenJob(null)} />
      <NewAppointmentDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          loadJobs();
        }}
      />
    </>
  );
}

// ------------------------------- pieces -----------------------------------

/** Content slides the way you moved in time; a change of view just fades. */
const slide = {
  enter: (d: number) => ({ opacity: 0, x: d * 28 }),
  center: { opacity: 1, x: 0 },
  exit: (d: number) => ({ opacity: 0, x: d * -28 }),
};

function offsOf(c: DayContents | undefined): TimeOffEntry[] {
  if (!c) return [];
  return [
    ...c.allDay.flatMap((a) => (a.kind === "off" ? [a.off] : [])),
    ...c.timed.flatMap((t) => (t.kind === "off" ? [t.off] : [])),
  ];
}

/** Square-cornered segmented control, the Billables kind: a white chip slides under the active option. */
function Segmented<T extends string>({
  value,
  options,
  onChange,
  layoutId,
  full = false,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  layoutId: string;
  full?: boolean;
}) {
  return (
    <div
      role="tablist"
      className={`flex rounded-[8px] bg-[var(--fill-2)] p-[3px] ring-1 ring-inset ring-[var(--line-1)] ${full ? "w-full" : "inline-flex"}`}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`relative h-[26px] rounded-[6px] px-2.5 text-[12.5px] font-medium transition-colors ${full ? "flex-1" : ""} ${
              on ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {on && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
                className="absolute inset-0 rounded-[6px] bg-[var(--card)] shadow-[0_0_0_1px_var(--line-1),0_1px_2px_oklch(0_0_0/0.12)]"
              />
            )}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Small on/off switch, black when on — the Billables layer toggle. */
function Switch({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${on ? "bg-[var(--inverse)]" : "bg-[var(--fill-3)]"}`}
    >
      <span
        className={`absolute left-0 top-[2px] h-[14px] w-[14px] rounded-full shadow-sm transition-transform duration-200 ${
          on ? "translate-x-[16px] bg-[var(--inverse-foreground)]" : "translate-x-[2px] bg-[var(--card)]"
        }`}
      />
    </button>
  );
}

function RailLabel({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-[12px] text-muted-foreground">{children}</p>;
}

/**
 * The rail's controls: where (Billables' Mine / Everyone), the layers with
 * a dot, a count and a switch each, the hours shown, connected calendars,
 * and blocking the selected day.
 */
function RailControls({
  show,
  onWhere,
  onToggle,
  counts,
  fit,
  onFit,
  googleConnected,
  availability,
  date,
}: {
  show: Show;
  onWhere: (w: Where) => void;
  onToggle: (key: string) => void;
  counts: Record<string, number>;
  fit: boolean;
  onFit: (v: boolean) => void;
  googleConnected: boolean;
  availability: ReactNode;
  date: string;
}) {
  const layers = [
    ...PACKAGE_LAYERS.filter((p) => p.label !== "Other" || counts.Other > 0).map((p) => ({
      key: p.label,
      label: p.label === "Other" ? "Other jobs" : `${p.label} jobs`,
      dot: <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />,
    })),
    {
      key: "google",
      label: "Google events",
      dot: <span className="h-2 w-2 rounded-full bg-muted-foreground" />,
    },
    { key: "off", label: "Time off", dot: <span className="h-2 w-2 rounded-full bg-[var(--warning)]" /> },
  ];
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1">
      <div className="space-y-5">
        <Segmented value={show.where} options={WHERES} onChange={onWhere} layoutId="cal-where" full />

        <div>
          <RailLabel>Layers</RailLabel>
          <div className="space-y-2.5">
            {layers.map((l) => (
              <div key={l.key} className="flex items-center gap-2.5">
                {l.dot}
                <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{l.label}</span>
                <span className="tnum text-[12px] text-muted-foreground">{counts[l.key] ?? 0}</span>
                <Switch on={!show.hidden.has(l.key)} onChange={() => onToggle(l.key)} label={`Show ${l.label}`} />
              </div>
            ))}
            <div className="flex items-center gap-2.5 pt-1">
              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">Show the full day</span>
              <Switch on={!fit} onChange={() => onFit(!fit)} label="Show the full day" />
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-5">
        <div>
          <RailLabel>Calendars</RailLabel>
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-white text-[12px] font-bold text-[oklch(0.55_0.2_260)] ring-1 ring-inset ring-black/10">
              G
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">Google Calendar</span>
            {googleConnected ? (
              <span className="text-[12px] text-muted-foreground">Connected</span>
            ) : (
              <Link to="/admin/integrations" className="cal-btn h-7 px-2.5 text-[12px] font-medium">
                Connect
              </Link>
            )}
          </div>
        </div>

        <div>
          <RailLabel>Availability · {fmt(date, { month: "short", day: "numeric" })}</RailLabel>
          {availability}
        </div>
      </div>
    </div>
  );
}

/** The small month in the rail, with a dot on every day that has work. */
function MiniMonth({
  anchor,
  view,
  days,
  today,
  contents,
  onPick,
  onMonth,
}: {
  anchor: string;
  view: View;
  days: string[];
  today: string;
  contents: Map<string, DayContents>;
  onPick: (d: string) => void;
  onMonth: (by: 1 | -1) => void;
}) {
  const month = anchor.slice(0, 7);
  const week = view === "week" ? weekOf(anchor) : null;
  const rows = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[13px] font-semibold text-foreground">{fmt(anchor, { month: "long", year: "numeric" })}</p>
        <div className="flex">
          <button type="button" onClick={() => onMonth(-1)} aria-label="Previous month" className="cal-icon-btn !h-7 !w-7">
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => onMonth(1)} aria-label="Next month" className="cal-icon-btn !h-7 !w-7">
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} className="py-1 text-[11px] text-muted-foreground">
            {d}
          </span>
        ))}
      </div>
      {rows.map((row) => (
        <div
          key={row[0]}
          className={`grid grid-cols-7 rounded-[8px] ${week && row[0] === week[0] ? "bg-[var(--fill-2)]" : ""}`}
        >
          {row.map((d) => {
            const c = contents.get(d);
            const busy = (c?.jobs.length ?? 0) > 0;
            const selected = (view === "day" || view === "agenda") && d === anchor && d !== today;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onPick(d)}
                className="group flex flex-col items-center pb-1 pt-0.5"
                aria-label={fmt(d, { weekday: "long", month: "long", day: "numeric" })}
              >
                <span
                  className={`tnum flex h-7 w-7 items-center justify-center rounded-full text-[12px] transition-colors ${
                    d === today
                      ? "bg-[var(--inverse)] font-semibold text-[var(--inverse-foreground)]"
                      : selected
                        ? "font-semibold text-foreground ring-1 ring-inset ring-[var(--line-3)]"
                        : d.startsWith(month)
                          ? "text-foreground group-hover:bg-[var(--fill-2)]"
                          : "text-muted-foreground/45 group-hover:bg-[var(--fill-2)]"
                  }`}
                >
                  {Number(d.slice(8))}
                </span>
                <span className={`mt-px h-1 w-1 rounded-full ${busy ? "bg-foreground/55" : "bg-transparent"}`} />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/**
 * Blocking time lives on the day itself, because that is where you are when
 * you realise you need it — and it works without Google.
 */
function TimeOffControls({
  date,
  schedule,
  offs,
  jobs,
  busy,
  onBlock,
  onUnblock,
}: {
  date: string;
  schedule: Hours | undefined;
  offs: TimeOffEntry[];
  jobs: number;
  busy: boolean;
  onBlock: (d: string) => void;
  onUnblock: (id: string) => void;
}) {
  if (offs.length)
    return (
      <div>
        <ul className="space-y-1.5">
          {offs.map((t) => (
            <li key={t.id} className="cal-off-band flex items-center gap-2 rounded-[8px] px-2.5 py-1.5">
              <Ban className="cal-off-ink h-3.5 w-3.5 shrink-0" />
              <p className="cal-off-ink min-w-0 flex-1 truncate text-[12.5px] font-medium">
                {t.allDay ? "Off all day" : `Off ${clock(toMinutes(t.startTime))} – ${clock(toMinutes(t.endTime))}`}
                {t.reason ? <span className="font-normal opacity-75"> · {t.reason}</span> : null}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => onUnblock(t.id)}
                className="rounded-full p-1 text-muted-foreground hover:bg-[var(--fill-3)] hover:text-foreground disabled:opacity-50"
                aria-label="Remove time off"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        {jobs > 0 && (
          <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
            Blocking stops new bookings; jobs already booked stay put.
          </p>
        )}
      </div>
    );
  if (!schedule?.open) return <p className="text-[12.5px] text-muted-foreground">Closed — no online bookings.</p>;
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="tnum text-[12.5px] leading-snug text-foreground/85">
        Booking open {clock(schedule.openHour * 60)} – {clock(schedule.closeHour * 60)}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => onBlock(date)}
        className="cal-btn inline-flex h-7 shrink-0 items-center gap-1.5 px-2.5 text-[12px] font-medium disabled:opacity-50"
      >
        <Ban className="h-3.5 w-3.5" /> Block day
      </button>
    </div>
  );
}

/** Phones: the week as a strip of days above the day's grid. */
function DayStrip({
  days,
  selected,
  today,
  contents,
  schedules,
  onPick,
}: {
  days: string[];
  selected: string;
  today: string;
  contents: Map<string, DayContents>;
  schedules: Map<string, Hours | undefined>;
  onPick: (d: string) => void;
}) {
  return (
    <div className="grid shrink-0 grid-cols-7 border-b border-[var(--line-1)] px-1.5 py-2">
      {days.map((d) => {
        const isSel = d === selected;
        const c = contents.get(d);
        const closed = !schedules.get(d)?.open || c?.allDay.some((a) => a.kind === "off");
        return (
          <button key={d} type="button" onClick={() => onPick(d)} className="flex flex-col items-center gap-1">
            <span className={`text-[11px] ${closed ? "text-muted-foreground/55" : "text-muted-foreground"}`}>
              {fmt(d, { weekday: "narrow" })}
            </span>
            <span className="relative flex h-8 w-8 items-center justify-center">
              {isSel && (
                <motion.span
                  layoutId="cal-strip"
                  className="absolute inset-0 rounded-full bg-[var(--inverse)]"
                  transition={{ type: "spring", stiffness: 480, damping: 38 }}
                />
              )}
              <span
                className={`tnum relative text-[14.5px] font-semibold ${
                  isSel
                    ? "text-[var(--inverse-foreground)]"
                    : d === today
                      ? "text-foreground underline decoration-2 underline-offset-4"
                      : closed
                        ? "text-muted-foreground/55"
                        : "text-foreground"
                }`}
              >
                {Number(d.slice(8))}
              </span>
            </span>
            <span className={`h-1 w-1 rounded-full ${c?.jobs.length ? "bg-foreground/55" : "bg-transparent"}`} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * The Agenda view (and Week on a phone): day by day, a row per booking — the
 * day in the left column, the time, a coloured bar, who and what, and how
 * long — like Billables' Agenda. Free stretches of an hour or more show as
 * quiet dashed lines between jobs, the Sakani day-panel touch, so the shape
 * of each day reads at a glance.
 */
function Agenda({
  days,
  contents,
  show,
  schedules,
  today,
  showEmpty = false,
  onJob,
  onDay,
}: {
  days: string[];
  contents: Map<string, DayContents>;
  show: Show;
  schedules: Map<string, Hours | undefined>;
  today: string;
  showEmpty?: boolean;
  onJob: (j: Job) => void;
  onDay: (d: string) => void;
}) {
  const list = days
    .map((d) => ({ d, c: filterDay(contents.get(d), show) }))
    .filter(({ c }) => showEmpty || c.timed.length || c.allDay.length);
  if (!list.length)
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-muted-foreground">
        Nothing booked from here to the end of the month.
      </div>
    );
  return (
    <div data-cal-scroll className="admin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-24 sm:pb-6">
      {list.map(({ d, c }) => {
        const sched = schedules.get(d);
        type Row = { at: number; key: string; node: ReactNode };
        const rows: Row[] = [
          ...c.allDay.map((a) => ({ at: -1, key: `${a.kind}-${a.id}`, node: <AgendaRow allDay={a} onJob={onJob} /> })),
          ...c.timed.map((t) => ({ at: t.start, key: `${t.kind}-${t.id}`, node: <AgendaRow item={t} onJob={onJob} /> })),
          ...(c.timed.length
            ? freeGaps(c, sched).map(([a, b]) => ({
                at: a,
                key: `gap-${a}`,
                node: (
                  <div className="flex items-center gap-3 py-1 pl-[88px] pr-2 text-[11.5px] text-muted-foreground sm:pl-[104px]">
                    <span className="flex-1 border-t border-dashed border-[var(--line-3)]" />
                    <span className="tnum shrink-0">
                      Free {range(a, b)} · {duration(b - a)}
                    </span>
                    <span className="w-4 border-t border-dashed border-[var(--line-3)]" />
                  </div>
                ),
              }))
            : []),
        ].sort((a, b) => a.at - b.at || (a.key.startsWith("gap") ? 1 : -1));
        return (
          <section key={d} className="flex flex-col border-b border-[var(--line-1)] px-3 py-3 sm:flex-row sm:px-5">
            <button type="button" onClick={() => onDay(d)} className="mb-2 shrink-0 self-start text-left sm:mb-0 sm:w-36 sm:pt-1.5">
              <span className="block text-[13px] font-medium text-foreground">
                {d === today ? "Today" : fmt(d, { weekday: "long" })}
              </span>
              <span className="block text-[12px] text-muted-foreground">{fmt(d, { month: "short", day: "numeric" })}</span>
            </button>
            <div className="min-w-0 flex-1 space-y-0.5">
              {rows.length ? (
                rows.map((r) => <div key={r.key}>{r.node}</div>)
              ) : (
                <p className="py-1.5 text-[12.5px] text-muted-foreground">{sched?.open ? "Nothing booked" : "Closed"}</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function AgendaRow({
  item,
  allDay,
  onJob,
}: {
  item?: TimedItem;
  allDay?: AllDayItem;
  onJob: (j: Job) => void;
}) {
  const t = item;
  const a = allDay;
  const time = t ? clock(t.start) : "All day";
  const color =
    t?.kind === "job" ? jobColor(t.job) : t?.kind === "off" || a?.kind === "off" ? "var(--warning)" : "var(--muted-foreground)";
  const title =
    t?.kind === "job"
      ? (t.job.client?.name ?? "Client")
      : t?.kind === "event"
        ? t.event.summary
        : a?.kind === "event"
          ? a.event.summary
          : (t?.kind === "off" ? t.off.reason : a?.kind === "off" ? a.off.reason : "") || "Time off";
  const sub =
    t?.kind === "job"
      ? `${t.job.serviceTitle} · ${t.job.location === "mobile" ? t.job.address || "Mobile" : "Drop-off"}`
      : t?.kind === "event" || a?.kind === "event"
        ? "Google Calendar"
        : "Not bookable online";
  const right = t ? duration(t.end - t.start) : "";
  const body = (
    <>
      <span className="tnum w-[76px] shrink-0 pt-px text-[12.5px] text-muted-foreground sm:w-[92px]">{time}</span>
      <span className="w-[3px] shrink-0 self-stretch rounded-full" style={{ background: color }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-foreground">{title}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{sub}</span>
      </span>
      {t?.kind === "job" && (
        <span className="tnum hidden shrink-0 text-[12.5px] font-medium text-foreground sm:block">{money(net(t.job))}</span>
      )}
      <span className="tnum w-12 shrink-0 text-right text-[12px] text-muted-foreground">{right}</span>
    </>
  );
  const cls =
    "flex w-full items-start gap-3 rounded-[8px] px-2 py-2 text-left transition-colors hover:bg-[var(--fill-1)]";
  if (t?.kind === "job")
    return (
      <button type="button" onClick={() => onJob(t.job)} className={cls}>
        {body}
      </button>
    );
  const link = t?.kind === "event" ? t.event.htmlLink : a?.kind === "event" ? a.event.htmlLink : null;
  if (link)
    return (
      <a href={link} target="_blank" rel="noreferrer" className={cls}>
        {body}
      </a>
    );
  return <div className={cls}>{body}</div>;
}

/**
 * The month as a wall calendar that fills the board, Billables style: each
 * day lists its bookings as single lines — a coloured dot, the time, the
 * client — and "+N more" when they don't fit. Clicking a line opens the job;
 * clicking the day anywhere else opens that day.
 */
function MonthBody({
  phone,
  anchor,
  days,
  contents,
  show,
  today,
  onDay,
  onJob,
}: {
  phone: boolean;
  anchor: string;
  days: string[];
  contents: Map<string, DayContents>;
  show: Show;
  today: string;
  onDay: (d: string) => void;
  onJob: (j: Job) => void;
}) {
  const month = anchor.slice(0, 7);
  const weeks = days.length / 7;
  const fits = weeks > 5 ? 3 : 4;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-7 border-b border-[var(--line-1)]">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
          <p
            key={d}
            className={`py-2 text-[12px] text-muted-foreground ${phone ? "text-center" : "px-2.5"} ${i ? "border-l border-[var(--line-1)]" : ""}`}
          >
            {phone ? d[0] : d}
          </p>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {days.map((d, i) => {
          const c = filterDay(contents.get(d), show);
          const outside = !d.startsWith(month);
          const lines: { key: string; node: ReactNode }[] = [
            ...c.allDay.map((a) => ({
              key: `${a.kind}-${a.id}`,
              node: (
                <MonthLine
                  color={a.kind === "off" ? "var(--warning)" : "var(--muted-foreground)"}
                  title={a.kind === "off" ? a.off.reason || "Day off" : a.event.summary}
                />
              ),
            })),
            ...c.timed.map((t) => ({
              key: `${t.kind}-${t.id}`,
              node:
                t.kind === "job" ? (
                  <MonthLine
                    color={jobColor(t.job)}
                    time={clock(t.start)}
                    title={t.job.client?.name ?? "Client"}
                    onClick={() => onJob(t.job)}
                  />
                ) : (
                  <MonthLine
                    color={t.kind === "off" ? "var(--warning)" : "var(--muted-foreground)"}
                    time={clock(t.start)}
                    title={t.kind === "off" ? t.off.reason || "Time off" : t.event.summary}
                  />
                ),
            })),
          ];
          const shown = lines.length > fits ? lines.slice(0, fits - 1) : lines;
          return (
            <div
              key={d}
              onClick={() => onDay(d)}
              className={`relative flex min-h-0 min-w-0 cursor-pointer flex-col overflow-clip p-1 transition-colors hover:bg-[var(--fill-1)] sm:p-1.5 ${
                i % 7 ? "border-l border-[var(--line-1)]" : ""
              } ${i >= 7 ? "border-t border-[var(--line-1)]" : ""}`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDay(d);
                }}
                aria-label={fmt(d, { weekday: "long", month: "long", day: "numeric" })}
                className={`tnum mb-0.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] ${phone ? "self-center" : "self-start"} ${
                  d === today
                    ? "bg-[var(--inverse)] font-semibold text-[var(--inverse-foreground)]"
                    : outside
                      ? "text-muted-foreground/45"
                      : "text-foreground"
                }`}
              >
                {Number(d.slice(8))}
              </button>

              {phone ? (
                <span className="mt-auto flex flex-wrap justify-center gap-[3px] pb-0.5">
                  {c.jobs.slice(0, 3).map((j) => (
                    <span key={j.id} className="h-1.5 w-1.5 rounded-full" style={{ background: jobColor(j) }} />
                  ))}
                </span>
              ) : (
                <div className={`min-w-0 ${outside ? "opacity-50" : ""}`}>
                  {shown.map((l) => (
                    <div key={l.key}>{l.node}</div>
                  ))}
                  {lines.length > shown.length && (
                    <p className="px-1.5 text-[11px] text-muted-foreground">+{lines.length - shown.length} more</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MonthLine({
  color,
  time,
  title,
  onClick,
}: {
  color: string;
  time?: string;
  title: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      {time && <span className="tnum shrink-0 text-muted-foreground">{time}</span>}
      <span className="truncate font-medium">{title}</span>
    </>
  );
  const cls = "flex w-full min-w-0 items-center gap-1.5 rounded-[4px] px-1.5 py-[2px] text-left text-[11.5px] text-foreground";
  return onClick ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`${cls} hover:bg-[var(--fill-2)]`}
    >
      {body}
    </button>
  ) : (
    <p className={cls}>{body}</p>
  );
}

/** Everything you need on the driveway: who, what car, where, how to reach them. */
function JobPanel({ job, onClose }: { job: Job | null; onClose: () => void }) {
  const start = job ? toMinutes(job.startTime) : 0;
  const phone = job?.client?.phone?.replace(/[^\d+]/g, "");
  const net = job ? (job.totalPrice ?? 0) - (job.discount ?? 0) : 0;
  const mapsUrl =
    job?.location === "mobile" && job.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.address)}`
      : null;

  return (
    <DetailPanel
      open={Boolean(job)}
      onClose={onClose}
      eyebrow={
        job ? `${fmt(job.date, { weekday: "long", month: "long", day: "numeric" })} · ${job.reference}` : ""
      }
      title={job?.client?.name ?? "Booking"}
      footer={
        <div className="grid gap-2">
          {/* Job mode: the on-site, step-by-step flow (admin.job.$id.tsx). */}
          {job && job.status !== "cancelled" && (
            <Link to="/admin/job/$id" params={{ id: job.id }} className="block">
              <Button variant="primary" className="w-full py-3 text-[14px]">
                <Play className="h-4 w-4" />
                {job.status === "completed" || job.jobFinishedAt
                  ? "Job summary"
                  : job.jobStartedAt
                    ? "Resume job"
                    : "Start job"}
              </Button>
            </Link>
          )}
          <Link to="/admin/appointments" className="block">
            <Button className="w-full">Manage in Appointments</Button>
          </Link>
        </div>
      }
    >
      {job && (
        <>
          <div
            className="cal-job mb-5 rounded-2xl px-4 py-3.5"
            style={{ "--c": jobColor(job) } as CSSProperties}
          >
            <p className="tnum cal-ink text-[12px] font-semibold">
              {range(start, start + job.durationMinutes)} · {duration(job.durationMinutes)}
            </p>
            <p className="mt-0.5 text-[17px] font-bold tracking-tight text-foreground">{job.serviceTitle}</p>
            {job.addOnTitles?.length ? (
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">+ {job.addOnTitles.join(", ")}</p>
            ) : null}
            <div className="mt-2.5 flex items-center justify-between">
              <StatusPill status={job.status} />
              <span className="tnum text-[16px] font-bold text-foreground">{money(net)}</span>
            </div>
          </div>

          {(phone || mapsUrl) && (
            <div className="mb-5 grid grid-cols-3 gap-2">
              {phone && (
                <a href={`tel:${phone}`} className="cal-quick">
                  <Phone className="h-4 w-4" /> Call
                </a>
              )}
              {phone && (
                <a href={`sms:${phone}`} className="cal-quick">
                  <MessageSquare className="h-4 w-4" /> Text
                </a>
              )}
              {mapsUrl && (
                <a href={mapsUrl} target="_blank" rel="noreferrer" className="cal-quick">
                  <MapPin className="h-4 w-4" /> Directions
                </a>
              )}
            </div>
          )}

          <DetailGroup title="Job">
            <DetailField label="Where" icon={job.location === "mobile" ? MapPin : Store}>
              {job.location === "mobile" ? job.address || "Mobile — no address" : "Drop-off at the shop"}
            </DetailField>
            {vehicleLine(job) && (
              <DetailField label="Vehicle" icon={Car}>
                {vehicleLine(job)}
              </DetailField>
            )}
            <DetailField label="Time" icon={Clock}>
              {range(start, start + job.durationMinutes)}
            </DetailField>
            <DetailField label="Payment">
              <span className="capitalize">{job.paymentStatus}</span>
              {job.amountPaid ? ` · ${money(job.amountPaid)} paid` : ""}
              {job.discount ? ` · ${money(job.discount)} discount` : ""}
            </DetailField>
            {job.notes && (
              <DetailField label="Notes">
                <span className="whitespace-pre-line">{job.notes}</span>
              </DetailField>
            )}
          </DetailGroup>

          <DetailGroup title="Client">
            {job.client?.phone && (
              <DetailField label="Phone" icon={Phone}>
                <a href={`tel:${phone}`} className="hover:text-primary">
                  {job.client.phone}
                </a>
              </DetailField>
            )}
            {job.client?.email && !job.client.email.endsWith("@phone.local") && (
              <DetailField label="Email" icon={Mail}>
                <a href={`mailto:${job.client.email}`} className="break-all hover:text-primary">
                  {job.client.email}
                </a>
              </DetailField>
            )}
          </DetailGroup>

          {job.googleEventId && (
            <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <ExternalLink className="h-3 w-3" /> Synced to Google Calendar
            </p>
          )}
        </>
      )}
    </DetailPanel>
  );
}
