import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  Blocks,
  CalendarDays,
  CalendarRange,
  CreditCard,
  FileInput,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquareQuote,
  Moon,
  Sun,
  Package,
  PanelLeft,
  PiggyBank,
  Plug,
  Receipt,
  Scale,
  Search,
  Settings,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  Wrench,
  Workflow,
} from "lucide-react";

import logo from "@/assets/logo.png";
import { getMe, logout } from "@/lib/api/auth.functions";
import { useAdminTheme } from "@/components/admin/theme";
import { BottomNav } from "@/components/admin/BottomNav";
import { RouteProgress } from "@/components/admin/RouteProgress";
import { getAvatars } from "@/lib/api/content.functions";
import type { PublicUser } from "@/lib/auth.server";

export const Route = createFileRoute("/admin")({
  /*
    PWA tags live on the ADMIN route, not the root.

    That is what keeps the customer-facing site an ordinary web page: no
    manifest is advertised there, so no browser offers to install it, and
    nothing about how it looks or behaves changes. These tags only exist on
    /admin and below.
  */
  head: () => ({
    meta: [
      { title: "Admin — Detailed by Nate" },
      { name: "robots", content: "noindex, nofollow" },
      // Matches --background on the admin surfaces, so the phone's status
      // bar blends into the app instead of banding against it.
      { name: "theme-color", content: "#171717" },
      // iOS ignores the manifest's display mode; these are its equivalents.
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Admin" },
    ],
    links: [
      { rel: "manifest", href: "/admin/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/admin/icon" },
    ],
  }),
  component: AdminLayout,
});

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Sections without a real backing feature yet — shown, but honest. */
  soon?: boolean;
};

// Mirrors the reference layout the owner asked for. `soon` renders a
// "planned" page rather than fake UI that pretends to work — every section
// below is now backed by real data, so nothing carries the flag today.
const NAV: { heading?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: "/admin", label: "Dashboard", icon: LayoutDashboard },
      { to: "/admin/calendar", label: "Calendar", icon: CalendarRange },
      { to: "/admin/appointments", label: "Appointments", icon: CalendarDays },
      { to: "/admin/customers", label: "Customers", icon: Users },
    ],
  },
  {
    heading: "Money",
    items: [
      { to: "/admin/finance", label: "Finance", icon: PiggyBank },
      { to: "/admin/sales", label: "Sales", icon: TrendingUp },
      { to: "/admin/orders", label: "Orders", icon: Receipt },
      { to: "/admin/payments", label: "Payments", icon: CreditCard },
    ],
  },
  {
    heading: "Resources",
    items: [
      { to: "/admin/services", label: "Services", icon: Package },
      { to: "/admin/addons", label: "Add-ons", icon: Sparkles },
      { to: "/admin/coupons", label: "Coupons", icon: Tag },
      { to: "/admin/agents", label: "Agents", icon: Wrench },
      { to: "/admin/locations", label: "Locations", icon: MapPin },
      { to: "/admin/assets", label: "Assets", icon: Blocks },
    ],
  },
  {
    heading: "Settings",
    items: [
      { to: "/admin/settings", label: "Settings", icon: Settings },
      { to: "/admin/automation", label: "Automation", icon: Workflow },
      { to: "/admin/integrations", label: "Integrations", icon: Plug },
      { to: "/admin/seo", label: "SEO & branding", icon: Search },
      { to: "/admin/testimonials", label: "Reviews & FAQ", icon: MessageSquareQuote },
      { to: "/admin/pages", label: "Pages & analytics", icon: Scale },
      { to: "/admin/form-fields", label: "Form Fields", icon: FileInput },
    ],
  },
];

/** ⌘K on a Mac, Ctrl K everywhere else — whichever the keyboard actually has. */
function shortcutLabel(): string {
  if (typeof navigator === "undefined") return "Ctrl K";
  return /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";
}

