import { forwardRef, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, ChevronDown, Loader2, Search, X as XIcon } from "lucide-react";

// Shared building blocks for the admin. Everything here is theme-token
// driven (no hardcoded colors) so the admin restyles with the marketing
// site — see the brand tokens in styles.css.

export const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  show: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.45, ease: [0.16, 1, 0.3, 1] as const },
  }),
};

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6 sm:gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.025em] text-foreground">
          {title}
        </h1>
        {subtitle && (
          // Two lines at most on a phone, where a long explainer pushed the
          // page's actual content below the fold.
          <p className="mt-1 line-clamp-2 max-w-2xl text-[13px] leading-relaxed text-muted-foreground sm:line-clamp-none">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * A card on the page sheet.
 *
 * Cards no longer stagger in or lift on hover: the page itself settles in as
 * one piece (`.admin-page-in`), and a dozen cards each doing their own entrance
 * is noise on a screen that gets opened many times a day. `index` and `hover`
 * stay in the signature so existing call sites compile unchanged.
 */
export function GlassCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
  index?: number;
  hover?: boolean;
}) {
  return <div className={`liquid-glass rounded-[16px] ${className}`}>{children}</div>;
}

/**
 * A number that pops in when it CHANGES — not on first paint, where it would
 * just be another entrance animation. Digits ride up a few pixels and settle.
 */
function PopNumber({ value, className }: { value: string | number; className: string }) {
  // `initial={false}` on the presence skips the first paint; every later key
  // change mounts a new node that does animate in.
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.p
        key={String(value)}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ type: "spring", stiffness: 520, damping: 34 }}
        className={className}
      >
        {value}
      </motion.p>
    </AnimatePresence>
  );
}

/**
 * Headline number card.
 *
 * Padding and type step down below `sm`, where these sit two-up in roughly
 * 170px of width. Everything from `sm:` upward is the original desktop
 * sizing, untouched.
 */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  index = 0,
  accent = false,
  delta,
  goodWhen = "up",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  index?: number;
  accent?: boolean;
  /** Change against the previous period, in percent. Omit when unknown. */
  delta?: number | null;
  /** Which direction is good news (spend going down is). */
  goodWhen?: "up" | "down";
}) {
  void index;
  return (
    // Same card as the dashboard's Kpi (dash.tsx): white, hairline border,
    // r12, label over the figure, with the icon where the Kpi has its mini
    // chart. Rows of these sit straight on the page, not in a grey tray.
    // On phones (two-up) the icon goes and the padding tightens.
    <div className="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--line-2)] bg-[var(--card)] px-3.5 py-3 sm:px-4 sm:py-3.5">
      <div className="flex items-start justify-between gap-3">
        {/* Wraps rather than truncating: at half a phone's width a long
            label would otherwise cut off mid-word. */}
        <p className="text-[12.5px] leading-snug text-muted-foreground sm:text-[13px]">{label}</p>
        <span
          className={`hidden h-7 w-7 shrink-0 items-center justify-center rounded-[7px] sm:flex ${
            accent ? "bg-[image:var(--accent-fill)] text-white" : "bg-[var(--fill-2)] text-muted-foreground"
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:-mt-1.5">
        <PopNumber
          value={value}
          className="tnum text-[20px] font-medium leading-tight tracking-[-0.02em] text-foreground sm:text-[24px]"
        />
        {delta !== undefined && delta !== null && <Delta value={delta} goodWhen={goodWhen} />}
      </div>
      {hint && <p className="mt-auto line-clamp-2 pt-1 text-[12px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

// A neutral chip with a coloured dot: the dot carries the state, so a column
// of pills reads as a calm list rather than a wall of tinted badges.
// BoardUI-style status badge: a soft tinted fill in the state's colour.
const statusTone: Record<string, string> = {
  confirmed: "bg-[var(--info-soft)] text-[var(--info)]",
  completed: "bg-[var(--success-soft)] text-[var(--success)]",
  cancelled: "bg-[var(--fill-2)] text-muted-foreground",
  active: "bg-[var(--success-soft)] text-[var(--success)]",
  inactive: "bg-[var(--fill-2)] text-muted-foreground",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium capitalize ${
        statusTone[status] ?? statusTone.inactive
      }`}
    >
      {status}
    </span>
  );
}

