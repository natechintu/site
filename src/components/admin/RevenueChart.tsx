import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BarChart3, LineChart } from "lucide-react";

import { money } from "./ui";

export type ChartPoint = {
  key: string;
  label: string;
  revenue: number;
  /** Confirmed-but-not-done work in the same period. Optional. */
  booked?: number;
  jobs: number;
  bookedJobs?: number;
  start?: string;
  end?: string;
  /**
   * The part of `revenue` that was tips. Optional; when present it is drawn as
   * the top slice of the revenue bar (it is already inside the total, so it
   * never makes the bar taller).
   */
  tips?: number;
};

export type ChartMode = "bars" | "area";

// Height of the label row under the plot. The tooltip and the gridlines are
// positioned against the plot area, so this has to be one shared number.
const LABEL_ROW = 22;

/**
 * A round axis ceiling with four even steps above the peak, so gridlines land
 * on numbers a person would say out loud ($500, $1k, $1.5k) instead of
 * fractions of whatever the busiest month happened to be. Both views use it,
 * so bars and line are drawn on the same scale.
 */
export function niceScale(peak: number, steps = 4): { max: number; ticks: number[] } {
  const top = Math.max(peak, 100);
  const rough = top / steps;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const ticks = Array.from({ length: steps + 1 }, (_, i) => step * i);
  return { max: step * steps, ticks };
}

/** "$1.2k" — for axis labels, where full figures would crowd the plot. */
export function compactMoney(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${trim(abs / 1_000_000)}m`;
  if (abs >= 1000) return `${sign}$${trim(abs / 1000)}k`;
  return `${sign}$${Math.round(abs)}`;
}

function trim(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

/**
 * Which x-axis labels to show. Twelve "Aug 31"-style labels will not fit
 * across a phone, so below `sm` roughly six survive and on desktop roughly
 * twelve. Hidden with `invisible`, not `display`, so every column keeps an
 * identical width and nothing shifts.
 */
export function labelVisibility(i: number, count: number): string {
  const phoneStep = Math.max(1, Math.ceil(count / 6));
  const deskStep = Math.max(1, Math.ceil(count / 12));
  return `${i % phoneStep !== 0 ? "max-sm:invisible" : ""} ${i % deskStep !== 0 ? "sm:invisible" : ""}`;
}

/**
 * Keep a tooltip inside the chart: anchored by its left edge near the start,
 * by its right edge near the end, centred everywhere else.
 */
export function tooltipAnchor(i: number, count: number): { left: string; x: string } {
  const centre = ((i + 0.5) / count) * 100;
  const frac = (i + 0.5) / count;
  if (frac < 0.2) return { left: `${centre}%`, x: "-12%" };
  if (frac > 0.8) return { left: `${centre}%`, x: "-88%" };
  return { left: `${centre}%`, x: "-50%" };
}

/** The axis column and gridlines shared by every chart on the analytics pages. */
export function ChartFrame({
  ticks,
  max,
  height,
  children,
}: {
  ticks: number[];
  max: number;
  height: number;
  children: ReactNode;
}) {
  const plot = height - LABEL_ROW;
  return (
    <div className="flex gap-2" style={{ height }}>
      {/* Y axis. Labels sit on their gridline, right-aligned to the plot. */}
      <div className="relative w-9 shrink-0" style={{ height: plot }} aria-hidden>
        {ticks.map((t) => (
          <span
            key={t}
            className="tnum absolute right-0 -translate-y-1/2 text-[10.5px] leading-none text-muted-foreground/80"
            style={{ top: plot - (t / max) * plot }}
          >
            {compactMoney(t)}
          </span>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        {/* Hairline gridlines; the baseline is one step stronger. */}
        <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: plot }} aria-hidden>
          {ticks.map((t) => (
            <div
              key={t}
              className={`absolute inset-x-0 border-t ${
                t === 0 ? "border-[var(--line-2)]" : "border-dashed border-[var(--line-1)]"
              }`}
              style={{ top: plot - (t / max) * plot }}
            />
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Tooltip card: a title, then rows of dot · label · value. */
export function ChartTooltip({
  title,
  rows,
  left,
  x,
  bottom,
}: {
  title: ReactNode;
  rows: { dot?: string; label: string; value: string; strong?: boolean; tone?: string }[];
  left: string;
  x: string;
  bottom: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      className="pointer-events-none absolute z-20 min-w-[148px] rounded-[10px] border border-[var(--line-2)] bg-[var(--panel)] px-3 py-2.5 text-[11.5px] shadow-[var(--edge-light),0_12px_32px_-12px_oklch(0_0_0/0.45)]"
      style={{ left, bottom, x }}
    >
      <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">{title}</p>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {r.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${r.dot}`} />}
              {r.label}
            </span>
            <span
              className={`tnum whitespace-nowrap ${r.strong ? "font-semibold" : "font-medium"} ${
                r.tone ?? "text-foreground"
              }`}
            >
              {r.value}
            </span>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