function AdminLayout() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // The page wrapper is keyed on the RESOLVED location, not the requested
  // one. location changes the instant a link is clicked, while <Outlet/> keeps
  // showing the old page until the new route's code has loaded. Keying on
  // location therefore remounted the OLD page for a few frames ("Loading
  // customers…" flashed on the way to Orders) before the new one appeared,
  // the "cuts back" glitch. resolvedLocation changes together with the Outlet.
  const shownPath = useRouterState({
    select: (s) => s.resolvedLocation?.pathname ?? s.location.pathname,
  });
  const [user, setUser] = useState<PublicUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const { theme, toggle, themeRef } = useAdminTheme();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shortcut, setShortcut] = useState("Ctrl K");
  const searchRef = useRef<HTMLInputElement | null>(null);

  /*
    Register the admin service worker.

    Done here rather than in the root so it can only ever happen on /admin —
    a customer never registers a worker, and the public site is never under
    one. The scope comes from the script's own path (/admin/), so even if it
    somehow ran elsewhere it could not intercept a customer page.

    Failure is ignored on purpose: no worker means no install prompt, which
    is a missing convenience, not a broken admin.
  */
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" }).catch(() => undefined);
  }, []);

  // Client-side guard. The real enforcement is server-side — every admin
  // server function calls requireUser() — so this is purely so an
  // unauthenticated visitor gets redirected instead of seeing empty shells.
  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((res) => {
        if (cancelled) return;
        if (!res.user) {
          void navigate({ to: "/login" });
          return;
        }
        setUser(res.user);
        setChecked(true);
      })
      .catch(() => {
        if (!cancelled) void navigate({ to: "/login" });
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  // Their profile picture, if they have set one. Fetched separately so the
  // session check stays a small response.
  useEffect(() => {
    const id = user?.avatarPhotoId;
    if (!id) {
      setAvatarUrl(null);
      return;
    }
    let cancelled = false;
    getAvatars({ data: { photoIds: [id] } })
      .then((r) => !cancelled && setAvatarUrl(r.avatars[id] ?? null))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user?.avatarPhotoId]);

  // Close the mobile drawer, and clear the jump box, whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
    setQuery("");
  }, [pathname]);

  /*
    Ctrl/⌘ K focuses "Jump to". The label is resolved after mount so the
    server-rendered markup and the first client render agree.
  */
  useEffect(() => {
    setShortcut(shortcutLabel());
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (window.matchMedia("(min-width: 1024px)").matches) {
          setCollapsed(false);
          // After the sidebar has had a frame to expand.
          requestAnimationFrame(() => searchRef.current?.focus());
        } else {
          setMobileOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * Select a number field's contents when it gains focus.
   *
   * Every numeric input is controlled and shows "0" when empty. Clicking to
   * the LEFT of that zero and typing 5 produced "50", not 5 — so you had to
   * clear it by hand or nudge with the arrow keys. Selecting on focus makes
   * the first keystroke replace the value, which is what everyone expects.
   *
   * Done once here by delegation rather than on ~30 individual inputs, so it
   * also covers any number field added later. `focusin` because `focus`
   * doesn't bubble. select() only changes the selection, never the value, so
   * React's controlled state stays in sync.
   */
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el instanceof HTMLInputElement && el.type === "number" && !el.readOnly) {
        el.select();
      }
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  const signOut = async () => {
    await logout().catch(() => undefined);
    await navigate({ to: "/login" });
  };

  // "Jump to" narrows the nav in place; Enter opens the first match.
  const q = query.trim().toLowerCase();
  const groups = q
    ? NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(q)) })).filter(
        (g) => g.items.length > 0,
      )
    : NAV;
  const firstMatch = groups[0]?.items[0];

  if (!checked) {
    return (
      <div className="admin-theme flex min-h-screen items-center justify-center">
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: Infinity }}
          className="text-[13px] text-muted-foreground"
        >
          Checking your session…
        </motion.div>
      </div>
    );
  }

  const firstName = (user?.name ?? "").split(" ")[0];

  /*
    Rendered twice: the desktop sidebar and the phone drawer. The drawer gets
    no shared `layoutId`s — both copies are always mounted, and two elements
    with one layoutId make Motion measure and animate between them (from the
    hidden desktop copy) every time the drawer opens or the route changes.
    The drawer closes on navigation anyway, so a sliding pill there is unseen.
  */
  const renderSidebar = (inDrawer: boolean) => {
    const tight = collapsed && !inDrawer;
    return (
      <div className="flex h-full flex-col px-3 pb-3 pt-4">
        {/* Brand. The wordmark is the shop's own logo; collapsed, a slanted
            N stands in for it, cut at the logo's angle. */}
        <div className={`mb-4 flex h-8 items-center ${tight ? "justify-center" : "justify-between pl-2.5 pr-0.5"}`}>
          {tight ? (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[var(--inverse)] text-[15px] font-bold italic text-[var(--inverse-foreground)]"
            >
              N
            </button>
          ) : (
            <>
              <Link to="/admin" aria-label="Dashboard" className="flex min-w-0 items-center">
                <img src={logo} alt="Nate Auto Detailing" className="admin-logo h-[19px] w-auto" />
              </Link>
              {!inDrawer && (
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-[var(--fill-2)] hover:text-foreground"
                >
                  <PanelLeft className="h-[15px] w-[15px]" />
                </button>
              )}
            </>
          )}
        </div>

        {/* Jump to a page. Narrows the list below as you type. */}
        {!tight && (
          <label className="mb-2 flex h-9 items-center gap-2 rounded-full bg-[var(--fill-2)] px-3 ring-1 ring-inset ring-transparent transition focus-within:bg-[var(--card)] focus-within:ring-[var(--line-3)]">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inDrawer ? undefined : searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && firstMatch) {
                  e.preventDefault();
                  void navigate({ to: firstMatch.to });
                  e.currentTarget.blur();
                } else if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Jump to…"
              aria-label="Jump to a page"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            />
            {!inDrawer && !query && (
              <kbd className="shrink-0 rounded-md bg-[var(--card)] px-1.5 py-px font-sans text-[10.5px] font-medium text-muted-foreground ring-1 ring-inset ring-[var(--line-2)]">
                {shortcut}
              </kbd>
            )}
          </label>
        )}

        <nav className="admin-scroll -mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2">
          {groups.length === 0 && (
            <p className="px-2.5 py-3 text-[12.5px] text-muted-foreground">
              No page matches “{query.trim()}”.
            </p>
          )}
          {groups.map((group, gi) => (
            <div key={group.heading ?? gi}>
              {group.heading && !tight && (
                <p className="px-2.5 pb-1 pt-5 text-[11.5px] font-medium text-muted-foreground/75">
                  {group.heading}
                </p>
              )}
              {group.heading && tight && <div className="mx-2 my-3 border-t border-[var(--line-1)]" />}

              <div className="space-y-px">
                {group.items.map((item) => {
                  // "/admin" must match exactly, or it would light up on every child.
                  const active = item.to === "/admin" ? pathname === "/admin" : pathname.startsWith(item.to);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      // Fetch the page's code on hover, so the click itself
                      // has nothing to wait for. Admin routes have no loaders,
                      // so this never calls the server.
                      preload="intent"
                      title={tight ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className="group relative block rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <div
                        className={`relative isolate flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] font-medium transition-colors ${
                          active
                            ? "text-white"
                            : "text-foreground/80 hover:bg-[var(--fill-2)] hover:text-foreground"
                        } ${tight ? "justify-center px-0" : ""}`}
                      >
                        {/* The current page: BoardUI's blue chip — a short
                            gradient, a 1px ring and a lit top edge. */}
                        {active && (
                          <motion.span
                            layoutId={inDrawer ? undefined : "admin-nav-active"}
                            transition={{ type: "spring", stiffness: 480, damping: 38 }}
                            className="admin-nav-active absolute inset-0 -z-10 rounded-[10px]"
                          />
                        )}
                        <Icon className="h-4 w-4 shrink-0" />
                        {!tight && <span className="truncate">{item.label}</span>}
                        {!tight && item.soon && (
                          <span
                            className="ml-auto shrink-0 rounded-full bg-[var(--fill-2)] px-1.5 py-px text-[10px] font-medium text-muted-foreground"
                            title="Planned - not built yet"
                          >
                            Soon
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Account. Who is signed in, the theme switch, and the way out. */}
        <div className="shrink-0 space-y-1 border-t border-[var(--line-1)] pt-2">
          <Link
            to="/"
            title={tight ? "View live site" : undefined}
            className={`flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-[var(--fill-2)] hover:text-foreground ${
              tight ? "justify-center px-0" : ""
            }`}
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            {!tight && "View live site"}
          </Link>

          <div className={`flex items-center gap-2.5 rounded-[12px] p-1.5 ${tight ? "flex-col" : ""}`}>
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-inset ring-[var(--line-2)]"
              />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--card)] text-[12.5px] font-semibold text-foreground ring-1 ring-inset ring-[var(--line-2)]">
                {firstName.slice(0, 1).toUpperCase() || "?"}
              </span>
            )}
            {!tight && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium leading-tight text-foreground">{user?.name}</p>
                <p className="truncate text-[11.5px] capitalize leading-tight text-muted-foreground">
                  {user?.role ?? "Admin"}
                </p>
              </div>
            )}
            <div className={`flex items-center ${tight ? "flex-col gap-1" : "gap-0.5"}`}>
              <button
                type="button"
                onClick={toggle}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                title={theme === "dark" ? "Light mode" : "Dark mode"}
                className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full text-muted-foreground transition hover:bg-[var(--fill-2)] hover:text-foreground"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={theme}
                    initial={{ y: 12, opacity: 0, rotate: -35 }}
                    animate={{ y: 0, opacity: 1, rotate: 0 }}
                    exit={{ y: -12, opacity: 0, rotate: 35 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute"
                  >
                    {theme === "dark" ? <Moon className="h-[15px] w-[15px]" /> : <Sun className="h-[15px] w-[15px]" />}
                  </motion.span>
                </AnimatePresence>
              </button>
              <button
                type="button"
                onClick={signOut}
                aria-label="Sign out"
                title="Sign out"
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
              >
                <LogOut className="h-[15px] w-[15px]" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    // reducedMotion="user": every Motion animation in the admin honours the
    // device's "reduce motion" setting (the CSS loops already did).
    <MotionConfig reducedMotion="user">
      <div ref={themeRef} className="admin-theme relative flex min-h-screen">
        <RouteProgress />
        {/* Desktop sidebar, directly on the ground colour. */}
        {/* Desktop sidebar: a floating grey card inset from the window, as in
            BoardUI. */}
        <motion.aside
          animate={{ width: collapsed ? 88 : 264 }}
          transition={{ type: "spring", stiffness: 300, damping: 34 }}
          className="sticky top-0 z-30 hidden h-screen shrink-0 p-2 lg:block"
        >
          <div className="admin-sidebar h-full overflow-hidden rounded-[24px]">{renderSidebar(false)}</div>
        </motion.aside>

        {/*
          Mobile drawer.

          Always mounted and slid with a CSS transition rather than mounted on
          open and sprung in with Motion. Motion animates `x` on the main thread,
          and opening used to also mount the whole sidebar in the same frames —
          so the slide started while JS was busy and dropped frames, worst on an
          iPhone. A CSS transform transition runs on the compositor and stays
          smooth even while the next page is rendering underneath it.
          `inert` keeps the off-screen copy out of tab order and screen readers.
        */}
        <div
          onClick={() => setMobileOpen(false)}
          aria-hidden
          /* No backdrop blur on purpose: it covers the whole viewport, and
             blurring it means re-blurring the page on every frame of the fade. */
          data-open={mobileOpen}
          className="admin-drawer-scrim fixed inset-0 z-40 bg-[var(--scrim)] lg:hidden"
        />
        <aside
          inert={!mobileOpen}
          data-open={mobileOpen}
          className="admin-drawer admin-theme fixed inset-y-0 left-0 z-50 w-[264px] border-r border-[var(--line-1)] bg-[var(--background)] lg:hidden"
        >
          {renderSidebar(true)}
        </aside>

        {/* Main column. From lg up the page is drawn on one raised sheet,
            inset from the window edge; below that it runs edge to edge. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="admin-panel sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[var(--line-1)] px-4 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="flex h-9 w-9 items-center justify-center rounded-full text-foreground ring-1 ring-inset ring-[var(--line-2)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <img src={logo} alt="Nate Auto Detailing" className="admin-logo h-4 w-auto" />
            <Link to="/" className="ml-auto text-[12.5px] font-medium text-muted-foreground">
              View site
            </Link>
          </header>

          {/*
            Page transition.

            No exit animation and no waiting: the new page settles in over a
            floor of min-height, so the frame never collapses between routes.
            `key` still forces a fresh mount per route.
          */}
          {/* Below lg the 56px top bar sits above <main>, so a full-screen
              min-height would make EVERY page scroll by the bar's height. dvh
              also tracks iOS Safari's collapsing toolbar. */}
          <main className="admin-sheet min-h-[calc(100dvh-57px)] px-4 pb-28 pt-6 sm:px-8 lg:min-h-screen lg:px-8 lg:pb-10 lg:pt-6">
            {/* CSS keyframes for the same reason as the drawer: they keep
                running on the compositor while the new page mounts. */}
            <div key={shownPath} className="admin-page-in">
              <Outlet />
            </div>
          </main>

          {/* Phones only; the sidebar covers this from `lg` up. Job mode
              hides it: that screen is a focused, full-screen task with its
              own action bar pinned where the nav would be. */}
          {!pathname.startsWith("/admin/job/") && <BottomNav />}
        </div>
      </div>
    </MotionConfig>
  );
}
