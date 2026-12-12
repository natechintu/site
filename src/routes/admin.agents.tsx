import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BadgeCheck,
  CalendarClock,
  Clock,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";

import { listAdminAgents, removeAgent, saveAgent } from "@/lib/api/operations.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import { AvatarPicker } from "@/components/admin/AvatarPicker";
import { TabBar } from "@/components/admin/TabBar";
import { getAvatars } from "@/lib/api/content.functions";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  GlassCard,
  IconButton,
  PageHeader,
  SearchInput,
  Section,
  Select,
  Spinner,
  StatTile,
  StatusPill,
  SuccessNote,
  Th,
  Toggle,
  Toolbar,
  inputCls,
  money,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/agents")({
  ...adminRoute,
  loader: adminLoader(() => listAdminAgents()),
  component: Agents,
});

type Data = Awaited<ReturnType<typeof listAdminAgents>>;
type Agent = Data["agents"][number];

// Schedule colours. These are data, not theme: each agent stores one, and the
// calendar uses it to tell people apart. They only ever appear as a swatch or
// a ring, never as text or a surface, so they read on both grounds.
const COLORS = [
  "#38bdf8",
  "#a78bfa",
  "#34d399",
  "#fbbf24",
  "#fb7185",
  "#f472b6",
  "#2dd4bf",
  "#f97316",
];

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `g-${Date.now()}-${Math.random().toString(16).slice(2)}`;

function blank(sortOrder: number): Agent {
  return {
    id: uid(),
    name: "",
    email: "",
    phone: "",
    title: "",
    payType: "none",
    payRate: 0,
    color: COLORS[sortOrder % COLORS.length],
    userId: undefined,
    notes: undefined,
    active: true,
    sortOrder,
    createdAt: new Date().toISOString(),
    jobsAssigned: 0,
    jobsCompleted: 0,
    upcoming: 0,
    revenue: 0,
    hours: 0,
    estimatedPay: 0,
    linkedAccount: null,
  };
}

type Filter = "all" | "active" | "inactive";

/** "$25/hr · 12h" or "30% commission", or null when pay isn't tracked. */
function payLabel(a: Agent): string | null {
  if (a.payType === "none") return null;
  return a.payType === "hourly"
    ? `${money(a.payRate)}/hr · ${a.hours}h`
    : `${a.payRate}% commission`;
}

