import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "motion/react";
import {
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  Loader2,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Sparkles,
  StickyNote,
  Store,
  X,
} from "lucide-react";

import { finishJob, getJob, saveJob, startJob } from "@/lib/api/jobs.functions";
import { setBookingStatus } from "@/lib/api/admin.functions";
import { Button, ErrorNote, Spinner, money } from "@/components/admin/ui";
import { PhotoUploader } from "@/components/admin/PhotoUploader";
import { PACKAGE_LAYERS, clock, duration, fmt, jobColor, toMinutes, vehicleLine } from "@/components/admin/calendar/model";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

/*
  Job mode: one booking, start to finish, on the driveway. Built for a phone
  held in one hand (rebuilt 2026-12).

    0 Arrive        details, directions, "on my way" text, slide to start
    1 Before photos the car as it arrived
    2 Checklist     what the package promises, ticked off as you go
    3 After photos  the result
    4 Finish        tip, payment, mark complete

  The screen is a stopwatch first: a dark timer card with rolling digits and a
  ring that fills toward the booked length, so "how am I doing for time" is
  one glance. The step's one action sits in a bar pinned to the bottom, where
  a thumb finds it without looking, and the phone's bottom nav is hidden here.
  While the clock runs the screen is kept awake (Wake Lock), so it doesn't
  lock between photos.

  Everything is saved as you go: close the app mid-job and it reopens on the
  same step with the same boxes ticked. Animations move transform/opacity
  only (CLAUDE.md #27).
*/

export const Route = createFileRoute("/admin/job/$id")({
  ...adminRoute,
  loader: adminLoader(({ params }: { params: { id: string } }) => getJob({ data: { id: params.id } })),
  component: JobPage,
});

type Job = Awaited<ReturnType<typeof getJob>>;

const STEPS = [
  { label: "Arrive", icon: MapPin },
  { label: "Before", icon: Camera },
  { label: "Checklist", icon: ClipboardCheck },
  { label: "After", icon: Sparkles },
  { label: "Finish", icon: CreditCard },
] as const;

const METHODS = ["Cash", "E-transfer", "Card", "Other"];
const ANGLES = ["Front", "Rear", "Driver side", "Passenger side", "Wheels", "Interior", "Any damage"];
const SPRING = { type: "spring", stiffness: 420, damping: 36, mass: 0.7 } as const;

function JobPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStepState] = useState(0);
  const [dir, setDir] = useState(1);
  const [done, setDone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState(0);
  const [method, setMethod] = useState<string | null>(null);
  const [justFinished, setJustFinished] = useState(false);

  const loadWith = useCallback(async (given?: Job) => {
    try {
      const j = given ?? (await getJob({ data: { id } }));
      setJob(j);
      setDone(j.booking.jobChecklist ?? []);
      // Resume where it was left. A finished job opens on its summary.
      setStepState(j.booking.jobFinishedAt || j.booking.status === "completed" ? 4 : (j.booking.jobStep ?? 0));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this job.");
    }
  }, [id]);
  const load = useCallback(() => loadWith(), [loadWith]);
  usePreloaded(Route.useLoaderData(), loadWith);

  const running = Boolean(job?.booking.jobStartedAt) && !job?.booking.jobFinishedAt && job?.booking.status !== "completed";
  useWakeLock(running);

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStepState(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void saveJob({ data: { id, step: next } }).catch(() => undefined);
  };

  // Checklist ticks save after a short pause, so tapping through five items
  // is one request, not five, and never blocks the tap itself.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const toggle = (item: string) => {
    setDone((prev) => {
      const next = prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item];
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void saveJob({ data: { id, checklist: next } }).catch(() => undefined), 500);
      return next;
    });
    buzz(8);
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!job) return <Spinner label="Opening job…" />;

  const b = job.booking;
  const color = jobColor(b);
  const start = toMinutes(b.startTime);
  const name = job.client?.name ?? "Customer";
  const first = name.split(" ")[0];
  const phone = job.client?.phone?.replace(/[^\d+]/g, "");
  const mapsUrl =
    b.location === "mobile" && b.address ? `https://maps.apple.com/?daddr=${encodeURIComponent(b.address)}` : null;
  const finished = Boolean(b.jobFinishedAt) || b.status === "completed";
  const onMyWay = `sms:${phone}&body=${encodeURIComponent(
    `Hi ${first}, it's ${job.businessName}. I'm on my way and will see you around ${clock(start)}.`,
  )}`;
  const checkedCount = done.filter((d) => job.checklist.includes(d)).length;
  const maxStep = Math.max(step, b.jobStep ?? 0);

  const begin = async () => {
    setBusy(true);
    try {
      const r = await startJob({ data: { id } });
      if (r.booking) setJob({ ...job, booking: r.booking });
      buzz([12, 50, 12]);
      go(1);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the job.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const finish = async (paid: boolean) => {
    setBusy(true);
    try {
      await finishJob({ data: { id, paid, tip, method: paid ? (method ?? undefined) : undefined } });
      // Completion through the normal path: calendar, webhooks and emails
      // behave exactly as from Appointments.
      await setBookingStatus({ data: { bookingId: id, status: "completed" } });
      setJustFinished(true);
      await load();
      buzz([10, 40, 10, 40, 30]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't finish the job.");
    } finally {
      setBusy(false);
    }
  };

  // The step's action, rendered in the pinned bar outside the sliding
  // content (a transformed parent would break position: fixed).
  let action: ReactNode = null;
  if (step === 0) {
    action = b.jobStartedAt ? (
      <Primary onClick={() => go(1)}>
        Continue job <ChevronRight className="h-5 w-5" />
      </Primary>
    ) : (
      <SlideToStart busy={busy} onDone={begin} />
    );
  } else if (step === 1) {
    action = <Primary onClick={() => go(2)}>Next: checklist</Primary>;
  } else if (step === 2) {
    action = (
      <Primary onClick={() => go(3)}>
        {checkedCount === job.checklist.length ? "Next: after photos" : `Next: after photos (${checkedCount}/${job.checklist.length})`}
      </Primary>
    );
  } else if (step === 3) {
    action = <Primary onClick={() => go(4)}>Next: take payment</Primary>;
  } else if (step === 4 && !finished) {
    const total = job.owed + tip;
    action = (
      <>
        <Primary busy={busy} tone="success" onClick={() => void finish(true)}>
          <CheckCircle2 className="h-5 w-5" /> {job.owed > 0 ? `Paid ${money(total)}, finish job` : "Finish job"}
        </Primary>
        {job.owed > 0 && (
          <Button className="h-11 w-full" variant="ghost" disabled={busy} onClick={() => void finish(false)}>
            Not paid yet, finish anyway
          </Button>
        )}
      </>
    );
  } else if (step === 4 && finished) {
    action = <Primary onClick={() => navigate({ to: "/admin/calendar" })}>Back to calendar</Primary>;
  }

  return (
    <div className="mx-auto max-w-xl pb-40 lg:pb-10">
      {/* Top bar: close, who and what, step count. */}
      <div className="mb-4 flex items-center gap-3">
        <Link
          to="/admin/calendar"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--line-2)] bg-[var(--card)] text-foreground transition-transform active:scale-90"
          aria-label="Close job, back to calendar"
        >
          <X className="h-[18px] w-[18px]" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[20px] font-semibold leading-tight tracking-[-0.03em] text-foreground">{name}</h1>
          <p className="tnum truncate text-[12.5px] text-muted-foreground">
            {fmt(b.date, { weekday: "short", month: "short", day: "numeric" })} · {b.serviceTitle} · {b.reference}
          </p>
        </div>
        <span className="tnum shrink-0 rounded-full bg-[var(--fill-2)] px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
          {Math.min(step + 1, 5)}/5
        </span>
      </div>

      <TimerCard job={job} color={color} finished={finished} />

      <StepProgress
        step={step}
        maxStep={maxStep}
        finished={finished}
        started={Boolean(b.jobStartedAt)}
        onGo={go}
      />

      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.div
          key={step}
          custom={dir}
          initial={{ opacity: 0, x: dir * 48 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -48 }}
          transition={SPRING}
        >
          {step === 0 && (
            <StepCard title="Arrive" subtitle="Everything you need before you knock.">
              <div className="flex items-start gap-3 rounded-[12px] border border-[var(--line-1)] bg-[var(--fill-1)] p-3.5">
                <span className="mt-1 h-9 w-1 shrink-0 rounded-full" style={{ background: color }} />
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold tracking-[-0.02em] text-foreground">{b.serviceTitle}</p>
                  <p className="tnum text-[12.5px] text-muted-foreground">
                    {clock(start)} · {duration(b.durationMinutes)} booked
                  </p>
                  {b.addOnTitles?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {b.addOnTitles.map((t) => (
                        <span key={t} className="rounded-[6px] bg-[var(--card)] px-2 py-0.5 text-[12px] text-foreground ring-1 ring-inset ring-[var(--line-2)]">
                          + {t}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="mt-3 divide-y divide-[var(--line-1)] rounded-[12px] border border-[var(--line-1)]">
                <InfoRow icon={b.location === "mobile" ? MapPin : Store} label={b.location === "mobile" ? "Address" : "Where"}>
                  {b.location === "mobile" ? b.address || "Mobile, no address given" : "Drop-off at the shop"}
                </InfoRow>
                {vehicleLine(b) && (
                  <InfoRow icon={Car} label="Vehicle">
                    {vehicleLine(b)}
                  </InfoRow>
                )}
              </div>

              {b.notes && (
                <div className="mt-3 flex gap-3 rounded-[12px] bg-[var(--warning-soft)] px-3.5 py-3">
                  <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-[var(--warning)]">Customer notes</p>
                    <p className="mt-0.5 whitespace-pre-line text-[13.5px] leading-relaxed text-foreground">{b.notes}</p>
                  </div>
                </div>
              )}

              {(mapsUrl || phone) && (
                <div
                  className="mt-3 grid gap-2"
                  style={{ gridTemplateColumns: `repeat(${(mapsUrl ? 1 : 0) + (phone ? 2 : 0)}, minmax(0, 1fr))` }}
                >
                  {mapsUrl && (
                    <QuickAction href={mapsUrl} external icon={Navigation} index={0}>
                      Directions
                    </QuickAction>
                  )}
                  {phone && (
                    <QuickAction href={onMyWay} icon={MessageSquare} index={1}>
                      On my way
                    </QuickAction>
                  )}
                  {phone && (
                    <QuickAction href={`tel:${phone}`} icon={Phone} index={2}>
                      Call
                    </QuickAction>
                  )}
                </div>
              )}
            </StepCard>
          )}

          {(step === 1 || step === 3) && (
            <StepCard
              title={step === 1 ? "Before photos" : "After photos"}
              subtitle={
                step === 1
                  ? "The car as it arrived. Get any damage up close."
                  : "Same angles as before. These make the best before/afters."
              }
            >
              <div className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {ANGLES.map((a, i) => (
                  <motion.span
                    key={a}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...SPRING, delay: 0.04 * i }}
                    className="shrink-0 rounded-full border border-[var(--line-2)] px-2.5 py-1 text-[12px] text-muted-foreground"
                  >
                    {a}
                  </motion.span>
                ))}
              </div>
              <PhotoUploader bookingId={id} defaultKind={step === 1 ? "before" : "after"} />
            </StepCard>
          )}

          {step === 2 && (
            <ChecklistStep items={job.checklist} done={done} color={color} onToggle={toggle} />
          )}

          {step === 4 &&
            (finished ? (
              <Summary job={job} checked={checkedCount} celebrate={justFinished} />
            ) : (
              <FinishStep job={job} tip={tip} setTip={setTip} method={method} setMethod={setMethod} />
            ))}
        </motion.div>
      </AnimatePresence>

      <ActionBar stepKey={`${step}-${finished}-${Boolean(b.jobStartedAt)}`}>{action}</ActionBar>
    </div>
  );
}

// --------------------------------------------------------------------------
// Timer

/** The stopwatch card. Ticks once a second in its own component, so the rest of the page doesn't re-render. */
function TimerCard({ job, color, finished }: { job: Job; color: string; finished: boolean }) {
  const b = job.booking;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [finished]);

  const booked = b.durationMinutes * 60;
  const startedAt = b.jobStartedAt ? Date.parse(b.jobStartedAt) : null;
  const endAt = b.jobFinishedAt ? Date.parse(b.jobFinishedAt) : now;
  const secs = startedAt ? Math.max(0, Math.floor((endAt - startedAt) / 1000)) : 0;
  const over = startedAt !== null && secs > booked;
  const progress = startedAt ? Math.min(1, secs / booked) : 0;

  // Before the start: how far off the booked time we are.
  const scheduled = new Date(`${b.date}T${b.startTime}:00`).getTime();
  const untilStart = Math.round((scheduled - now) / 60000);

  let state: string;
  let detail: string;
  if (finished) {
    state = "Done";
    detail = `${duration(Math.max(1, Math.round(secs / 60)))} on site, ${duration(b.durationMinutes)} booked`;
  } else if (startedAt) {
    state = over ? "Running over" : "On the clock";
    const left = Math.round((booked - secs) / 60);
    const doneBy = new Date(now + Math.max(0, booked - secs) * 1000);
    detail = over
      ? `${duration(-left || 1)} past the ${duration(b.durationMinutes)} booked`
      : `${duration(Math.max(1, left))} left · done by ${doneBy.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  } else {
    state = "Not started";
    detail =
      untilStart > 0
        ? `Booked for ${clock(toMinutes(b.startTime))}, in ${duration(untilStart)}`
        : untilStart === 0
          ? `Booked for ${clock(toMinutes(b.startTime))}, right now`
          : `Booked for ${clock(toMinutes(b.startTime))}, ${duration(-untilStart)} ago`;
  }

  const ringColor = finished ? "var(--viz-green)" : over ? "var(--viz-amber)" : color;
  const R = 40;
  const C = 2 * Math.PI * R;

  return (
    <section
      className="relative mb-4 overflow-hidden rounded-[20px] bg-[oklch(0.19_0.012_260)] p-4 text-white ring-1 ring-white/10 sm:p-5"
      style={
        {
          "--c": ringColor,
          backgroundImage: `radial-gradient(120% 90% at 100% 0%, color-mix(in oklch, ${ringColor} 24%, transparent), transparent 60%)`,
        } as CSSProperties
      }
      aria-label="Job timer"
    >
      <div className="flex items-center gap-4">
        <div className="relative h-[92px] w-[92px] shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
            <circle cx="50" cy="50" r={R} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth="8" />
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke={ringColor}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - progress)}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {finished ? (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 20 }}>
                <Check className="h-7 w-7 text-[var(--viz-green)]" strokeWidth={3} />
              </motion.span>
            ) : (
              <>
                <span className="tnum text-[17px] font-semibold leading-none">{Math.round(progress * 100)}%</span>
                <span className="mt-1 text-[10.5px] text-white/50">of booked</span>
              </>
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[12.5px] font-medium text-white/70">
            <LiveDot on={Boolean(startedAt) && !finished} color={ringColor} />
            {state}
          </p>
          <RollingClock seconds={secs} dim={!startedAt} />
          <p className="tnum mt-1 truncate text-[12.5px] text-white/60">{detail}</p>
        </div>
      </div>
    </section>
  );
}

function LiveDot({ on, color }: { on: boolean; color: string }) {
  return (
    <span className="relative flex h-2 w-2">
      {on && (
        <motion.span
          className="absolute inset-0 rounded-full"
          style={{ background: color }}
          animate={{ scale: [1, 2.6], opacity: [0.6, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
        />
      )}
      <span className="relative h-2 w-2 rounded-full" style={{ background: on ? color : "rgb(255 255 255 / 0.3)" }} />
    </span>
  );
}

/** H:MM:SS where each digit rolls when it changes, like a split-flap clock. */
function RollingClock({ seconds, dim }: { seconds: number; dim: boolean }) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const text = `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  const chars = text.split("");
  return (
    <p
      className={`tnum mt-0.5 flex text-[44px] font-semibold leading-none tracking-[-0.03em] sm:text-[52px] ${dim ? "text-white/35" : "text-white"}`}
      aria-label={`${h} hours ${m} minutes ${s} seconds`}
    >
      {chars.map((c, i) => {
        // Keyed from the right, so seconds stay the same element when the
        // hours digit grows from 9 to 10.
        const pos = chars.length - i;
        return c === ":" ? (
          <span key={`sep-${pos}`} className="px-[0.04em] text-white/40">
            :
          </span>
        ) : (
          <Digit key={`d-${pos}`} d={c} />
        );
      })}
    </p>
  );
}

function Digit({ d }: { d: string }) {
  return (
    <span className="relative inline-flex h-[1.08em] w-[0.6em] justify-center overflow-hidden" aria-hidden>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={d}
          initial={{ y: "-90%", opacity: 0 }}
          animate={{ y: "0%", opacity: 1 }}
          exit={{ y: "90%", opacity: 0 }}
          transition={{ type: "spring", stiffness: 520, damping: 34 }}
          className="inline-block"
        >
          {d}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Keeps the screen on while the clock runs, so it doesn't lock between photos. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const l = await navigator.wakeLock.request("screen");
        if (cancelled) void l.release();
        else lock = l;
      } catch {
        // Battery saver or an unsupported browser: the timer works anyway.
      }
    };
    // The lock drops whenever the tab is hidden; take it again on return.
    const onVisible = () => document.visibilityState === "visible" && void request();
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [on]);
}

