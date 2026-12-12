import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Ban, CheckCircle2, ExternalLink, MapPin, Store } from "lucide-react";

import { money } from "@/components/admin/ui";
import {
  clock,
  fmt,
  jobColor,
  placeLanes,
  range,
  vehicleLine,
  type AllDayItem,
  type Hours,
  type Job,
  type Placed,
  type TimedItem,
} from "./model";

/*
  The calendar's time grid, Day and Week alike: days across the top, time
  running DOWN, each block as tall as it is long — the Google Calendar /
  Billables layout. One column is the Day view; seven is the Week.

  Flat on the sheet: hairline column dividers, an all-day lane under the day
  headings, hours outside the working day (and whole closed days) shaded a
  touch darker, and a black "now" line with a dot across today.

  It owns its own scroll area (`data-cal-scroll`), so the headings and the
  all-day lane stay put while the hours scroll under them, and it opens where
  the day is happening: at "now" on today, otherwise just above the first job,
  otherwise at opening time.
*/

export interface GridDay {
  date: string;
  items: TimedItem[];
  allDay: AllDayItem[];
  schedule?: Hours;
  isToday: boolean;
}

/** Room above the first hour line, so its label isn't cut in half. */
const TOP = 8;
/** How many all-day chips a column shows before "+N more". */
const ALL_DAY_MAX = 3;