function Agents() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<Agent | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  // View-only list filters; the server always returns everyone.
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const loadWith = useCallback(async (given?: Awaited<ReturnType<typeof listAdminAgents>>) => {
    try {
      setData((given ?? (await listAdminAgents())));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    }
  }, []);
  const load = useCallback(() => loadWith(), [loadWith]);

  usePreloaded(Route.useLoaderData(), loadWith);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 2600);
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return setError("Give them a name.");
    setSaving(true);
    setError(null);
    try {
      await saveAgent({
        data: {
          id: draft.id,
          name: draft.name.trim(),
          email: draft.email.trim(),
          phone: draft.phone.trim(),
          title: draft.title.trim(),
          payType: draft.payType,
          payRate: Number(draft.payRate) || 0,
          color: draft.color,
          userId: draft.userId || undefined,
          notes: draft.notes?.trim() || undefined,
          active: draft.active,
          sortOrder: draft.sortOrder,
        },
      });
      setDraft(null);
      flash(isNew ? "Team member added." : "Saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const del = async (a: Agent) => {
    if (!confirm(`Remove ${a.name}? Their jobs stay, but become unassigned.`)) return;
    try {
      await removeAgent({ data: { id: a.id } });
      flash("Removed.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove them.");
    }
  };

  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading team…" />;

  const active = data.agents.filter((a) => a.active);
  const openNew = (sortOrder: number) => {
    setDraft(blank(sortOrder));
    setIsNew(true);
  };
  const openEdit = (a: Agent) => {
    setDraft(a);
    setIsNew(false);
  };

  const q = query.trim().toLowerCase();
  const shown = data.agents.filter(
    (a) =>
      (filter === "all" || (filter === "active" ? a.active : !a.active)) &&
      (!q || [a.name, a.title, a.email, a.phone].some((v) => v?.toLowerCase().includes(q))),
  );

  return (
    <>
      <PageHeader
        title="Agents"
        subtitle="The people doing the work. Assign a job to someone from the Appointments page, then see what each person has done here."
        actions={
          <Button variant="primary" onClick={() => openNew(data.agents.length)}>
            <Plus className="h-4 w-4" /> Add team member
          </Button>
        }
      />

      <AnimatePresence>
        {ok && (
          <div className="mb-4">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>
      {error && !draft && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      {/* One tray, so the four team figures read as a single strip. */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <StatTile
          index={0}
          label="Team"
          value={active.length}
          hint={`${data.agents.length - active.length} inactive`}
          icon={Users}
          accent
        />
        <StatTile
          index={1}
          label="Unassigned jobs"
          value={data.unassigned}
          hint="no one allocated yet"
          icon={CalendarClock}
        />
        <StatTile
          index={2}
          label="Hours worked"
          value={`${data.agents.reduce((s, a) => s + a.hours, 0)}h`}
          hint="completed jobs only"
          icon={Clock}
        />
        <StatTile
          index={3}
          label="Est. pay owed"
          value={money(data.agents.reduce((s, a) => s + a.estimatedPay, 0))}
          hint="from pay settings — an estimate"
          icon={Wallet}
        />
      </div>

      <div className="mt-4">
        {data.agents.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No team members yet"
            body="Even solo, adding yourself lets you track hours worked and revenue per person. Add someone else when you take on help."
            action={
              <Button variant="primary" onClick={() => openNew(0)}>
                <Plus className="h-4 w-4" /> Add team member
              </Button>
            }
          />
        ) : (
          <>
            {/* isolate: TabBar's pill sits at -z-10 and needs a stacking context above the sheet. */}
            <Toolbar className="isolate">
              <TabBar
                layoutId="agents-filter"
                value={filter}
                onChange={setFilter}
                tabs={[
                  { value: "all", label: "All", count: data.agents.length },
                  { value: "active", label: "Active", count: active.length },
                  {
                    value: "inactive",
                    label: "Inactive",
                    count: data.agents.length - active.length,
                  },
                ]}
              />
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search people…"
                className="w-full sm:ml-auto sm:w-64"
              />
            </Toolbar>

            <Section flush>
              {shown.length === 0 ? (
                <p className="px-6 py-12 text-center text-[13px] text-muted-foreground">
                  Nobody matches. Clear the search or pick another filter.
                </p>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr>
                          <Th className="pl-6">Person</Th>
                          <Th>Contact</Th>
                          <Th className="text-right">Done</Th>
                          <Th className="text-right">Upcoming</Th>
                          <Th className="text-right">Revenue</Th>
                          <Th>Pay</Th>
                          <Th>Status</Th>
                          <Th className="pr-6 text-right">
                            <span className="sr-only">Actions</span>
                          </Th>
                        </tr>
                      </thead>
                      <tbody>
                        <AnimatePresence initial={false}>
                          {shown.map((a) => {
                            const pay = payLabel(a);
                            return (
                              <motion.tr
                                key={a.id}
                                layout
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => openEdit(a)}
                                className="cursor-pointer border-b border-[var(--line-1)] transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                              >
                                <td className="py-3 pl-6 pr-4 align-middle">
                                  <PersonCell agent={a} onOpen={() => openEdit(a)} />
                                </td>
                                <td className="max-w-[220px] px-4 py-3 align-middle">
                                  {a.email || a.phone ? (
                                    <div className="space-y-0.5 text-[12px] text-muted-foreground">
                                      {a.email && (
                                        <p className="flex items-center gap-1.5 truncate">
                                          <Mail className="h-3 w-3 shrink-0" />
                                          <span className="truncate">{a.email}</span>
                                        </p>
                                      )}
                                      {a.phone && (
                                        <p className="flex items-center gap-1.5">
                                          <Phone className="h-3 w-3 shrink-0" />
                                          {a.phone}
                                        </p>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[12px] text-muted-foreground">—</span>
                                  )}
                                </td>
                                <td className="tnum px-4 py-3 text-right align-middle text-[13px] text-foreground">
                                  {a.jobsCompleted}
                                </td>
                                <td className="tnum px-4 py-3 text-right align-middle text-[13px] text-foreground">
                                  {a.upcoming}
                                </td>
                                <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-[13px] font-semibold tracking-[-0.02em] text-foreground">
                                  {money(a.revenue)}
                                </td>
                                <td className="whitespace-nowrap px-4 py-3 align-middle text-[12px] text-muted-foreground">
                                  {pay ? (
                                    <>
                                      {pay}
                                      <span className="tnum ml-1.5 font-semibold text-foreground">
                                        ≈ {money(a.estimatedPay)}
                                      </span>
                                    </>
                                  ) : (
                                    "Not tracked"
                                  )}
                                </td>
                                <td className="px-4 py-3 align-middle">
                                  <StatusPill status={a.active ? "active" : "inactive"} />
                                </td>
                                <td className="py-3 pl-4 pr-6 align-middle">
                                  <RowActions
                                    name={a.name}
                                    onEdit={() => openEdit(a)}
                                    onDelete={() => del(a)}
                                  />
                                </td>
                              </motion.tr>
                            );
                          })}
                        </AnimatePresence>
                      </tbody>
                    </table>
                  </div>

                  {/* Phones and tablets: a row per person, figures underneath. */}
                  <ul className="lg:hidden">
                    <AnimatePresence initial={false}>
                      {shown.map((a) => {
                        const pay = payLabel(a);
                        return (
                          <motion.li
                            key={a.id}
                            layout
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => openEdit(a)}
                            className="cursor-pointer border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                          >
                            <div className="flex items-start gap-3">
                              <div className="min-w-0 flex-1">
                                <PersonCell agent={a} onOpen={() => openEdit(a)} />
                              </div>
                              <RowActions
                                name={a.name}
                                onEdit={() => openEdit(a)}
                                onDelete={() => del(a)}
                              />
                            </div>
                            <div className="mt-3 grid grid-cols-3 gap-2 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3 py-2.5">
                              <Figure label="Done" value={String(a.jobsCompleted)} />
                              <Figure label="Upcoming" value={String(a.upcoming)} />
                              <Figure label="Revenue" value={money(a.revenue)} />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                              {!a.active && <StatusPill status="inactive" />}
                              {pay && (
                                <span>
                                  {pay}
                                  <span className="tnum ml-1.5 font-semibold text-foreground">
                                    ≈ {money(a.estimatedPay)}
                                  </span>
                                </span>
                              )}
                              {a.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="h-3 w-3" /> {a.phone}
                                </span>
                              )}
                            </div>
                          </motion.li>
                        );
                      })}
                    </AnimatePresence>
                  </ul>
                </>
              )}
            </Section>
          </>
        )}
      </div>

      <GlassCard className="mt-4 flex flex-wrap items-center gap-4 p-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
          <KeyRound className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-foreground">Logins are separate</p>
          <p className="mt-0.5 max-w-xl text-[12.5px] leading-relaxed text-muted-foreground">
            A team member here is a person you schedule work for. Giving them access to this admin
            is a different thing — create the account under Settings, then link it above.
          </p>
        </div>
        <Link to="/admin/settings">
          <Button>
            <UserPlus className="h-3.5 w-3.5" /> Manage accounts
          </Button>
        </Link>
      </GlassCard>

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        width="lg"
        title={isNew ? "Add team member" : `Edit ${draft?.name}`}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={save}>
              {isNew ? "Add team member" : "Save changes"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

            {!isNew && (
              <div className="rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] px-4 py-3.5">
                <AvatarPicker
                  kind="agent"
                  id={draft.id}
                  name={draft.name}
                  photoId={draft.avatarPhotoId}
                  color={draft.color}
                  onChange={load}
                />
              </div>
            )}

            <FormGroup title="Details">
              <FieldRow>
                <Field label="Name">
                  <input
                    className={inputCls}
                    value={draft.name}
                    maxLength={80}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </Field>
                <Field label="Job title" hint="Optional">
                  <input
                    className={inputCls}
                    value={draft.title}
                    maxLength={60}
                    placeholder="Lead detailer"
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  />
                </Field>
              </FieldRow>
              <FieldRow>
                <Field label="Email" hint="Optional">
                  <input
                    type="email"
                    className={inputCls}
                    value={draft.email}
                    maxLength={160}
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  />
                </Field>
                <Field label="Phone" hint="Optional">
                  <input
                    className={inputCls}
                    value={draft.phone}
                    maxLength={40}
                    onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  />
                </Field>
              </FieldRow>
            </FormGroup>

            <FormGroup
              title="Pay"
              description="Used for the pay estimate only. Record real wages as an expense."
            >
              <FieldRow>
                <Field label="Paid by">
                  <Select
                    value={draft.payType}
                    onChange={(e) =>
                      setDraft({ ...draft, payType: e.target.value as Agent["payType"] })
                    }
                  >
                    <option value="none">Not tracked</option>
                    <option value="hourly">Hourly rate</option>
                    <option value="commission">Commission on jobs</option>
                  </Select>
                </Field>
                {draft.payType !== "none" && (
                  <Field
                    label={draft.payType === "hourly" ? "Rate per hour" : "Commission %"}
                    hint={draft.payType === "commission" ? "Percent of the job total" : undefined}
                  >
                    <input
                      type="number"
                      min={0}
                      max={draft.payType === "commission" ? 100 : undefined}
                      step="0.01"
                      className={inputCls}
                      value={draft.payRate}
                      onChange={(e) => setDraft({ ...draft, payRate: Number(e.target.value) })}
                    />
                  </Field>
                )}
              </FieldRow>
            </FormGroup>

            <FormGroup title="Schedule and access">
              {/* Not a <Field>: that's a <label>, and a label around buttons
                  forwards a click on its caption to the first swatch. */}
              <div>
                <p className="mb-1.5 text-[12.5px] font-medium text-foreground/85">Colour</p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={draft.color === c}
                      aria-label={`Colour ${c}`}
                      onClick={() => setDraft({ ...draft, color: c })}
                      className={`h-8 w-8 rounded-full ring-offset-2 ring-offset-[var(--panel)] transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                        draft.color === c ? "ring-2 ring-foreground/80" : ""
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Used to tell people apart on the schedule
                </p>
              </div>

              {data.accounts.length > 0 && (
                <Field
                  label="Linked login"
                  hint="Optional — connects this person to an admin account"
                >
                  <Select
                    value={draft.userId ?? ""}
                    onChange={(e) => setDraft({ ...draft, userId: e.target.value || undefined })}
                  >
                    <option value="">No account</option>
                    {data.accounts.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              <Field label="Notes" hint="Optional">
                <textarea
                  className={`${inputCls} min-h-[70px] resize-y`}
                  value={draft.notes ?? ""}
                  maxLength={1000}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                />
              </Field>
            </FormGroup>

            <div className="rounded-[12px] border border-[var(--line-1)] bg-[var(--card)] px-4 py-3.5">
              <Toggle
                checked={draft.active}
                onChange={(next) => setDraft({ ...draft, active: next })}
                label="Currently working"
                hint="Inactive people keep their history but can't be assigned new jobs."
              />
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}

/** Face, name and title; the name is the keyboard way into the editor. */
function PersonCell({ agent: a, onOpen }: { agent: Agent; onOpen: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <AgentFace agent={a} />
      <div className="min-w-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className={`block max-w-full truncate rounded-md text-left text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
            a.active ? "text-foreground" : "text-muted-foreground"
          }`}
        >
          {a.name}
        </button>
        <p className="truncate text-[12px] text-muted-foreground">{a.title || "Detailer"}</p>
        {a.linkedAccount && (
          <Badge tone="accent" variant="soft" className="mt-1">
            <BadgeCheck className="h-3 w-3" /> Signs in as {a.linkedAccount}
          </Badge>
        )}
      </div>
    </div>
  );
}

/** Small label over a figure, for the phone rows. */
function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="tnum mt-0.5 truncate text-[14px] font-semibold tracking-[-0.02em] text-foreground">
        {value}
      </p>
    </div>
  );
}

/** A titled group of fields inside the dialog, divided by a hairline. */
function FormGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-4 border-t border-[var(--line-1)] pt-4 first:border-0 first:pt-0">
      <div>
        <p className="text-[13px] font-semibold text-foreground">{title}</p>
        {description && <p className="mt-0.5 text-[12px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function RowActions({
  name,
  onEdit,
  onDelete,
}: {
  name: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-end gap-0.5"
      onClick={(e) => e.stopPropagation()}
    >
      <IconButton label={`Edit ${name}`} size="sm" onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton
        label={`Remove ${name}`}
        size="sm"
        onClick={onDelete}
        className="hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

/**
 * Roster avatar: their photo when they have one, initials when they don't.
 * Fetched per agent rather than bundled into the list response so the page
 * isn't carrying base64 for people you never look at.
 *
 * The initials sit on a neutral fill with the person's schedule colour as a
 * ring, rather than on the colour itself: dark text on a pale swatch needed a
 * hardcoded text colour, and the ring still ties the face to the calendar.
 */
function AgentFace({ agent }: { agent: Agent }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!agent.avatarPhotoId) {
      setUrl(null);
      return;
    }
    getAvatars({ data: { photoIds: [agent.avatarPhotoId] } })
      .then((r) => !cancelled && setUrl(r.avatars[agent.avatarPhotoId!] ?? null))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [agent.avatarPhotoId]);

  if (url) {
    return (
      <img
        src={url}
        alt=""
        className="h-10 w-10 shrink-0 rounded-full object-cover"
        style={{ boxShadow: `0 0 0 2px var(--card), 0 0 0 3.5px ${agent.color}` }}
      />
    );
  }
  return (
    <span
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-[12.5px] font-semibold text-foreground"
      style={{ boxShadow: `inset 0 0 0 2px ${agent.color}` }}
    >
      {agent.name
        .split(" ")
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase() || "?"}
    </span>
  );
}
