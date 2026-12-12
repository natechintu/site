# Admin design system

How every `/admin` page is built since the December 2026 redesign. The owner's references
were BoardUI, Panelo UI, Kobra, AffectUI, transitions.dev, libraries.dev, Billables and
SakaniUI. Light mode follows BoardUI closely (values measured with the inspector): a white
page, grey trays holding white cards, a floating grey sidebar with a blue active item, tinted
status pills, bordered tables with a grey header band, and motion only where it answers an
action. We rebuild that look in our
own code. **Do not copy code or assets from those sites** (most of it is paid Pro tier); match
the feel with the pieces below.

Read CLAUDE.md first, especially #14, #22, #23, #25, #27 and #31.

## Tokens (styles.css, `.admin-theme`)

| Token | Use |
| --- | --- |
| `--background` | The page itself (white in light mode). Dialogs and slide-overs too |
| `--panel` | Grey trays (`Section`, KPI tray, empty states, table header band), the sidebar card |
| `--card` | White inner cards inside a tray; inputs; outline buttons |
| `--shadow-card` | The inner card's shadow (`0 1px 1px` 5% black in light) |
| `--line-1/2/3` | Hairlines, faintest to strongest. Borders use `--line-1` (`#ebebeb`) |
| `--fill-1/2/3` | Quiet fills: hover states, neutral chips |
| `--primary` | Blue. Focus rings, links, "you are here" in data. Never chrome |
| `--accent-fill` | The blue gradient on the active nav item and accent icon chips |
| `--inverse` / `--inverse-foreground` | Primary buttons: black on light, white on dark |
| `--success` `--warning` `--info` `--destructive` | State text and dots |
| `--success-soft` … `--danger-soft` | Tinted pill fills (BoardUI's lime / yellow / blue / pink) |
| `--edge-light` | Outline buttons' small drop shadow (`shadow-[var(--edge-light)]`) |

Utility classes: `.admin-card` (white, r10, `--shadow-card`), `.admin-sidebar` (the floating
grey sidebar card), `.admin-nav-active` (blue chip). `.liquid-glass` is now just a grey tray.

Never hardcode a colour (`white/10`, `#fff`, `text-emerald-300`, `bg-blue-500`). If you need a
state colour use `Badge` tones or the variables above. Dark mode must still work: every surface
you add has to read on both grounds.

## Shape and type

- Radius hierarchy: sidebar card 24px > tray/table/dialog 16-20px > inner card and md button
  10px > sm button 8px > pill/badge 6px. Avatars are round. Nothing else is `rounded-full`.
- Font is Inter (`--font-ui`, loaded in `__root.tsx`). Sizes: page title 20-22px semibold;
  section title 15px semibold; labels 13-14px medium; body 14px; secondary muted 12-13px.
  Figures 22-24px medium, `tracking-[-0.025em]`, `tnum`.
- **Sentence case everywhere. No all-caps labels, no tracked-out eyebrows.** (A global rule
  strips `uppercase`, but don't write it in the first place.)
- Button text says what happens: "Save changes", "Add expense", "Send test". A toast or note
  after the action uses the same verb: "Saved", "Expense added".
- Empty and error states tell the person what to do next, plainly.

## Components (`src/components/admin/ui.tsx` unless noted)

Build pages from these. Do not hand-roll your own card header, chip, input or button styles.

- `PageHeader` — title, one-line subtitle, actions (primary action last).
- `Section` — a grey tray: `title`, `description`, `actions` (top right), `footer`
  (Save/Cancel bar). With `flush` it becomes a white bordered card whose body runs edge to edge
  (tables and row lists). Things inside a tray are white `admin-card`s (or
  `rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)]`), never another grey.
- `GlassCard` — plain grey tray when you need a custom inner layout.
- `StatTile` — white KPI card: icon chip, label, figure with the `Delta` pill beside it.
  `delta` (percent vs previous period) and `goodWhen`. Put 3-4 of them in a tray:
  `<div className="grid grid-cols-2 gap-2 rounded-[16px] bg-[var(--panel)] p-2 xl:grid-cols-4">`.
- `SparkBars` — small bar sparkline (last bar is accent). Good inside a StatTile-like card.
- `Meter` — thin progress bar with a tone.
- `Badge` — `variant="dot"` (white chip with a coloured dot) or `"soft"` (tinted r6 pill, the
  BoardUI badge). Tones: neutral, accent, success, warning, danger, info.
- `StatusPill` — booking/record status (built on the same look as Badge).
- `Delta` — "+14.8%" tinted pill (lime when good, pink when bad).
- `Button` (`primary` | `outline` | `ghost` | `danger`, `size` sm|md), `IconButton` (always
  pass `label`).
- `inputCls` for inputs/textareas, `Select` for selects, `SearchInput` for search, `Field`
  for label + hint + error, `Toggle` (settings switch), `ToggleChip` (live/hidden in rows).
- `SettingsRow` — label and description on the left, control on the right. Stack several in
  a `Section`; they draw their own dividers.
- `Toolbar` — the row above a list: filters (TabBar with counts), search, selects, then
  secondary actions pushed right with `ml-auto`.
- `TableWrap`, `Th`, `Td` — bordered r16 table with a grey header band. Rows: `border-b border-[var(--line-1)] last:border-0
  hover:bg-[var(--fill-1)]`. Money right-aligned and `tnum`.
- `ListRow`, `Avatar` — scannable row that opens a record.
- `DetailPanel`, `DetailGroup`, `DetailField` — slide-over for a full record.
- `EmptyState`, `Spinner`, `ErrorNote`, `SuccessNote`, `Kbd`.
- `TabBar`, `TabPanel` (`TabBar.tsx`) — segmented control: grey r10 track, white r6 chip slides
  under the active tab.
- `EditorModal`, `FieldRow` (`EditorModal.tsx`) — create/edit dialog with header and footer bar.

If a page needs something these don't cover, write a small local component in that page's
file, styled with the same tokens. Don't edit the shared files from a page task.

## Page patterns

**List pages** (Appointments, Customers, Orders, Payments, Coupons, Agents, Locations, Assets):
PageHeader with the primary "Add …" action → optional KPI tray (only figures that help decide
something) → Toolbar (status TabBar with counts, SearchInput, filters) → the list: a table in
`Section flush` on desktop, rows or cards on phones → `DetailPanel` for the record.

**Dashboard** (`admin.index.tsx`) follows the Billables / BoardUI / Panelo composition and
should stay on this grid: four identical KPI cards (figure, change pill, track-bar mini chart)
→ Revenue chart (2/3) + "What sells" donut by package (1/3) → three equal list cards (Today,
Next 7 days, Needs attention) → Coming up table. Every block uses the page's one `Card` shell
(white, `--line-2` border, r12, 44px header with title left and a "View →" link right). Don't
nest cards or add one-off widgets; add a row of the same shape instead.

The building blocks live in `src/components/admin/dash.tsx`: `DashHeader`, `Card`, `Kpi`
(figure, change pill, track-bar mini chart; a "vs last month" foot with no comparison reads
"Nothing last month to compare"), `Donut`, `HeadLink`, `Muted`, `FootStat`, `CardEmpty`.

**Finance** (`admin.finance.tsx`) is on the same grid: DashHeader (Weekly/Monthly, range,
Export CSV, Add expense) → four Kpis (Revenue, Gross profit, Net profit, Total spend) →
"Revenue vs spend" chart (2/3) + "Where the money goes" waterfall (1/3) → Spend by category,
Profit by package, Cash and stock → the Expenses ledger (table on desktop, rows on phones).
Expense types keep one colour everywhere on the page (chart, bars, ledger chips) from the
`--viz-amber` / `--viz-sky` / `--viz-grey` tokens; `--viz-green` is profit. Use the `--viz-*`
tokens for chart fills, never the state text colours (they go muddy as fills).

**Sales** (`admin.sales.tsx`) is on the grid too: DashHeader (6/12/24 months, Export CSV) →
four Kpis (revenue, jobs and average job this month vs last, tips) → Revenue chart (2/3) +
"Booked ahead" (next eight weeks of confirmed work, 1/3) → By package, Add-ons attach rate,
Top customers → Recent sales. The breakdowns cover the same months as the chart (`getSales`
filters them to the window), so they always add up to the chart's total.

**List pages' figure rows** use `StatTile`, now drawn as the same white r12 card as `Kpi`
with its icon top-right, sitting straight on the page (no grey tray). An odd tile on a
two-up phone row spans both columns (see Orders).

**Job mode** (`admin.job.$id.tsx`) is the one deliberately different page: a phone-first,
full-screen task. A dark stopwatch card (rolling digits, a ring filling toward the booked
length, "done by" estimate, amber when running over), five segment progress, one white
card per step, and the step's action in a bar pinned to the bottom of the screen (the
phone bottom nav is hidden on this route). The clock starts with slide-to-start, not a tap.
While it runs the screen is kept awake (Wake Lock). Finishing plays a confetti burst in the
package colours, only right after finishing, not on a revisit.

**Settings pages** (Settings, Automation, Integrations, SEO & branding, Form fields, Pages &
analytics, Reviews & FAQ): PageHeader → a TabBar (or a sticky left list on `lg`) for
sub-sections when there are more than three → `Section`s of `SettingsRow`s, each Section with
its own Save in the `footer` when it saves separately. Integrations: one card per service with
its logo/icon, a status Badge and Connect/Manage.

**Catalog pages** (Services, Add-ons, Reviews): cards or rows with the item's key facts
(price, duration, live/hidden) visible without opening it.

## Layout

- Page content sits straight on the white page (there is no sheet any more); vertical rhythm between blocks is `gap-4`/`mt-4`, inside
  cards `gap-3`-`gap-5`. Don't stack cards with `mb-8` gaps.
- Grids: `lg:grid-cols-3` with a `lg:col-span-2` main column is the default two-pane split.
- Everything must work at 375px wide: tables scroll inside `TableWrap` or turn into rows,
  toolbars wrap, no horizontal page scroll. Checked page by page on 2026-12-12.
- `.admin-page-in` (the page enter animation) uses fill-mode `backwards`. With `both` it left
  an identity transform on the page wrapper, which turned every `position: fixed` child into
  one positioned against the page instead of the screen.
- Pages open with their data already there: each route's `loader` (`adminLoader` in
  `components/admin/preload.tsx`) fetches on hover, the old page stays up until it lands, and a
  2px top bar (`RouteProgress`) appears only if that takes over 150ms. See CLAUDE.md #15.