/** Legend item: a dot and a label. `dashed` draws an outlined dot. */
export function LegendDot({
  className,
  label,
  dashed = false,
}: {
  className: string;
  label: string;
  dashed?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${
          dashed ? "border border-dashed border-[var(--line-3)] bg-[var(--fill-2)]" : className
        }`}
      />
      {label}
    </span>
  );
}

/**
 * Revenue over time, drawn either as bars or as a filled line.
 *
 * Both views read the same data, share one hover state and one axis scale, so
 * switching is purely presentational — the numbers can't differ between them.
 *
 * Drawn by hand rather than with a charting library: the whole thing is a
 * few paths, and a library would be a large dependency plus a second theming
 * system to keep in sync with the token palette.
 *
 * Motion: bars ease to new heights when the range changes (a CSS height
 * transition), but nothing grows in on first paint — the page settles in as
 * one piece and the chart is part of it.
 */
export function RevenueChart({
  data,
  mode,
  height = 224,
  showBooked = true,
}: {
  data: ChartPoint[];
  mode: ChartMode;
  height?: number;
  showBooked?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId();

  const hasBooked = showBooked && data.some((d) => (d.booked ?? 0) > 0);
  const hasTips = data.some((d) => (d.tips ?? 0) > 0);
  const peak = Math.max(
    1,
    ...data.map((d) => Math.max(d.revenue, hasBooked ? (d.booked ?? 0) : 0)),
  );
  const { max, ticks } = niceScale(peak);
  const plot = height - LABEL_ROW;

  const active = hover !== null ? data[hover] : null;
  const anchor = hover !== null ? tooltipAnchor(hover, data.length) : null;
  // The tooltip floats just above the taller of the hovered bars (or the
  // line's point), so it reads as belonging to that column.
  const activeTop = active
    ? Math.max(active.revenue, hasBooked ? (active.booked ?? 0) : 0) / max
    : 0;

  return (
    <div>
      <ChartFrame ticks={ticks} max={max} height={height}>
        <AnimatePresence>
          {active && anchor && (
            <ChartTooltip
              key="tip"
              title={active.label}
              left={anchor.left}
              x={anchor.x}
              bottom={LABEL_ROW + activeTop * plot + 10}
              rows={[
                {
                  dot: "bg-primary",
                  label: `Completed · ${active.jobs} job${active.jobs === 1 ? "" : "s"}`,
                  value: money(active.revenue),
                  strong: true,
                },
                ...(hasTips && (active.tips ?? 0) > 0
                  ? [{ dot: "bg-[var(--success)]", label: "of which tips", value: money(active.tips ?? 0) }]
                  : []),
                ...(hasBooked && (active.booked ?? 0) > 0
                  ? [
                      {
                        dot: "border border-dashed border-[var(--line-3)] bg-[var(--fill-2)]",
                        label: `Booked${active.bookedJobs ? ` · ${active.bookedJobs} job${active.bookedJobs === 1 ? "" : "s"}` : ""}`,
                        value: money(active.booked ?? 0),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </AnimatePresence>

        {mode === "bars" ? (
          // `items-stretch`, NOT `items-end`. With items-end each column sizes
          // to its own content, so the bar's `height: N%` resolved against a
          // few pixels and every bar rendered as a sliver. Stretching gives the
          // column the container's full height for the percentage to work off.
          <div className="relative flex h-full items-stretch">
            {data.map((d, i) => {
              const dim = hover !== null && hover !== i;
              const tipShare = d.revenue > 0 ? Math.min(1, (d.tips ?? 0) / d.revenue) : 0;
              return (
                <div
                  key={d.key}
                  className="relative flex flex-1 flex-col items-center"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  {/* Column highlight behind the hovered bars. */}
                  <div
                    className={`pointer-events-none absolute inset-x-[8%] top-0 rounded-[6px] bg-[var(--fill-1)] transition-opacity duration-150 ${
                      hover === i ? "opacity-100" : "opacity-0"
                    }`}
                    style={{ height: plot }}
                  />
                  <div
                    className="relative flex w-full items-end justify-center gap-[3px] px-[18%]"
                    style={{ height: plot }}
                  >
                    <div
                      className={`relative w-full max-w-[28px] overflow-hidden rounded-t-[4px] transition-[height,opacity] duration-500 ease-out ${
                        d.revenue > 0 ? "bg-primary" : "bg-[var(--fill-3)]"
                      }`}
                      style={{
                        height: `${(d.revenue / max) * 100}%`,
                        minHeight: d.revenue > 0 ? 3 : 2,
                        opacity: dim ? 0.45 : 1,
                      }}
                    >
                      {hasTips && tipShare > 0 && (
                        <div
                          className="absolute inset-x-0 top-0 bg-[var(--success)]"
                          style={{ height: `${tipShare * 100}%` }}
                        />
                      )}
                    </div>
                    {hasBooked && (
                      <div
                        className={`w-full max-w-[28px] rounded-t-[4px] bg-[var(--fill-2)] transition-[height,opacity] duration-500 ease-out ${
                          // No outline on an empty period, or it draws a stray dashed line on the baseline.
                          (d.booked ?? 0) > 0 ? "border border-b-0 border-dashed border-[var(--line-3)]" : ""
                        }`}
                        style={{
                          height: `${((d.booked ?? 0) / max) * 100}%`,
                          minHeight: (d.booked ?? 0) > 0 ? 3 : 0,
                          opacity: dim ? 0.45 : 1,
                        }}
                      />
                    )}
                  </div>
                  <span
                    className={`mt-auto whitespace-nowrap text-[10.5px] leading-none transition-colors ${
                      hover === i ? "text-foreground" : "text-muted-foreground"
                    } ${labelVisibility(i, data.length)}`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <AreaChart
            data={data}
            max={max}
            plot={plot}
            hover={hover}
            setHover={setHover}
            gradientId={gradientId}
            hasBooked={hasBooked}
          />
        )}
      </ChartFrame>

      {(hasBooked || hasTips) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 pl-11">
          <LegendDot className="bg-primary" label="Completed" />
          {hasTips && <LegendDot className="bg-[var(--success)]" label="Tips" />}
          {hasBooked && <LegendDot className="" dashed label="Booked, not done" />}
        </div>
      )}
    </div>
  );
}

function AreaChart({
  data,
  max,
  plot,
  hover,
  setHover,
  gradientId,
  hasBooked,
}: {
  data: ChartPoint[];
  max: number;
  plot: number;
  hover: number | null;
  setHover: (i: number | null) => void;
  gradientId: string;
  hasBooked: boolean;
}) {
  // Fixed viewBox, stretched by CSS. `vector-effect` keeps strokes crisp at
  // any width, and `preserveAspectRatio="none"` lets the shape fill the card.
  // Points sit at column centres, so they line up with the labels and with
  // the bars view.
  const W = 600;
  const H = 200;

  const x = (i: number) => ((i + 0.5) / data.length) * W;
  const y = (v: number) => H - (v / max) * H;

  const line = (pick: (d: ChartPoint) => number) =>
    data.map((d, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(pick(d))}`).join(" ");

  const areaPath = `${line((d) => d.revenue)} L ${x(data.length - 1)} ${H} L ${x(0)} ${H} Z`;

  return (
    <div className="relative h-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="absolute inset-x-0 top-0 w-full overflow-visible"
        style={{ height: plot }}
        aria-hidden
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={0}
            y2={H}
            stroke="var(--line-2)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}

        {hasBooked && (
          <path
            d={line((d) => d.booked ?? 0)}
            fill="none"
            stroke="var(--line-3)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
        )}

        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={line((d) => d.revenue)}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* Points are HTML, not SVG circles: the SVG is stretched non-uniformly,
          which would squash circles into ellipses. */}
      <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: plot }} aria-hidden>
        {data.map((d, i) => (
          <span
            key={d.key}
            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-[var(--card)] transition-[width,height] duration-150 ${
              hover === i ? "h-3 w-3" : "h-2 w-2"
            }`}
            style={{ left: `${((i + 0.5) / data.length) * 100}%`, top: plot - (d.revenue / max) * plot }}
          />
        ))}
      </div>

      {/* Hover targets and labels sit above the SVG so pointer maths stays
          simple — one column per point, full height. */}
      <div className="absolute inset-0 flex">
        {data.map((d, i) => (
          <div
            key={d.key}
            className="flex flex-1 flex-col items-center justify-end"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span
              className={`whitespace-nowrap text-[10.5px] leading-none transition-colors ${
                hover === i ? "text-foreground" : "text-muted-foreground"
              } ${labelVisibility(i, data.length)}`}
            >
              {d.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Bars / line switch: the same pill segmented control as TabBar, with icons.
 * The layoutId is per instance, so two toggles on one page don't fight over
 * the same sliding pill.
 */
export function ChartModeToggle({
  mode,
  onChange,
}: {
  mode: ChartMode;
  onChange: (m: ChartMode) => void;
}) {
  const pillId = useId();
  return (
    <div
      role="group"
      aria-label="Chart style"
      className="inline-flex gap-0.5 rounded-full bg-[var(--fill-2)] p-[3px] ring-1 ring-inset ring-[var(--line-1)]"
    >
      {(["bars", "area"] as ChartMode[]).map((m) => {
        const Icon = m === "bars" ? BarChart3 : LineChart;
        return (
          <button
            key={m}
            type="button"
            onClick={() => onChange(m)}
            aria-label={m === "bars" ? "Bar chart" : "Line chart"}
            aria-pressed={mode === m}
            className={`relative inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              mode === m ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {mode === m && (
              <motion.span
                layoutId={`chart-mode-${pillId}`}
                transition={{ type: "spring", stiffness: 480, damping: 38 }}
                className="absolute inset-0 -z-10 rounded-full bg-[var(--card)] shadow-[0_0_0_1px_var(--line-1),var(--edge-light),0_1px_2px_oklch(0_0_0/0.15)]"
              />
            )}
            <Icon className="h-3.5 w-3.5" />
            <span className="max-sm:sr-only">{m === "bars" ? "Bars" : "Line"}</span>
          </button>
        );
      })}
    </div>
  );
}