type ButtonVariant = "primary" | "outline" | "ghost" | "danger";

// Pills throughout. Primary is the inverse surface (white on dark, black on
// light) with a hairline of light on its top edge, so it reads as pressable.
const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--inverse)] text-[var(--inverse-foreground)] shadow-[inset_0_1px_0_oklch(1_0_0/0.2),0_1px_2px_oklch(0_0_0/0.2)] hover:opacity-90",
  outline:
    "bg-[var(--card)] text-foreground ring-1 ring-inset ring-[var(--line-1)] shadow-[var(--edge-light)] hover:bg-[var(--panel)]",
  ghost: "text-muted-foreground hover:bg-[var(--fill-2)] hover:text-foreground",
  danger:
    "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/30 hover:bg-destructive/18",
};

export const Button = forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    loading?: boolean;
    size?: "sm" | "md";
  }
>(function Button(
  { variant = "outline", loading, size = "md", className = "", children, disabled, ...rest },
  ref,
) {
  const sizing = size === "sm" ? "h-8 rounded-[8px] px-2.5 text-[13px]" : "h-9 rounded-[10px] px-3 text-[14px]";
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-[background-color,color,opacity,box-shadow,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:pointer-events-none disabled:opacity-50 ${sizing} ${variants[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
});

export const inputCls =
  "w-full rounded-[10px] border border-[var(--line-1)] bg-[var(--card)] px-3 py-2 text-[14px] text-foreground shadow-[var(--edge-light)] outline-none transition placeholder:text-muted-foreground/70 hover:border-[var(--line-2)] focus:border-primary/60 focus:ring-[3px] focus:ring-primary/15";

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-foreground">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>}
      {error && (
        <motion.span
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-1 block text-[11px] font-semibold text-destructive"
        >
          {error}
        </motion.span>
      )}
    </label>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-[16px] bg-[var(--panel)] px-6 py-14 text-center">
      <span className="admin-card flex h-11 w-11 items-center justify-center text-muted-foreground">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <p className="mt-4 text-[14px] font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/**
 * Loading state. Reserves most of the viewport on purpose: every page fetches
 * on mount, so a short spinner followed by a tall page made the layout snap
 * downward the instant data arrived. Holding the height keeps the transition
 * from the previous page continuous.
 */
export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    // Shown only if loading takes longer than the page's own fade-in, so a
    // normal (fast) load goes straight from blank to content with no flash
    // of "Loading…" in between.
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.35, duration: 0.2 }}
      className="flex min-h-[58vh] items-center justify-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </motion.div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <motion.p
      role="alert"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-[10px] bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] font-medium text-destructive"
    >
      {children}
    </motion.p>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <motion.p
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-[10px] bg-[var(--success-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--success)]"
    >
      {children}
    </motion.p>
  );
}

/** Table shell that scrolls horizontally on small screens without pushing the page. */
export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[16px] border border-[var(--line-1)] bg-[var(--card)]">
      <div className="overflow-x-auto">{children}</div>
    </div>
  );
}

export function Th({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <th
      className={`whitespace-nowrap border-y border-[var(--line-1)] bg-[var(--panel)] px-4 py-3 text-left text-[13px] font-medium text-muted-foreground first:pl-5 ${className}`}
    >
      {children}
    </th>
  );
}

export function Td({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`px-4 py-3 align-middle text-[14px] first:pl-5 ${className}`}>{children}</td>;
}

export function money(n: number): string {
  // The sign goes before the currency symbol: a loss reads "-$135", never
  // "$-135". Finance shows negatives routinely, so this matters.
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US")}`;
}

export function hours(minutes: number): string {
  return `${Math.round((minutes / 60) * 10) / 10} hr`;
}