- Phone rules built into the shared pieces, so pages get them for free: KPI tiles drop their
  icon chip and tighten (two-up rows take half a screen, not a whole one); page subtitles clamp
  to two lines; `TabBar` stays on one line and scrolls sideways instead of wrapping; header
  actions go full width and wrap. Compact `Select`s force their own line height, because the
  phone 16px input rule (it stops iOS zooming in) otherwise pushes the text out of the box.

## Motion

- The page settles in as a whole (`.admin-page-in`); cards do **not** stagger in, and nothing
  lifts on hover.
- Animate what a person caused: a panel opening, a tab pill sliding, a row being removed, a
  number changing. Keep `layoutId` pills, `AnimatePresence` for things that appear/disappear.
- Only transform and opacity. No `backdrop-filter`, no `filter: blur` (CLAUDE.md #27).
- Respect reduced motion (MotionConfig already wraps the admin).

## Hard rules for anyone reworking a page

1. **Presentation only.** Keep every server function call, piece of state, validation,
   handler and behaviour exactly as it is. No feature removals. If markup restructuring
   tempts you to change logic, don't.
2. No new npm packages.
3. Don't edit `ui.tsx`, `TabBar.tsx`, `EditorModal.tsx`, `styles.css`, `admin.tsx` or any file
   outside your assignment.
4. Keep (and where useful, add) the explanatory comments; this codebase documents *why*.
5. `npx tsc --noEmit` must show no errors in your files.