function buzz(pattern: number | number[]) {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(pattern);
}

// --------------------------------------------------------------------------
// Progress and layout

/** Five segments that fill as you go; tap a reached one to jump back. */
function StepProgress({
  step,
  maxStep,
  finished,
  started,
  onGo,
}: {
  step: number;
  maxStep: number;
  finished: boolean;
  started: boolean;
  onGo: (i: number) => void;
}) {
  return (
    <ol className="mb-4 grid grid-cols-5 gap-1.5">
      {STEPS.map((s, i) => {
        const filled = finished || i < step;
        const active = i === step && !finished;
        const reachable = i <= maxStep && (i === 0 || started);
        const Icon = s.icon;
        return (
          <li key={s.label}>
            <button
              type="button"
              disabled={!reachable || i === step}
              onClick={() => onGo(i)}
              aria-current={active ? "step" : undefined}
              className="group flex w-full flex-col gap-1.5 py-1 text-left disabled:cursor-default"
            >
              <span className="relative block h-1.5 overflow-hidden rounded-full bg-[var(--fill-3)]">
                <motion.span
                  className="absolute inset-0 origin-left rounded-full bg-foreground"
                  initial={false}
                  animate={{ scaleX: filled ? 1 : active ? 0.5 : 0 }}
                  transition={{ type: "spring", stiffness: 260, damping: 32 }}
                />
              </span>
              <span
                className={`flex items-center gap-1 text-[11.5px] font-medium transition-colors ${
                  active ? "text-foreground" : filled ? "text-muted-foreground" : "text-muted-foreground/50"
                }`}
              >
                {filled ? <Check className="h-3 w-3" strokeWidth={3} /> : <Icon className="hidden h-3 w-3 sm:block" />}
                <span className="truncate">{s.label}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function StepCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[20px] border border-[var(--line-2)] bg-[var(--card)]">
      <header className="px-4 pb-3 pt-4 sm:px-5">
        <h2 className="text-[19px] font-semibold tracking-[-0.03em] text-foreground">{title}</h2>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{subtitle}</p>
      </header>
      <div className="px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>
    </section>
  );
}

/**
 * The step's one action. Pinned to the bottom of the screen on phones (the
 * bottom nav is hidden in job mode), inline under the card on desktop. The
 * contents crossfade when the step changes; the bar itself never moves.
 */
function ActionBar({ stepKey, children }: { stepKey: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-[var(--background)] from-65% to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8 lg:static lg:mt-4 lg:bg-none lg:p-0">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={stepKey}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
          className="mx-auto max-w-xl space-y-2"
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

// --------------------------------------------------------------------------
// Controls

/**
 * Slide to start: a deliberate gesture, so the clock never starts from a
 * pocket tap. Drag the knob past 85% to start; let go earlier and it springs
 * back. Keyboard: focus the knob and press Enter or Space. A plain tap nudges
 * the knob to show which way to slide.
 */
function SlideToStart({ busy, onDone }: { busy: boolean; onDone: () => Promise<boolean> }) {
  const [track, setTrack] = useState<HTMLDivElement | null>(null);
  const [max, setMax] = useState(0);
  const [fired, setFired] = useState(false);
  const x = useMotionValue(0);
  const labelOpacity = useTransform(x, [0, Math.max(1, max * 0.6)], [1, 0]);
  const fillScale = useTransform(x, [0, Math.max(1, max)], [0, 1]);
  const KNOB = 56;
  const PAD = 4;

  // Measured from a callback ref held in state (CLAUDE.md #14).
  useEffect(() => {
    if (!track) return;
    const measure = () => setMax(Math.max(0, track.clientWidth - KNOB - PAD * 2));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  }, [track]);

  const fire = async () => {
    if (fired || busy) return;
    setFired(true);
    void animate(x, max, SPRING);
    const ok = await onDone();
    if (!ok) {
      setFired(false);
      void animate(x, 0, SPRING);
    }
  };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (x.get() > max * 0.85 || info.velocity.x > 900) void fire();
    else void animate(x, 0, { type: "spring", stiffness: 500, damping: 30 });
  };

  return (
    <div
      ref={setTrack}
      className="relative h-16 select-none overflow-hidden rounded-full bg-[var(--inverse)] p-1 text-[var(--inverse-foreground)]"
    >
      {/* Fill that follows the knob. scaleX, not width (CLAUDE.md #27). */}
      <motion.div
        aria-hidden
        className="absolute inset-y-0 left-0 w-full origin-left bg-[var(--viz-green)]/25"
        style={{ scaleX: fillScale }}
      />
      <motion.div
        aria-hidden
        style={{ opacity: labelOpacity }}
        className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 pl-12 text-[15.5px] font-semibold"
      >
        Slide to start the job
        <span className="flex">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              animate={{ opacity: [0.2, 1, 0.2] }}
              transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.15 }}
            >
              <ChevronRight className="-ml-2 h-4 w-4" />
            </motion.span>
          ))}
        </span>
      </motion.div>
      <motion.button
        type="button"
        aria-label="Start the job"
        drag={fired ? false : "x"}
        dragConstraints={{ left: 0, right: max }}
        dragElastic={0.04}
        dragMomentum={false}
        onDragEnd={onDragEnd}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void fire();
          }
        }}
        onTap={() => {
          if (!fired && x.get() < 4) void animate(x, [0, 28, 0], { duration: 0.5, ease: "easeInOut" });
        }}
        style={{ x, width: KNOB, height: KNOB }}
        className="relative z-10 flex touch-none items-center justify-center rounded-full bg-[var(--viz-green)] text-black shadow-[0_2px_10px_rgb(0_0_0/0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        {busy || fired ? <Loader2 className="h-5 w-5 animate-spin" /> : <ChevronRight className="h-6 w-6" strokeWidth={2.5} />}
      </motion.button>
    </div>
  );
}