/** "14:30" -> "2:30 PM" */
export function time12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${period}`;
}

export function prettyDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// --------------------------------------------------------------------------
// List + detail. Tables force every column to fit the narrowest screen and
// still can't show everything; a scannable row that opens a full detail
// panel shows the summary you need at a glance and the rest on demand.
// --------------------------------------------------------------------------

/**
 * Renders children into <body>.
 *
 * `position: fixed` is resolved against the nearest ancestor that has a
 * transform, filter or backdrop-filter — not the viewport. The admin page
 * wrapper animates (transform) and every card uses backdrop-filter, so any
 * overlay rendered inline lands relative to that ancestor and can end up
 * hundreds of pixels down the page, half off-screen. Portalling to body is
 * the only reliable fix.
 */
export function Portal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

export function ListRow({
  onClick,
  index = 0,
  muted = false,
  children,
}: {
  onClick?: () => void;
  index?: number;
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, transition: { delay: Math.min(index * 0.03, 0.25) } }}
      exit={{ opacity: 0, scale: 0.99 }}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      className={`group grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-4 admin-card px-4 py-3 ring-1 ring-inset ring-transparent transition-shadow hover:ring-[var(--line-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
        muted ? "opacity-55" : ""
      }`}
    >
      {children}
    </motion.div>
  );
}

/** Circle with initials — cheap, recognisable row anchor. */
export function Avatar({ name, sub }: { name: string; sub?: string }) {
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fill-3)] text-[12px] font-semibold text-foreground">
      {initials || "?"}
      {sub && (
        <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-[var(--card)] px-1 text-[9px] font-bold text-primary ring-1 ring-[var(--line-2)]">
          {sub}
        </span>
      )}
    </span>
  );
}

/** Right-hand slide-over used for the full record. */
export function DetailPanel({
  open,
  onClose,
  title,
  eyebrow,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  eyebrow?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Portal>
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-[var(--scrim)]"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            // Stiffer and fully damped: it lands in ~250ms with no wobble,
            // which is what makes it feel instant rather than floaty.
            transition={{ type: "spring", stiffness: 520, damping: 46, mass: 0.8 }}
            style={{ willChange: "transform" }}
            role="dialog"
            aria-modal="true"
            className="admin-theme fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col overflow-hidden border-l border-[var(--line-1)] bg-[var(--background)] sm:inset-y-2 sm:right-2 sm:rounded-[20px] sm:border sm:shadow-[0_24px_60px_-20px_oklch(0_0_0/0.5)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--line-1)] px-6 py-5">
              <div className="min-w-0">
                {eyebrow && (
                  <p className="mb-1 text-[11px] font-medium text-muted-foreground">{eyebrow}</p>
                )}
                <h2 className="truncate text-[17px] font-semibold tracking-tight text-foreground">
                  {title}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="shrink-0 rounded-full p-2 text-muted-foreground transition hover:bg-[var(--fill-2)] hover:text-foreground"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

            {footer && (
              <div className="border-t border-[var(--line-1)] px-6 py-4">{footer}</div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
    </Portal>
  );
}

/** Label/value pair for inside a DetailPanel. */
export function DetailField({
  label,
  children,
  icon: Icon,
}: {
  label: string;
  children: ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="border-b border-[var(--line-1)] py-3 last:border-0">
      <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        {Icon && <Icon className="h-3 w-3" />}
        {label}
      </p>
      <div className="text-[13.5px] font-medium leading-relaxed text-foreground">{children}</div>
    </div>
  );
}

export function DetailGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6 last:mb-0">
      <p className="mb-1 text-[12.5px] font-semibold text-foreground">
        {title}
      </p>
      {children}
    </section>
  );
}

/** Pill-style on/off control — clearer than a bare switch about its state. */
/**
 * A labelled on/off switch with room for an explanation.
 *
 * ToggleChip is the compact live/hidden pill used in list rows; this is the
 * settings-form version, where the label and the reason matter more than
 * saving space.
 */
export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className={`flex items-start gap-3 ${disabled ? "opacity-55" : ""}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? "bg-primary" : "bg-[var(--fill-3)]"
        } ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}
      >
        <motion.span
          layout
          transition={{ type: "spring", stiffness: 500, damping: 32 }}
          className="absolute top-1 h-4 w-4 rounded-full bg-white shadow"
          style={{ left: checked ? 24 : 4 }}
        />
      </button>
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-foreground">{label}</p>
        {hint && <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

export function ToggleChip({
  on,
  onChange,
  labels = ["Live", "Hidden"],
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  labels?: [string, string];
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
      className={`relative inline-flex items-center gap-1.5 rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium transition-colors ${
        on
          ? "bg-[var(--success-soft)] text-[var(--success)] hover:opacity-85"
          : "bg-[var(--fill-2)] text-muted-foreground hover:bg-[var(--fill-3)]"
      }`}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 500, damping: 30 }}
        className={`h-1.5 w-1.5 rounded-full ${on ? "bg-[var(--success)]" : "bg-muted-foreground/60"}`}
      />
      {on ? labels[0] : labels[1]}
    </button>
  );
}


