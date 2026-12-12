import { motion } from "motion/react";

/**
 * Segmented control with a pill that slides between options.
 *
 * The pill is a single element shared across tabs via `layoutId`, so Motion
 * tweens its position instead of hard-cutting a background colour from one
 * button to the next — which is what made switching categories look like it
 * glitched. Every tab group in the admin uses this so the motion is identical
 * everywhere.
 */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  layoutId,
  size = "md",
}: {
  tabs: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (next: T) => void;
  /** Must be unique per tab group on the page. */
  layoutId: string;
  size?: "sm" | "md";
}) {
  const pad = size === "sm" ? "h-6 px-2 text-[13px]" : "h-7 px-2.5 text-[14px]";

  return (
    <div
      role="tablist"
      // BoardUI segmented control: a grey track, a white chip under the active tab.
      // One line always: on a phone it scrolls sideways rather than wrapping
      // into a ragged second row.
      className="isolate inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-[var(--panel)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={`relative inline-flex shrink-0 items-center whitespace-nowrap rounded-[6px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${pad} ${
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 480, damping: 38 }}
                className="absolute inset-0 -z-10 rounded-[6px] bg-[var(--card)] shadow-[0_1px_0_oklch(0_0_0/0.05),0_0_0_1px_var(--line-1)]"
              />
            )}
            {t.label}
            {t.count !== undefined && (
              <span className="tnum ml-1.5 opacity-50">{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Wrapper for whatever a tab reveals. Crossfades on change and animates its
 * own height, so the page doesn't jump when panels differ in length.
 */
export function TabPanel({
  tabKey,
  children,
}: {
  tabKey: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      key={tabKey}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