/** The one big button each step ends with. */
function Primary({
  children,
  onClick,
  busy = false,
  tone = "inverse",
}: {
  children: ReactNode;
  onClick: () => void;
  busy?: boolean;
  tone?: "inverse" | "success";
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      disabled={busy}
      onClick={onClick}
      className={`flex h-14 w-full items-center justify-center gap-2 rounded-full text-[15.5px] font-semibold transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-60 ${
        tone === "success" ? "bg-[var(--viz-green)] text-black" : "bg-[var(--inverse)] text-[var(--inverse-foreground)]"
      }`}
    >
      {busy ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" /> Saving…
        </>
      ) : (
        children
      )}
    </motion.button>
  );
}

function InfoRow({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-3.5 py-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-[11.5px] text-muted-foreground">{label}</p>
        <p className="text-[14px] leading-snug text-foreground">{children}</p>
      </div>
    </div>
  );
}

/** Big square shortcut (directions, text, call), sized for a thumb. */
function QuickAction({
  href,
  external = false,
  icon: Icon,
  index,
  children,
}: {
  href: string;
  external?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  index: number;
  children: ReactNode;
}) {
  return (
    <motion.a
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRING, delay: 0.08 + index * 0.05 }}
      whileTap={{ scale: 0.95 }}
      className="flex min-h-[80px] flex-col items-center justify-center gap-2 rounded-[14px] border border-[var(--line-2)] bg-[var(--card)] px-2 py-3 text-center text-[12.5px] font-medium text-foreground"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--fill-2)]">
        <Icon className="h-4 w-4" />
      </span>
      {children}
    </motion.a>
  );
}

