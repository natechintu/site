import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarPlus,
  CalendarX2,
  Mail,
  Pencil,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";

import {
  createCustomRule,
  getAutomation,
  removeCustomRule,
  runAutomationNow,
  resetEmailRule,
  saveEmailRule,
  saveEmailSettings,
  saveTeamNotify,
} from "@/lib/api/admin.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import { TabBar, TabPanel } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  PageHeader,
  Section,
  Select,
  SettingsRow,
  Spinner,
  SuccessNote,
  Td,
  Th,
  ToggleChip,
  inputCls,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/automation")({
  ...adminRoute,
  loader: adminLoader(() => getAutomation()),
  component: Automation,
});

type Data = Awaited<ReturnType<typeof getAutomation>>;
type Rule = Data["rules"][number];
type Trigger = "booking_confirmed" | "reminder" | "after_service" | "booking_cancelled";

const META: Record<string, { title: string; blurb: string; timing?: string }> = {
  booking_confirmed: {
    title: "Booking confirmation",
    blurb: "Sent the moment someone books.",
  },
  reminder: {
    title: "Appointment reminder",
    blurb: "A nudge before the job so nobody forgets.",
    timing: "hours before the appointment",
  },
  after_service: {
    title: "Follow-up / review request",
    blurb: "Sent after the detail is finished.",
    timing: "hours after the job ends",
  },
  booking_cancelled: {
    title: "Cancellation notice",
    blurb: "Sent when you cancel a booking.",
  },
  // Built in, but never automatic: sent when you email an invoice from
  // Payments. Missing from this list used to crash the whole page.
  invoice: {
    title: "Invoice",
    blurb: "Sent when you email an invoice from Payments.",
  },
};

// Row label for the invoice email, which has no automatic trigger.
const INVOICE_TRIGGER = { label: "Sent from Payments", icon: Receipt };

// How each trigger reads in a rule row: "Booking made → Email the customer".
// Built-in rules use their trigger as their id; custom rules carry it.
const TRIGGER: Record<Trigger, { label: string; icon: ComponentType<{ className?: string }> }> = {
  booking_confirmed: { label: "Booking made", icon: CalendarPlus },
  reminder: { label: "Before the appointment", icon: BellRing },
  after_service: { label: "Job finished", icon: Sparkles },
  booking_cancelled: { label: "Booking cancelled", icon: CalendarX2 },
};

const LOG_TONE: Record<string, Tone> = { sent: "success", failed: "danger", skipped: "neutral" };

type BuiltInId = Parameters<typeof resetEmailRule>[0]["data"]["id"];

const VARS = [
  "name",
  "fullName",
  "service",
  "addOns",
  "date",
  "time",
  "total",
  "reference",
  "location",
  "vehicle",
  "business",
  "businessPhone",
  // Block-level: expands to the whole booking summary — the same card the
  // customer sees on screen after booking.
  "details",
  "manageLink",
  "policy",
  "deposit",
  "balance",
];

type View = "workflows" | "log" | "connection" | "team";

/**
 * The last non-null value. Dialogs fade out after their state is cleared, and
 * without this their contents would vanish a frame before the dialog does.
 */
function useLatest<T>(value: T | null): T | null {
  const ref = useRef(value);
  if (value !== null) ref.current = value;
  return value ?? ref.current;
}