// --------------------------------------------------------------------------
// Page furniture added with the 2026-12 redesign. See docs/admin-design.md for
// when to use which; every page should be assembled from these rather than
// hand-rolling its own card headers, chips and inputs.
// --------------------------------------------------------------------------

/** "+12%" / "-4%" chip. Colour follows whether the change is good news. */
export function Delta({ value, goodWhen = "up" }: { value: number; goodWhen?: "up" | "down" }) {
  // One decimal for small moves ("+4.2%"); whole numbers once it's big,
  // where a decimal is just noise ("+1386%").
  const rounded = Math.abs(value) >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  const flat = Math.round(value) === 0;
  const up = value > 0;
  const good = flat ? null : goodWhen === "up" ? up : !up;
  return (
    <span
      className={`tnum inline-flex items-center rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium sm:text-[13px] ${
        good === null
          ? "bg-[var(--fill-2)] text-muted-foreground"
          : good
            ? "bg-[var(--success-soft)] text-[var(--success)]"
            : "bg-[var(--danger-soft)] text-destructive"
      }`}
    >
      {flat ? "0%" : `${up ? "+" : "−"}${Math.abs(rounded)}%`}
    </span>
  );
}

/**
 * A card with a header row: title, optional one-line description, actions on
 * the right, and an optional footer bar (for Save / Cancel). The standard
 * container for any group of content on a page.
 */
export function Section({
  title,
  description,
  actions,
  footer,
  children,
  className = "",
  bodyClassName = "",
  flush = false,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Body runs edge to edge (tables, lists with their own row padding). */
  flush?: boolean;
}) {
  const hasHead = Boolean(title || actions);
  // Two looks, as in BoardUI: a grey tray for content (fields, cards, charts)
  // and, when `flush`, a white bordered card for lists and tables.
  return (
    <section
      className={`overflow-hidden rounded-[16px] ${
        flush ? "border border-[var(--line-1)] bg-[var(--card)]" : "bg-[var(--panel)]"
      } ${className}`}
    >
      {hasHead && (
        <header
          className={`flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5 ${
            flush ? "border-b border-[var(--line-1)] pb-3.5" : "pb-1"
          }`}
        >
          <div className="min-w-0">
            {title && (
              <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-foreground">{title}</h2>
            )}
            {description && (
              <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children !== undefined && (
        <div
          className={`${flush ? "" : `px-4 pb-4 sm:px-5 sm:pb-5 ${hasHead ? "pt-3" : "pt-4"}`} ${bodyClassName}`}
        >
          {children}
        </div>
      )}
      {footer && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line-1)] px-4 py-3 sm:px-5">
          {footer}
        </footer>
      )}
    </section>
  );
}

/**
 * One setting: what it is on the left, the control on the right. Stacks on
 * phones. Put several inside a Section; rows draw their own dividers.
 */