/** A big choice tile (tip preset, payment method). */
function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <motion.button
      type="button"
      aria-pressed={on}
      onClick={() => {
        buzz(6);
        onClick();
      }}
      whileTap={{ scale: 0.95 }}
      className={`relative flex min-h-[52px] flex-col items-center justify-center rounded-[14px] border px-2 py-2 text-[13.5px] font-semibold transition-colors ${
        on ? "border-foreground bg-foreground text-[var(--card)]" : "border-[var(--line-2)] bg-[var(--card)] text-foreground"
      }`}
    >
      {children}
    </motion.button>
  );
}

/** Money that counts up to its value, and re-counts when it changes. */
function CountUp({ value, className }: { value: number; className?: string }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => money(Math.round(v)));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.6, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [mv, value]);
  return <motion.span className={className}>{text}</motion.span>;
}

// --------------------------------------------------------------------------
// Steps

function ChecklistStep({
  items,
  done,
  color,
  onToggle,
}: {
  items: string[];
  done: string[];
  color: string;
  onToggle: (item: string) => void;
}) {
  const count = done.filter((d) => items.includes(d)).length;
  const all = count === items.length && items.length > 0;
  const next = items.find((i) => !done.includes(i));
  const R = 22;
  const C = 2 * Math.PI * R;

  return (
    <StepCard title="Checklist" subtitle="What the package promises. Tick each one as you finish it.">
      <div className="mb-3 flex items-center gap-3 rounded-[12px] bg-[var(--fill-1)] p-3">
        <div className="relative h-12 w-12 shrink-0">
          <svg viewBox="0 0 50 50" className="h-full w-full -rotate-90">
            <circle cx="25" cy="25" r={R} fill="none" stroke="var(--fill-3)" strokeWidth="5" />
            <circle
              cx="25"
              cy="25"
              r={R}
              fill="none"
              stroke={all ? "var(--viz-green)" : color}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - count / Math.max(1, items.length))}
              className="transition-[stroke-dashoffset] duration-500 ease-out"
            />
          </svg>
          <span className="tnum absolute inset-0 flex items-center justify-center text-[12px] font-semibold text-foreground">
            {count}/{items.length}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={all ? "all" : next}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              <p className="text-[12px] text-muted-foreground">{all ? "All done" : "Up next"}</p>
              <p className="truncate text-[14px] font-medium text-foreground">
                {all ? "Everything's ticked. Time for after photos." : next}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <ul className="space-y-2">
        {items.map((item, i) => {
          const on = done.includes(item);
          return (
            <motion.li
              key={item}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...SPRING, delay: Math.min(i, 10) * 0.035 }}
            >
              <motion.button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onToggle(item)}
                whileTap={{ scale: 0.98 }}
                className={`flex min-h-14 w-full items-center gap-3.5 rounded-[14px] border px-3.5 py-3 text-left transition-colors duration-200 ${
                  on ? "border-[var(--line-1)] bg-[var(--fill-1)]" : "border-[var(--line-2)] bg-[var(--card)]"
                }`}
              >
                <span
                  className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${
                    on ? "bg-[var(--success)] text-[var(--card)]" : "ring-2 ring-inset ring-[var(--line-3)]"
                  }`}
                >
                  <AnimatePresence>
                    {on && (
                      <>
                        <motion.span
                          initial={{ scale: 0, rotate: -45 }}
                          animate={{ scale: 1, rotate: 0 }}
                          exit={{ scale: 0 }}
                          transition={{ type: "spring", stiffness: 600, damping: 22 }}
                        >
                          <Check className="h-4 w-4" strokeWidth={3} />
                        </motion.span>
                        {/* A ring that pops outward on tick. */}
                        <motion.span
                          className="absolute inset-0 rounded-full border-2 border-[var(--success)]"
                          initial={{ scale: 1, opacity: 0.7 }}
                          animate={{ scale: 1.9, opacity: 0 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.45, ease: "easeOut" }}
                        />
                      </>
                    )}
                  </AnimatePresence>
                </span>
                <span
                  className={`text-[14.5px] leading-snug transition-colors ${
                    on ? "text-muted-foreground line-through decoration-[var(--line-3)]" : "text-foreground"
                  }`}
                >
                  {item}
                </span>
              </motion.button>
            </motion.li>
          );
        })}
      </ul>
    </StepCard>
  );
}

function FinishStep({
  job,
  tip,
  setTip,
  method,
  setMethod,
}: {
  job: Job;
  tip: number;
  setTip: (n: number) => void;
  method: string | null;
  setMethod: (m: string) => void;
}) {
  const base = job.owed;
  const presets = [0, 0.1, 0.15, 0.2].map((p) => Math.round(base * p));

  return (
    <StepCard title="Take payment" subtitle="Pick the tip and how they paid, then close the job.">
      <div className="rounded-[16px] bg-[var(--fill-1)] px-4 py-6 text-center">
        <p className="text-[12.5px] text-muted-foreground">{base > 0 ? "Amount due" : "Already paid in full"}</p>
        <CountUp
          value={base + tip}
          className="tnum mt-1 block text-[46px] font-semibold leading-none tracking-[-0.04em] text-foreground"
        />
        <AnimatePresence initial={false}>
          {tip > 0 && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="tnum mt-2 text-[12.5px] text-muted-foreground"
            >
              {money(base)} + {money(tip)} tip
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {base > 0 && (
        <>
          <p className="mb-2 mt-5 text-[13px] font-medium text-foreground">Tip</p>
          <div className="grid grid-cols-4 gap-2">
            {presets.map((t, i) => (
              <Choice key={i} on={tip === t} onClick={() => setTip(t)}>
                {i === 0 ? "None" : `${[0, 10, 15, 20][i]}%`}
                {i > 0 && <span className="tnum text-[11px] font-medium opacity-70">{money(t)}</span>}
              </Choice>
            ))}
          </div>

          <p className="mb-2 mt-5 text-[13px] font-medium text-foreground">Paid by</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {METHODS.map((m) => (
              <Choice key={m} on={method === m} onClick={() => setMethod(m)}>
                {m}
              </Choice>
            ))}
          </div>
        </>
      )}
    </StepCard>
  );
}

/** The end card. Celebrates with a burst only when the job was just finished, not on a revisit. */
function Summary({ job, checked, celebrate }: { job: Job; checked: number; celebrate: boolean }) {
  const b = job.booking;
  const minutes =
    b.jobStartedAt && b.jobFinishedAt
      ? Math.max(1, Math.round((Date.parse(b.jobFinishedAt) - Date.parse(b.jobStartedAt)) / 60000))
      : 0;
  const total = (b.totalPrice ?? 0) - (b.discount ?? 0) + (b.tip ?? 0);

  return (
    <section className="relative overflow-hidden rounded-[20px] border border-[var(--line-2)] bg-[var(--card)]">
      <div className="relative px-6 pb-6 pt-9 text-center">
        <div className="relative mx-auto h-20 w-20">
          {celebrate && <Burst />}
          {/* Two soft rings that ripple out once. */}
          {[0, 1].map((i) => (
            <motion.span
              key={i}
              className="absolute inset-0 rounded-full bg-[var(--success)]"
              initial={{ scale: 1, opacity: 0.25 }}
              animate={{ scale: 1.9, opacity: 0 }}
              transition={{ duration: 1.1, delay: 0.15 + i * 0.25, ease: "easeOut" }}
            />
          ))}
          <motion.div
            initial={{ scale: 0.3, opacity: 0, rotate: -30 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 16 }}
            className="relative flex h-20 w-20 items-center justify-center rounded-full bg-[var(--success)] text-[var(--card)]"
          >
            <Check className="h-10 w-10" strokeWidth={3} />
          </motion.div>
        </div>
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 0.2 }}>
          <h2 className="mt-6 text-[24px] font-semibold tracking-[-0.03em] text-foreground">Job done</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            {b.serviceTitle} for {job.client?.name ?? "the customer"}
          </p>
        </motion.div>

        <dl className="mt-6 grid grid-cols-3 divide-x divide-[var(--line-1)] rounded-[14px] bg-[var(--fill-1)] py-3.5">
          {[
            { label: "Time on site", value: minutes ? duration(minutes) : "—" },
            { label: "Checklist", value: `${checked}/${job.checklist.length}` },
            { label: b.paymentStatus === "paid" ? "Paid" : "Still owed", value: money(b.paymentStatus === "paid" ? total : job.owed) },
          ].map((s, i) => (
            <motion.div
              key={s.label}
              className="min-w-0 px-2"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...SPRING, delay: 0.3 + i * 0.07 }}
            >
              <dd className="tnum truncate text-[16px] font-semibold tracking-[-0.02em] text-foreground">{s.value}</dd>
              <dt className="mt-0.5 text-[11.5px] text-muted-foreground">{s.label}</dt>
            </motion.div>
          ))}
        </dl>

        <Link
          to="/admin/appointments"
          className="mt-4 inline-block text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Open in Appointments
        </Link>
      </div>
    </section>
  );
}

/** Confetti: small pieces in the package colours flying out from the check. Transform and opacity only. */
function Burst() {
  const colors = PACKAGE_LAYERS.map((p) => p.color);
  const pieces = Array.from({ length: 18 }, (_, i) => {
    const angle = (i / 18) * Math.PI * 2 + (i % 2 ? 0.15 : -0.1);
    const dist = 70 + (i % 3) * 22;
    return {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      rotate: (i % 2 ? 1 : -1) * (120 + i * 20),
      color: colors[i % colors.length],
      round: i % 3 === 0,
    };
  });
  return (
    <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
      {pieces.map((p, i) => (
        <motion.span
          key={i}
          className={`absolute -ml-1 -mt-1 h-2 ${p.round ? "w-2 rounded-full" : "w-1.5 rounded-[1px]"}`}
          style={{ background: p.color }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
          animate={{ x: p.x, y: p.y + 30, opacity: 0, scale: 1, rotate: p.rotate }}
          transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1], delay: 0.05 }}
        />
      ))}
    </div>
  );
}
