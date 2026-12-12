import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";

import { Portal } from "./ui";

/**
 * Centered create/edit dialog. Lifted out of CatalogEditor so Agents,
 * Locations, Assets and Expenses share one dialog rather than four
 * near-identical copies that drift apart.
 *
 * Portalled to <body> deliberately: `position: fixed` resolves against the
 * nearest ancestor with a transform/filter/backdrop-filter, and the admin
 * shell has several — without the portal this lands hundreds of pixels down
 * the page instead of over the viewport.
 */
export function EditorModal({
  open,
  onClose,
  title,
  width = "md",
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  width?: "md" | "lg";
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="admin-theme fixed inset-0 z-[60] flex items-center justify-center bg-[var(--scrim)] p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 4 }}
              transition={{ type: "spring", stiffness: 520, damping: 38 }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className={`flex max-h-[88vh] w-full flex-col overflow-hidden rounded-[20px] border border-[var(--line-1)] bg-[var(--background)] shadow-[0_24px_64px_-24px_oklch(0_0_0/0.55)] ${
                width === "lg" ? "max-w-2xl" : "max-w-md"
              }`}
            >
              <div className="flex items-center justify-between gap-4 border-b border-[var(--line-1)] px-6 py-4">
                <h2 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="-mr-2 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-[var(--fill-2)] hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>

              {footer && (
                <div className="flex justify-end gap-2 border-t border-[var(--line-1)] bg-[var(--panel)] px-6 py-3.5">
                  {footer}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

/** Two-column field row that collapses on narrow screens. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}
