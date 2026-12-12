import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";

/**
 * A 2px bar across the top of the admin while a page is loading.
 *
 * With pages loading their data before they open (preload.tsx), the current
 * page stays on screen during the load, so a slow connection needs some sign
 * that the click registered. The bar only appears after 150ms, so the usual
 * instant switch (data already fetched on hover) shows nothing at all. It
 * creeps toward 85% while waiting, then completes and fades. scaleX and
 * opacity only (CLAUDE.md #27).
 */
export function RouteProgress() {
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!pending) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), 150);
    return () => clearTimeout(t);
  }, [pending]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[2px]">
      <AnimatePresence>
        {shown && (
          <motion.div
            key="bar"
            className="h-full w-full origin-left bg-[image:var(--accent-fill)]"
            initial={{ scaleX: 0, opacity: 1 }}
            animate={{ scaleX: 0.85, transition: { duration: 2.4, ease: [0.1, 0.7, 0.2, 1] } }}
            exit={{ scaleX: 1, opacity: 0, transition: { scaleX: { duration: 0.18 }, opacity: { duration: 0.25, delay: 0.12 } } }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
