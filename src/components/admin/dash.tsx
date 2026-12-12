import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { Delta } from "./ui";

// --------------------------------------------------------------------------
// Dashboard building blocks (2026-12), shared by the Dashboard and Finance.
//
// The reference dashboards (Billables home, BoardUI, Panelo overview) all use
// ONE card shell for every block and lay those out on a strict grid. These are
// that shell and the pieces that sit in it. Use them for analytics-style pages
// rather than nesting trays and cards.
// --------------------------------------------------------------------------

/** The one card shell: white, hairline border, 44px header (title left, action right). */
export function Card({
  title,
  action,
  children,
  className = "",
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col overflow-hidden rounded-[12px] border border-[var(--line-2)] bg-[var(--card)] ${className}`}
    >
      <header className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--line-1)] py-1.5 pl-4 pr-2">
        <h2 className="min-w-0 truncate text-[13.5px] font-medium text-foreground">{title}</h2>
        {action}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** Muted count or figure after a card title: `Today <Muted>3 jobs</Muted>`. */
export function Muted({ children }: { children: ReactNode }) {
  return <span className="ml-1 font-normal text-muted-foreground">{children}</span>;
}

/** "View all →" link for a card header. */
export function HeadLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      preload="intent"
      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[6px] px-2 text-[12.5px] text-muted-foreground transition-colors hover:bg-[var(--fill-2)] hover:text-foreground"
    >
      {children} <ArrowRight className="h-3 w-3" />
    </Link>
  );
}

/** Headline figure card: label, value, mini bar chart, change pill and a footnote. */
export function Kpi({
  label,
  value,
  delta = null,
  goodWhen = "up",
  foot,
  bars,
  tone,
}: {
  label: string;
  value: string;
  delta?: number | null;
  goodWhen?: "up" | "down";
  foot: ReactNode;
  bars: number[];
  /** Colours the value, e.g. red for a loss. */
  tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-2.5 rounded-[12px] border border-[var(--line-2)] bg-[var(--card)] px-3.5 py-3 sm:gap-3 sm:px-4 sm:py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[12.5px] text-muted-foreground sm:text-[13px]">{label}</p>
          <p
            className={`tnum mt-1 truncate text-[20px] font-medium leading-tight tracking-[-0.02em] sm:text-[24px] ${
              tone ?? "text-foreground"
            }`}
          >
            {value}
          </p>
        </div>
        <MiniBars values={bars} />
      </div>
      <div className="flex min-w-0 items-center gap-2 text-[12px] text-muted-foreground">
        {delta !== null && <Delta value={delta} goodWhen={goodWhen} />}
        <span className="line-clamp-2 sm:truncate">
          {delta === null && foot === "vs last month" ? "Nothing last month to compare" : foot}
        </span>
      </div>
    </div>
  );
}

/**
 * Tiny bar chart in BoardUI's style: every period is a full-height grey track
 * with its value filled from the bottom, so a quiet stretch still reads as a
 * chart rather than a row of dots. The latest period is the dark one.
 * Negative values draw as empty tracks. Hidden on phones, where the two-up
 * KPI grid has no room for it.
 */
export function MiniBars({ values }: { values: number[] }) {
  const shown = values.slice(-10);
  const max = Math.max(...shown, 0);
  return (
    <div aria-hidden className="hidden h-10 shrink-0 gap-[3px] sm:flex">
      {shown.map((v, i) => (
        <span key={i} className="relative h-full w-[6px] overflow-hidden rounded-[2px] bg-[var(--fill-2)]">
          <span
            className={`absolute inset-x-0 bottom-0 rounded-[2px] ${
              i === shown.length - 1 ? "bg-foreground" : "bg-[var(--line-3)]"
            }`}
            style={{ height: `${max > 0 ? (Math.max(0, v) / max) * 100 : 0}%` }}
          />
        </span>
      ))}
    </div>
  );
}

/** Ring chart from stroked circle arcs; a grey ring when there's nothing yet. */
export function Donut({
  segments,
  center,
  caption,
  size = 118,
}: {
  segments: { key: string; color: string; value: number }[];
  center: string;
  caption: string;
  size?: number;
}) {
  const total = segments.reduce((n, s) => n + Math.max(0, s.value), 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  const live = segments.filter((s) => s.value > 0);
  const gap = live.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--fill-2)" strokeWidth="10" />
        {total > 0 &&
          live.map((s) => {
            const len = (s.value / total) * c;
            const seg = (
              <circle
                key={s.key}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth="10"
                strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return seg;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
        <p className="tnum truncate text-[15px] font-semibold tracking-[-0.02em] text-foreground">{center}</p>
        <p className="text-[11px] text-muted-foreground">{caption}</p>
      </div>
    </div>
  );
}

/** Centred empty state for inside a Card. */
export function CardEmpty({ title, body, icon }: { title: string; body: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      {icon && (
        <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
          {icon}
        </span>
      )}
      <p className="text-[13.5px] font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-[260px] text-[12.5px] leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}

/** Small labelled figure, for a row of stats along a card's foot. */
export function FootStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-[12px] text-muted-foreground">{label}</dt>
      <dd className="tnum mt-0.5 truncate text-[15px] font-medium text-foreground">{value}</dd>
    </div>
  );
}

/** Page title block used by the dashboard-style pages. */
export function DashHeader({
  eyebrow,
  title,
  actions,
}: {
  eyebrow?: ReactNode;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
      <div className="min-w-0">
        {eyebrow && <p className="text-[13px] text-muted-foreground">{eyebrow}</p>}
        <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.025em] text-foreground sm:text-[26px]">
          {title}
        </h1>
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
    </div>
  );
}