function Automation() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Rule>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  type NewRule = {
    name: string;
    trigger: "booking_confirmed" | "reminder" | "after_service" | "booking_cancelled";
    subject: string;
    body: string;
    offsetHours: number;
  };
  const [newRule, setNewRule] = useState<NewRule | null>(null);

  // Presentation only: which sub-section is showing, and which rule's editor
  // dialog is open. Edits still live in `drafts`, exactly as when the editors
  // were inline, so closing the dialog keeps unsaved changes.
  const [view, setView] = useState<View>("workflows");
  const [editingId, setEditingId] = useState<string | null>(null);
  const shownNew = useLatest(newRule);
  const shownEditId = useLatest(editingId);

  // Email credentials
  const [apiKey, setApiKey] = useState("");
  const [from, setFrom] = useState("");
  const [fromName, setFromName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);

  // Team notifications
  const [teamOn, setTeamOn] = useState(false);
  const [teamEmails, setTeamEmails] = useState("");
  const [savingTeam, setSavingTeam] = useState(false);

  const loadWith = async (given?: Awaited<ReturnType<typeof getAutomation>>) => {
    try {
      const res = (given ?? (await getAutomation()));
      setData(res);
      setDrafts(Object.fromEntries(res.rules.map((r) => [r.id, { ...r }])));
      setFrom(res.from);
      setFromName(res.fromName);
      setLogoUrl(res.logoUrl);
      setReplyTo(res.replyTo);
      setTeamOn(res.teamNotifyEnabled);
      setTeamEmails(res.teamNotifyEmails.join("\n"));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
    }
  };
  const load = () => loadWith();

  const teamList = teamEmails
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);

  const saveTeam = async () => {
    setSavingTeam(true);
    setError(null);
    try {
      await saveTeamNotify({ data: { enabled: teamOn, emails: teamList } });
      flash("Team notifications saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSavingTeam(false);
    }
  };

  usePreloaded(Route.useLoaderData(), loadWith);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 3500);
  };

  const saveRule = async (rule: Rule) => {
    setSavingId(rule.id);
    setError(null);
    try {
      await saveEmailRule({
        data: {
          id: rule.id as never,
          enabled: rule.enabled,
          subject: rule.subject,
          body: rule.body,
          offsetHours: rule.offsetHours,
        },
      });
      flash("Saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSavingId(null);
    }
  };

  const saveCreds = async () => {
    setSavingCreds(true);
    setError(null);
    try {
      await saveEmailSettings({
        data: {
          resendApiKey: apiKey,
          emailFrom: from,
          emailFromName: fromName,
          emailLogoUrl: logoUrl,
          emailReplyTo: replyTo,
        },
      });
      setApiKey("");
      flash("Email settings saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSavingCreds(false);
    }
  };

  if (!data && !error) return <Spinner label="Loading automation…" />;
  if (!data) return <ErrorNote>{error}</ErrorNote>;

  const metaFor = (rule: Rule) =>
    rule.custom
      ? {
          title: rule.name ?? "Custom workflow",
          blurb: "Custom workflow",
          timing:
            rule.trigger === "reminder"
              ? "hours before the appointment"
              : rule.trigger === "after_service"
                ? "hours after the job ends"
                : undefined,
        }
      : // Fallback so a built-in email added on the server later can't take
        // the page down before it gets its own entry above.
        (META[rule.id] ?? { title: rule.name ?? rule.id, blurb: "" });

  const triggerOf = (rule: Rule): Trigger => (rule.trigger ?? rule.id) as Trigger;

  const editRule = data.rules.find((r) => r.id === shownEditId) ?? null;
  const editDraft = editRule ? (drafts[editRule.id] ?? editRule) : null;
  const editMeta = editRule ? metaFor(editRule) : null;
  const editDirty =
    editRule && editDraft ? JSON.stringify(editDraft) !== JSON.stringify(editRule) : false;

  const sentCount = data.log.filter((e) => e.status === "sent").length;
  const failedCount = data.log.filter((e) => e.status === "failed").length;

  return (
    <>
      <PageHeader
        title="Automation"
        subtitle="Emails that send themselves — confirmations, reminders and follow-ups."
        actions={
          <>
            <Button
              loading={running}
              onClick={async () => {
                setRunning(true);
                try {
                  const r = await runAutomationNow();
                  flash(`Checked ${r.checked} bookings, sent ${r.sent}.`);
                  await load();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Failed.");
                } finally {
                  setRunning(false);
                }
              }}
            >
              <Play className="h-3.5 w-3.5" /> Run now
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                setNewRule({
                  name: "",
                  trigger: "after_service",
                  subject: "",
                  body: "",
                  offsetHours: 24,
                })
              }
            >
              <Plus className="h-3.5 w-3.5" /> New workflow
            </Button>
          </>
        }
      />

      <AnimatePresence>
        {error && !editingId && !newRule && (
          <div key="error" className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
        {ok && (
          <div key="ok" className="mb-4">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>

      {!data.configured && (
        <div className="mb-4 flex flex-col gap-3 rounded-[14px] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-3.5 ring-1 ring-inset ring-[color-mix(in_srgb,var(--warning)_24%,transparent)] sm:flex-row sm:items-center">
          <AlertTriangle className="hidden h-4 w-4 shrink-0 text-[var(--warning)] sm:block" />
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-foreground">
            <span className="font-semibold">Email isn't connected yet.</span>{" "}
            <span className="text-muted-foreground">
              Rules below are saved but nothing sends. Add a Resend API key and a verified
              from-address to switch it on.
            </span>
          </p>
          {view !== "connection" && (
            <Button size="sm" className="self-start sm:self-auto" onClick={() => setView("connection")}>
              Set up email
            </Button>
          )}
        </div>
      )}

      {/* Four sub-sections, so they sit behind a segmented control rather than
          one long scroll (docs/admin-design.md, settings pages). */}
      <div className="mb-4">
        <TabBar
          layoutId="automation-view"
          value={view}
          onChange={setView}
          tabs={[
            { value: "workflows", label: "Workflows", count: data.rules.length },
            { value: "log", label: "Send log", count: data.log.length },
            { value: "connection", label: "Connection" },
            { value: "team", label: "Team alerts" },
          ]}
        />
      </div>

      <TabPanel key={view} tabKey={view}>
        {view === "workflows" && (
          <Section
            title="Workflows"
            description="The four built-in ones can be edited or switched off. Add your own to send extra emails at the same trigger points."
            flush
          >
            <ul className="divide-y divide-[var(--line-1)]">
              {data.rules.map((rule) => {
                const draft = drafts[rule.id] ?? rule;
                const meta = metaFor(rule);
                const dirty = JSON.stringify(draft) !== JSON.stringify(rule);
                const trig =
                  rule.id === "invoice"
                    ? INVOICE_TRIGGER
                    : (TRIGGER[triggerOf(rule)] ?? TRIGGER.booking_confirmed);
                const TrigIcon = trig.icon;
                const when = meta.timing
                  ? `${draft.offsetHours} h ${triggerOf(rule) === "reminder" ? "before" : "after"}`
                  : null;
                return (
                  <li
                    key={rule.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setEditingId(rule.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        setEditingId(rule.id);
                      }
                    }}
                    className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-[var(--fill-1)] focus:outline-none focus-visible:bg-[var(--fill-1)] sm:px-6"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset ${
                        draft.enabled
                          ? "bg-primary/10 text-primary ring-primary/20"
                          : "bg-[var(--fill-2)] text-muted-foreground ring-[var(--line-1)]"
                      }`}
                    >
                      <TrigIcon className="h-4 w-4" />
                    </span>

                    <div className="min-w-0 flex-1 basis-[220px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[13.5px] font-medium text-foreground">
                          {meta.title}
                        </p>
                        {rule.custom && (
                          <Badge variant="soft" tone="neutral">
                            Custom
                          </Badge>
                        )}
                        {dirty && (
                          <Badge variant="soft" tone="warning">
                            Unsaved
                          </Badge>
                        )}
                      </div>
                      {/* Trigger → action, readable without opening the rule. */}
                      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-muted-foreground">
                        <span className="text-foreground/80">{trig.label}</span>
                        {when && <span className="tnum">· {when}</span>}
                        <ArrowRight className="h-3 w-3 shrink-0 opacity-60" />
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3 w-3" /> Email the customer
                        </span>
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-muted-foreground/80">
                        {draft.subject || "No subject yet"}
                      </p>
                    </div>

                    <div className="ml-auto flex items-center gap-1.5">
                      {/* The switch edits the draft, like every other field —
                          it takes effect when saved. */}
                      {dirty && (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={savingId === rule.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void saveRule(draft);
                          }}
                        >
                          Save
                        </Button>
                      )}
                      <ToggleChip
                        on={draft.enabled}
                        labels={["On", "Off"]}
                        onChange={(next) =>
                          setDrafts({ ...drafts, [rule.id]: { ...draft, enabled: next } })
                        }
                      />
                      <IconButton
                        label="Edit email"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(rule.id);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </IconButton>
                      {rule.custom && (
                        <IconButton
                          label="Delete workflow"
                          size="sm"
                          className="hover:text-destructive"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!confirm("Delete this workflow?")) return;
                            await removeCustomRule({ data: { id: rule.id } });
                            await load();
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}

        {view === "log" && (
          <Section
            title="Recent sends"
            description="Every email the workflows tried to send, newest first."
            actions={
              data.log.length > 0 ? (
                <>
                  <Badge tone="success">{sentCount} sent</Badge>
                  {failedCount > 0 && <Badge tone="danger">{failedCount} failed</Badge>}
                </>
              ) : undefined
            }
            flush
          >
            {data.log.length === 0 ? (
              <div className="p-5 sm:p-6">
                <EmptyState
                  icon={Send}
                  title="Nothing sent yet"
                  body="Emails show up here as the workflows send them. Run now checks for anything that's due."
                />
              </div>
            ) : (
              // Dense table that scrolls inside the card on a phone rather than
              // pushing the page sideways.
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px]">
                  <thead>
                    <tr>
                      <Th>Status</Th>
                      <Th>To</Th>
                      <Th>Subject</Th>
                      <Th>Trigger</Th>
                      <Th className="text-right">Sent</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.log.map((e) => (
                      <tr
                        key={e.id}
                        className="border-b border-[var(--line-1)] last:border-0 hover:bg-[var(--fill-1)]"
                      >
                        <Td className="py-2.5">
                          <Badge tone={LOG_TONE[e.status] ?? "neutral"} className="capitalize">
                            {e.status}
                          </Badge>
                        </Td>
                        <Td className="max-w-[200px] truncate py-2.5 text-[12.5px] text-muted-foreground">
                          {e.to}
                        </Td>
                        <Td className="max-w-[320px] py-2.5">
                          <p className="truncate text-[12.5px] text-foreground">{e.subject}</p>
                          {e.error && (
                            <p className="truncate text-[11.5px] text-destructive">{e.error}</p>
                          )}
                        </Td>
                        <Td className="whitespace-nowrap py-2.5 text-[12px] text-muted-foreground">
                          {TRIGGER[e.trigger as Trigger]?.label ?? e.trigger}
                        </Td>
                        <Td className="tnum whitespace-nowrap py-2.5 text-right text-[12px] text-muted-foreground">
                          {new Date(e.createdAt).toLocaleString()}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        )}

        {view === "connection" && (
          <Section
            title="Email connection"
            description={
              <>
                Uses{" "}
                <a
                  href="https://resend.com"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground underline decoration-[var(--line-3)] underline-offset-2 hover:decoration-foreground"
                >
                  Resend
                </a>{" "}
                — free for 3,000 emails a month. Create an API key, verify your domain, paste it here.
              </>
            }
            actions={
              <Badge tone={data.configured ? "success" : "neutral"}>
                {data.configured ? "Connected" : "Not connected"}
              </Badge>
            }
            footer={
              <Button variant="primary" loading={savingCreds} onClick={saveCreds}>
                <Save className="h-3.5 w-3.5" /> Save connection
              </Button>
            }
          >
            <SettingsRow
              label="API key"
              description={data.hasKey ? "A key is saved. Leave blank to keep it." : "Starts with re_"}
            >
              <input
                className={inputCls}
                type="password"
                aria-label="API key"
                value={apiKey}
                placeholder={data.hasKey ? "••••••••••••" : "re_..."}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </SettingsRow>
            <SettingsRow label="From address" description="Must be on a domain you verified.">
              <input
                className={inputCls}
                aria-label="From address"
                value={from}
                placeholder="bookings@detailedbynate.com"
                onChange={(e) => setFrom(e.target.value)}
              />
            </SettingsRow>
            <SettingsRow label="Reply-to" description="Optional.">
              <input
                className={inputCls}
                aria-label="Reply-to"
                value={replyTo}
                placeholder="nate@detailedbynate.com"
                onChange={(e) => setReplyTo(e.target.value)}
              />
            </SettingsRow>
            <SettingsRow
              label="Sender name"
              description="What shows in the inbox instead of the bare address."
            >
              <input
                className={inputCls}
                aria-label="Sender name"
                value={fromName}
                maxLength={80}
                placeholder="Detailed by Nate"
                onChange={(e) => setFromName(e.target.value)}
              />
            </SettingsRow>
            <SettingsRow
              label="Logo URL"
              description="Must start with https:// — mail clients won't load a file from your computer. Falls back to your business name in text."
            >
              <input
                className={inputCls}
                aria-label="Logo URL"
                value={logoUrl}
                maxLength={500}
                placeholder="https://detailedbynate.com/logo.png"
                onChange={(e) => setLogoUrl(e.target.value)}
              />
            </SettingsRow>
          </Section>
        )}

        {view === "team" && (
          <Section
            title="Team notifications"
            description="Emails you and your team every time a detail is booked — on the website or added here by hand."
            footer={
              <Button variant="primary" loading={savingTeam} onClick={saveTeam}>
                <Save className="h-3.5 w-3.5" /> Save team notifications
              </Button>
            }
          >
            <SettingsRow
              label="New booking alerts"
              description="Takes effect when you save."
            >
              <ToggleChip on={teamOn} labels={["On", "Off"]} onChange={setTeamOn} />
            </SettingsRow>
            <SettingsRow label="Send to" description="One email address per line.">
              <textarea
                className={`${inputCls} min-h-[110px] resize-y`}
                aria-label="Send to"
                value={teamEmails}
                placeholder="nate@detailedbynate.com"
                onChange={(e) => setTeamEmails(e.target.value)}
              />
              {data.team.some((m) => !teamList.includes(m.email)) && (
                <ChipRow label="Add" className="mt-3">
                  {data.team
                    .filter((m) => !teamList.includes(m.email))
                    .map((m) => (
                      <TokenChip
                        key={m.email}
                        onClick={() => setTeamEmails([...teamList, m.email].join("\n"))}
                      >
                        + {m.name}
                      </TokenChip>
                    ))}
                </ChipRow>
              )}
            </SettingsRow>
          </Section>
        )}
      </TabPanel>

      {/* Editing a rule: the same draft the row's switch writes to. */}
      <EditorModal
        open={Boolean(editingId)}
        onClose={() => setEditingId(null)}
        width="lg"
        title={editMeta?.title ?? "Edit workflow"}
        footer={
          editRule && editDraft ? (
            <>
              {/* Defaults only seed an empty database, so a shop running
                  since before a template changed would never otherwise
                  see the new wording. */}
              {/* The server's reset only knows the four automatic emails. */}
              {!editRule.custom && editRule.id !== "invoice" && (
                <Button
                  variant="ghost"
                  className="mr-auto"
                  loading={savingId === `reset:${editRule.id}`}
                  onClick={async () => {
                    if (!confirm("Replace this email with the default wording?")) return;
                    setSavingId(`reset:${editRule.id}`);
                    setError(null);
                    try {
                      await resetEmailRule({ data: { id: editRule.id as BuiltInId } });
                      flash("Reset to the default wording.");
                      await load();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Couldn't reset.");
                    } finally {
                      setSavingId(null);
                    }
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Reset to default</span>
                  <span className="sm:hidden">Reset</span>
                </Button>
              )}
              <Button
                variant={editDirty ? "primary" : "outline"}
                loading={savingId === editRule.id}
                disabled={!editDirty}
                onClick={() => saveRule(editDraft)}
              >
                <Save className="h-3.5 w-3.5" /> {editDirty ? "Save changes" : "Saved"}
              </Button>
            </>
          ) : undefined
        }
      >
        {editRule && editDraft && editMeta && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] text-muted-foreground">{editMeta.blurb}</p>
              <ToggleChip
                on={editDraft.enabled}
                labels={["On", "Off"]}
                onChange={(next) =>
                  setDrafts({ ...drafts, [editRule.id]: { ...editDraft, enabled: next } })
                }
              />
            </div>

            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>
            <AnimatePresence>{ok && <SuccessNote>{ok}</SuccessNote>}</AnimatePresence>

            {editMeta.timing && (
              <Field label="Timing">
                <div className="flex items-center gap-2">
                  <input
                    className={`${inputCls} w-24`}
                    type="number"
                    min={0}
                    max={720}
                    value={editDraft.offsetHours}
                    onChange={(e) =>
                      setDrafts({
                        ...drafts,
                        [editRule.id]: { ...editDraft, offsetHours: Number(e.target.value) },
                      })
                    }
                  />
                  <span className="text-[12.5px] text-muted-foreground">{editMeta.timing}</span>
                </div>
              </Field>
            )}

            <Field label="Subject">
              <input
                className={inputCls}
                value={editDraft.subject}
                maxLength={200}
                onChange={(e) =>
                  setDrafts({ ...drafts, [editRule.id]: { ...editDraft, subject: e.target.value } })
                }
              />
            </Field>

            <Field label="Message">
              <textarea
                className={`${inputCls} min-h-[220px] resize-y font-mono text-[12.5px] leading-relaxed`}
                value={editDraft.body}
                maxLength={5000}
                onChange={(e) =>
                  setDrafts({ ...drafts, [editRule.id]: { ...editDraft, body: e.target.value } })
                }
              />
            </Field>

            <ChipRow label="Insert">
              {VARS.map((v) => (
                <TokenChip
                  key={v}
                  mono
                  onClick={() =>
                    setDrafts({
                      ...drafts,
                      [editRule.id]: { ...editDraft, body: `${editDraft.body}{{${v}}}` },
                    })
                  }
                >
                  {`{{${v}}}`}
                </TokenChip>
              ))}
            </ChipRow>
          </>
        )}
      </EditorModal>

      <EditorModal
        open={Boolean(newRule)}
        onClose={() => setNewRule(null)}
        width="lg"
        title="New workflow"
        footer={
          shownNew ? (
            <>
              <Button onClick={() => setNewRule(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={
                  !shownNew.name.trim() || !shownNew.subject.trim() || !shownNew.body.trim()
                }
                onClick={async () => {
                  if (!newRule) return;
                  try {
                    await createCustomRule({ data: { ...newRule, enabled: true } });
                    setNewRule(null);
                    flash("Workflow created.");
                    await load();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not create it.");
                  }
                }}
              >
                Create workflow
              </Button>
            </>
          ) : undefined
        }
      >
        {shownNew && (
          <>
            {/* Shown here too: the page's own note is hidden behind the dialog. */}
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>
            <FieldRow>
              <Field label="Name" hint="Just for you - customers never see it.">
                <input
                  className={inputCls}
                  value={shownNew.name}
                  maxLength={80}
                  placeholder="Second review nudge"
                  onChange={(e) => setNewRule({ ...shownNew, name: e.target.value })}
                />
              </Field>

              <Field label="When should it send?">
                <Select
                  value={shownNew.trigger}
                  onChange={(e) =>
                    setNewRule({
                      ...shownNew,
                      trigger: e.target.value as NewRule["trigger"],
                    })
                  }
                >
                  <option value="booking_confirmed">When a booking is made</option>
                  <option value="reminder">Before the appointment</option>
                  <option value="after_service">After the job is finished</option>
                  <option value="booking_cancelled">When a booking is cancelled</option>
                </Select>
              </Field>
            </FieldRow>

            {(shownNew.trigger === "reminder" || shownNew.trigger === "after_service") && (
              <Field label="Hours offset">
                <input
                  className={`${inputCls} sm:w-40`}
                  type="number"
                  min={0}
                  max={720}
                  value={shownNew.offsetHours}
                  onChange={(e) =>
                    setNewRule({ ...shownNew, offsetHours: Number(e.target.value) })
                  }
                />
              </Field>
            )}

            <Field label="Subject">
              <input
                className={inputCls}
                value={shownNew.subject}
                maxLength={200}
                onChange={(e) => setNewRule({ ...shownNew, subject: e.target.value })}
              />
            </Field>

            <Field label="Message">
              <textarea
                className={`${inputCls} min-h-[170px] resize-y font-mono text-[12.5px] leading-relaxed`}
                value={shownNew.body}
                maxLength={5000}
                onChange={(e) => setNewRule({ ...shownNew, body: e.target.value })}
              />
            </Field>

            <ChipRow label="Insert">
              {VARS.map((v) => (
                <TokenChip
                  key={v}
                  mono
                  onClick={() => setNewRule({ ...shownNew, body: `${shownNew.body}{{${v}}}` })}
                >
                  {`{{${v}}}`}
                </TokenChip>
              ))}
            </ChipRow>
          </>
        )}
      </EditorModal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Local pieces. The kit has no clickable "insert this" chip (Badge is a label,
// ToggleChip is an on/off switch), so this is one, drawn with the same tokens.
// ---------------------------------------------------------------------------

function ChipRow({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className="mr-0.5 text-[11.5px] text-muted-foreground">{label}:</span>
      {children}
    </div>
  );
}

function TokenChip({
  children,
  onClick,
  mono = false,
}: {
  children: ReactNode;
  onClick: () => void;
  mono?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full bg-[var(--fill-2)] px-2.5 py-1 text-muted-foreground ring-1 ring-inset ring-[var(--line-1)] transition-colors hover:bg-[var(--fill-3)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
        mono ? "font-mono text-[11px]" : "text-[11.5px] font-medium"
      }`}
    >
      {children}
    </button>
  );
}