export function SettingsRow({
  label,
  description,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-3 border-b border-[var(--line-1)] py-5 first:pt-2 last:border-0 last:pb-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] md:gap-10">
      <div className="min-w-0">
        <p className="text-[14px] font-medium text-foreground">{label}</p>
        {description && (
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const toneDot: Record<Tone, string> = {
  neutral: "bg-muted-foreground/60",
  accent: "bg-primary",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-destructive",
  info: "bg-[var(--info)]",
};

const toneSoft: Record<Tone, string> = {
  neutral: "bg-[var(--fill-2)] text-muted-foreground",
  accent: "bg-primary/12 text-primary",
  success: "bg-[var(--success-soft)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)]",
  danger: "bg-[var(--danger-soft)] text-destructive",
  info: "bg-[var(--info-soft)] text-[var(--info)]",
};

/**
 * Small label chip. `dot` (the default) is a neutral chip whose dot carries
 * the state — use it in lists and tables. `soft` tints the whole chip — use it
 * sparingly, for the one thing on a row that needs attention.
 */
export function Badge({
  tone = "neutral",
  variant = "dot",
  children,
  className = "",
}: {
  tone?: Tone;
  variant?: "dot" | "soft";
  children: ReactNode;
  className?: string;
}) {
  if (variant === "soft") {
    return (
      <span
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium ${toneSoft[tone]} ${className}`}
      >
        {children}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[6px] bg-[var(--card)] py-0.5 pl-1.5 pr-2 text-[12px] font-medium text-foreground ring-1 ring-inset ring-[var(--line-1)] ${className}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${toneDot[tone]}`} />
      {children}
    </span>
  );
}

/** Rounded search field with a clear button. */
export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className = "",
  autoFocus,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <label
      className={`flex h-9 min-w-0 items-center gap-2 rounded-[10px] bg-[var(--card)] pl-3 pr-1.5 shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)] transition focus-within:ring-primary/50 hover:ring-[var(--line-2)] ${className}`}
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground/80"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--fill-2)] hover:text-foreground"
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      )}
    </label>
  );
}

/**
 * Native <select> dressed to match inputCls, with its own chevron. Native on
 * purpose: it gets the phone's own picker and full keyboard support for free.
 * `className` sizes the wrapper.
 */
export const Select = forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }
>(function Select({ className = "", compact = false, children, ...rest }, ref) {
  return (
    <div className={`relative ${className}`}>
      <select
        ref={ref}
        {...rest}
        className={`${inputCls} cursor-pointer appearance-none pr-8 ${
          // Important-flagged: inputCls's own py-2 and the phones' 16px input
          // rule (stops iOS zooming in) otherwise win, and the text sits
          // half below the bottom edge of the 32px box.
          compact ? "h-8 rounded-[8px] !py-0 pl-2.5 !leading-[30px]" : ""
        }`}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
});

/** Round icon-only button. Always give it a label; it becomes the tooltip. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
    variant?: "ghost" | "outline";
    size?: "sm" | "md";
  }
>(function IconButton({ label, variant = "ghost", size = "md", className = "", children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center rounded-[8px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:pointer-events-none disabled:opacity-50 ${
        size === "sm" ? "h-7 w-7" : "h-8 w-8"
      } ${
        variant === "outline"
          ? "bg-[var(--card)] shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)] hover:bg-[var(--panel)]"
          : "hover:bg-[var(--fill-2)]"
      } ${className}`}
    >
      {children}
    </button>
  );
});

/** A row of filters, search and actions above a list or table. */
export function Toolbar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mb-4 flex flex-wrap items-center gap-2 ${className}`}>{children}</div>;
}

/** Thin progress bar. */
export function Meter({
  value,
  max = 100,
  tone = "accent",
  className = "",
}: {
  value: number;
  max?: number;
  tone?: Tone;
  className?: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill-3)] ${className}`}>
      <div
        className={`h-full rounded-full transition-[width] duration-500 ease-out ${toneDot[tone]}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/**
 * Tiny bar sparkline for a stat card. The last bar is the current period, so
 * it alone takes the accent.
 *
 * Each bar sits in its own full-height column that pushes it to the bottom;
 * the row itself stretches. An `items-end` row would size the columns to
 * their content and every percentage height would collapse (CLAUDE.md #23).
 */
export function SparkBars({ values, className = "h-9" }: { values: number[]; className?: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className={`flex items-stretch gap-[3px] ${className}`} aria-hidden>
      {values.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col justify-end">
          <div
            className={`w-full rounded-[2px] ${i === values.length - 1 ? "bg-primary" : "bg-[var(--fill-3)]"}`}
            style={{ height: `${Math.max(6, (v / max) * 100)}%` }}
          />
        </div>
      ))}
    </div>
  );
}

/** Keyboard key. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md bg-[var(--card)] px-1.5 py-px font-sans text-[10.5px] font-medium text-muted-foreground ring-1 ring-inset ring-[var(--line-2)]">
      {children}
    </kbd>
  );
}