export function TimeGrid({
  days,
  hours: [fromHour, toHour],
  hourHeight: minHour = 56,
  nowMinute,
  showHeader = true,
  showAllDay = true,
  onJob,
  onDay,
}: {
  days: GridDay[];
  hours: [number, number];
  /** Smallest an hour may be; hours stretch to fill a taller board. */
  hourHeight?: number;
  nowMinute: number;
  /** Day headings above the columns. The phone Day view has its own strip. */
  showHeader?: boolean;
  /** Keep the all-day lane even when it's empty (Week does, like Billables). */
  showAllDay?: boolean;
  onJob: (job: Job) => void;
  /** Clicking a day heading (Week → that day). */
  onDay?: (date: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // Hours stretch to fill the board when it is taller than the day needs,
  // so a short working day never leaves a dead band under the grid.
  const [avail, setAvail] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientHeight));
    ro.observe(el);
    setAvail(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  const hourHeight = Math.max(minHour, Math.floor((avail - TOP * 2) / Math.max(1, toHour - fromHour)));
  const single = days.length === 1;
  const height = (toHour - fromHour) * hourHeight;
  const y = (min: number) =>
    TOP + ((Math.min(Math.max(min, fromHour * 60), toHour * 60) - fromHour * 60) / 60) * hourHeight;
  const cols = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const allDayLane = showAllDay || days.some((d) => d.allDay.length > 0);

  // Where to open the scroll: now (if today is shown and inside the hours),
  // else just above the earliest job, else the earliest opening time.
  const today = days.find((d) => d.isToday);
  const firstJob = Math.min(
    ...days.flatMap((d) => d.items.filter((t) => t.kind === "job").map((t) => t.start)),
  );
  const firstOpen = Math.min(...days.map((d) => (d.schedule?.open ? d.schedule.openHour : 24))) * 60;
  const target =
    today && nowMinute > fromHour * 60 && nowMinute < toHour * 60
      ? nowMinute - 90
      : Number.isFinite(firstJob)
        ? firstJob - 30
        : firstOpen < 24 * 60
          ? firstOpen
          : fromHour * 60;
  const key = days.map((d) => d.date).join();
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = Math.max(0, y(target) - TOP - 4);
    // Once per set of days shown — not on every "now" tick, which would yank
    // the view back while you are scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fromHour, toHour]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showHeader && (
        <div className="flex shrink-0 border-b border-[var(--line-1)]">
          <div className="w-14 shrink-0" />
          <div className="grid min-w-0 flex-1" style={cols}>
            {days.map((d) => (
              <button
                key={d.date}
                type="button"
                onClick={() => onDay?.(d.date)}
                disabled={!onDay}
                className={`flex h-11 min-w-0 items-center gap-1.5 border-l border-[var(--line-1)] px-2 transition-colors enabled:hover:bg-[var(--fill-1)] ${
                  single ? "justify-start pl-3" : "justify-center"
                }`}
              >
                <span className="truncate text-[12px] text-muted-foreground">
                  {fmt(d.date, { weekday: single ? "long" : "short" })}
                </span>
                <span
                  className={`tnum flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[13px] font-semibold ${
                    d.isToday ? "bg-[var(--inverse)] text-[var(--inverse-foreground)]" : "text-foreground"
                  }`}
                >
                  {Number(d.date.slice(8))}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {allDayLane && (
        <div className="flex shrink-0 border-b border-[var(--line-1)]">
          <div className="w-14 shrink-0 pr-2 pt-2 text-right text-[10.5px] text-muted-foreground">All day</div>
          <div className="grid min-w-0 flex-1" style={cols}>
            {days.map((d) => (
              <div key={d.date} className="min-h-[46px] min-w-0 space-y-[3px] border-l border-[var(--line-1)] p-1">
                {d.allDay.slice(0, ALL_DAY_MAX).map((a) =>
                  a.kind === "off" ? (
                    <p
                      key={a.id}
                      className="cal-chip flex items-center gap-1 truncate rounded-[4px] py-[2px] pl-1.5 pr-1 text-[11px] font-medium text-foreground"
                      style={{ "--c": "var(--warning)" } as CSSProperties}
                    >
                      <Ban className="h-3 w-3 shrink-0 opacity-70" />
                      <span className="truncate">{a.off.reason || "Day off"}</span>
                    </p>
                  ) : (
                    <a
                      key={a.id}
                      href={a.event.htmlLink || undefined}
                      target="_blank"
                      rel="noreferrer"
                      className="cal-chip block truncate rounded-[4px] py-[2px] pl-1.5 pr-1 text-[11px] font-medium text-foreground"
                      style={{ "--c": "var(--muted-foreground)" } as CSSProperties}
                    >
                      {a.event.summary}
                    </a>
                  ),
                )}
                {d.allDay.length > ALL_DAY_MAX && (
                  <button
                    type="button"
                    onClick={() => onDay?.(d.date)}
                    className="px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground"
                  >
                    +{d.allDay.length - ALL_DAY_MAX} more
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        ref={scroller}
        data-cal-scroll
        className="admin-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="relative flex" style={{ height: height + TOP * 2 }}>
          {/* Hour gutter */}
          <div className="relative w-14 shrink-0">
            {Array.from({ length: toHour - fromHour + 1 }, (_, i) => fromHour + i).map((h, i) => (
              <span
                key={h}
                className="tnum absolute right-2 -translate-y-1/2 whitespace-nowrap text-[10.5px] text-muted-foreground"
                style={{ top: TOP + i * hourHeight }}
              >
                {h < 24 ? clock(h * 60) : ""}
              </span>
            ))}
          </div>

          <div className="relative grid min-w-0 flex-1" style={cols}>
            {/* Hour lines, full width, behind the columns. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0"
              style={{
                top: TOP,
                height: height + 1,
                backgroundImage: `repeating-linear-gradient(to bottom, var(--line-1) 0 1px, transparent 1px ${hourHeight}px)`,
              }}
            />
            {days.map((d) => (
              <Column
                key={d.date}
                day={d}
                y={y}
                fromHour={fromHour}
                toHour={toHour}
                nowMinute={nowMinute}
                single={single}
                onJob={onJob}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Column({
  day,
  y,
  fromHour,
  toHour,
  nowMinute,
  single,
  onJob,
}: {
  day: GridDay;
  y: (min: number) => number;
  fromHour: number;
  toHour: number;
  nowMinute: number;
  single: boolean;
  onJob: (job: Job) => void;
}) {
  const offs = day.items.filter((t) => t.kind === "off");
  const placed = placeLanes(day.items.filter((t) => t.kind !== "off"));
  const s = day.schedule;
  // Outside business hours (or closed all day): shaded a touch darker, the
  // way Billables greys its weekends. Anything booked out there still reads.
  // The shade runs to the column's edges (top 0 / bottom 100%) at the ends.
  const bands: { top: number | string; bottom: number | string }[] = !s?.open
    ? [{ top: 0, bottom: 0 }]
    : [
        ...(s.openHour > fromHour ? [{ top: 0, bottom: `calc(100% - ${y(s.openHour * 60)}px)` }] : []),
        ...(s.closeHour < toHour ? [{ top: y(s.closeHour * 60), bottom: 0 }] : []),
      ];
  const showNow = day.isToday && nowMinute > fromHour * 60 && nowMinute < toHour * 60;

  return (
    <div className="relative min-w-0 border-l border-[var(--line-1)]">
      {bands.map((b, i) => (
        <div key={i} className="cal-shade absolute inset-x-0" style={{ top: b.top, bottom: b.bottom }} />
      ))}

      {placed.map((p) => (
        <Block
          key={`${p.kind}-${p.id}`}
          item={p}
          top={y(p.start)}
          height={Math.max(y(p.end) - y(p.start), 22)}
          single={single}
          onJob={onJob}
        />
      ))}

      {/* Time off: a see-through band over the column, never a lane. */}
      {offs.map((o) =>
        o.kind === "off" ? (
          <div
            key={o.id}
            className="cal-off-band pointer-events-none absolute inset-x-0.5 z-[15] flex justify-end rounded-[5px] p-1"
            style={{ top: y(o.start), height: Math.max(y(o.end) - y(o.start), 20) }}
          >
            <span className="cal-off-chip flex h-fit max-w-full items-center gap-1 truncate rounded-[4px] px-1.5 py-px text-[10.5px] font-medium">
              <Ban className="h-3 w-3 shrink-0" />
              <span className="truncate">{o.off.reason || "Time off"}</span>
            </span>
          </div>
        ) : null,
      )}

      {showNow && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
          style={{ top: y(nowMinute) }}
          aria-label={`Now, ${clock(nowMinute)}`}
        >
          <span className="-ml-1 h-2 w-2 shrink-0 rounded-full bg-foreground" />
          <span className="h-[1.5px] flex-1 bg-foreground" />
        </div>
      )}
    </div>
  );
}

function Block({
  item,
  top,
  height,
  single,
  onJob,
}: {
  item: Placed;
  top: number;
  height: number;
  single: boolean;
  onJob: (job: Job) => void;
}) {
  const gap = 3;
  const style = {
    top: top + 1,
    height: height - 2,
    left: `calc(${(item.lane / item.lanes) * 100}% + ${gap}px)`,
    width: `calc(${100 / item.lanes}% - ${gap * 2}px)`,
  } as CSSProperties;
  // How much room there is decides how much is said.
  const tiny = height < 38;
  const roomy = single && height >= 96;

  if (item.kind === "job") {
    const job = item.job;
    const name = job.client?.name ?? "Client";
    const done = job.status === "completed";
    return (
      <button
        type="button"
        onClick={() => onJob(job)}
        className={`cal-ev absolute z-10 overflow-hidden rounded-[5px] text-left outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          done ? "opacity-65" : ""
        }`}
        style={{ ...style, "--c": jobColor(job) } as CSSProperties}
        title={`${range(item.start, item.end)} · ${name} · ${job.serviceTitle}`}
      >
        {tiny ? (
          <p className="flex h-full items-center gap-1.5 truncate pl-2 pr-1.5 text-[11px] font-medium text-foreground">
            <span className="truncate">{name}</span>
            <span className="tnum shrink-0 font-normal text-muted-foreground">{clock(item.start)}</span>
          </p>
        ) : (
          <div className="flex h-full min-w-0 flex-col py-1.5 pl-2 pr-1.5">
            <div className="flex min-w-0 items-start justify-between gap-2">
              <p className={`truncate font-medium text-foreground ${single ? "text-[13px]" : "text-[11.5px]"}`}>{name}</p>
              {single &&
                (done ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <span className="tnum shrink-0 text-[12px] font-medium text-foreground">
                    {money((job.totalPrice ?? 0) - (job.discount ?? 0))}
                  </span>
                ))}
            </div>
            <p className={`tnum truncate text-muted-foreground ${single ? "text-[11.5px]" : "text-[10.5px]"}`}>
              {clock(item.start)} · {job.serviceTitle}
            </p>
            {roomy && (
              <>
                {vehicleLine(job) && (
                  <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{vehicleLine(job)}</p>
                )}
                <p className="mt-auto flex items-center gap-1 truncate text-[11.5px] text-muted-foreground">
                  {job.location === "mobile" ? (
                    <MapPin className="h-3 w-3 shrink-0" />
                  ) : (
                    <Store className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">
                    {job.location === "mobile" ? job.address || "Mobile" : "Drop-off"}
                  </span>
                </p>
              </>
            )}
          </div>
        )}
      </button>
    );
  }

  if (item.kind === "event") {
    const e = item.event;
    return (
      <a
        href={e.htmlLink || undefined}
        target="_blank"
        rel="noreferrer"
        className={`cal-ev absolute z-[5] flex flex-col overflow-hidden rounded-[5px] ${
          tiny ? "justify-center px-2" : "py-1.5 pl-2 pr-1.5"
        } ${e.free ? "opacity-60" : ""}`}
        style={{ ...style, "--c": "var(--muted-foreground)" } as CSSProperties}
        title={`${range(item.start, item.end)} · ${e.summary}`}
      >
        <p className="flex min-w-0 items-center justify-between gap-1 text-[11.5px] font-medium text-foreground">
          <span className="truncate">{e.summary}</span>
          <ExternalLink className="h-3 w-3 shrink-0 opacity-45" />
        </p>
        {!tiny && <p className="tnum truncate text-[10.5px] text-muted-foreground">{clock(item.start)} · Google</p>}
      </a>
    );
  }
  return null;
}
