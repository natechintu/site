import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Mail,
  Plug,
  RefreshCw,
  Save,
  Send,
  Unplug,
  Webhook,
} from "lucide-react";

import {
  getAdminSettings,
  previewCalendarTemplate,
  saveCalendarTemplates,
  completeGoogleConnect,
  disconnectGoogle,
  getGoogleConsentUrl,
  getIntegrations,
  saveGoogleCredentials,
  setGoogleCalendar,
  testGoogleConnection,
} from "@/lib/api/admin.functions";
import {
  disconnectStripe,
  saveStripeSettings,
  saveWebhookSettings,
  testStripeConnection,
  testWebhook,
} from "@/lib/api/finance.functions";
import { TabPanel } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  ErrorNote,
  Field,
  IconButton,
  PageHeader,
  Section,
  Select,
  SettingsRow,
  Spinner,
  SuccessNote,
  ToggleChip,
  inputCls,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/integrations")({
  ...adminRoute,
  loader: adminLoader(() => getIntegrations()),
  component: Integrations,
});

type Data = Awaited<ReturnType<typeof getIntegrations>>;
type ServiceId = "google" | "email" | "stripe" | "webhooks";

function Integrations() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; detail: string } | null>(null);

  // Presentation only: which service's settings are open on the right.
  const [selected, setSelected] = useState<ServiceId>("google");
  const panelRef = useRef<HTMLDivElement>(null);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 4000);
  };

  const loadWith = async (given?: Awaited<ReturnType<typeof getIntegrations>>) => {
    try {
      const res = (given ?? (await getIntegrations()));
      setData(res);
      setClientId(res.google.clientId);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
    }
  };
  const load = () => loadWith();

  usePreloaded(Route.useLoaderData(), loadWith);

  // Google redirects back here with ?code=… — finish the handshake, then
  // strip the code from the URL so a refresh can't replay it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const denied = params.get("error");

    if (denied) {
      setError(`Google returned "${denied}". Nothing was changed.`);
      window.history.replaceState({}, "", "/admin/integrations");
      return;
    }
    if (!code) return;

    setBusy("connect");
    completeGoogleConnect({ data: { code } })
      .then((r) => flash(`Connected${r.email ? ` as ${r.email}` : ""}. Pick a calendar below.`))
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't finish connecting."))
      .finally(async () => {
        window.history.replaceState({}, "", "/admin/integrations");
        setBusy(null);
        await load();
      });
  }, []);

  const saveCreds = async () => {
    setBusy("save");
    setError(null);
    try {
      await saveGoogleCredentials({ data: { clientId, clientSecret } });
      setClientSecret("");
      flash("Saved. Now click Connect Google account.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    setBusy("connect");
    setError(null);
    try {
      const { url } = await getGoogleConsentUrl();
      window.location.href = url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the connection.");
      setBusy(null);
    }
  };

  /** Open a service. On a phone its panel sits under the list, so bring it up. */
  const select = (id: ServiceId) => {
    setSelected(id);
    requestAnimationFrame(() => {
      const el = panelRef.current;
      if (!el || el.getBoundingClientRect().top < window.innerHeight * 0.5) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    });
  };

  if (!data && !error) return <Spinner label="Loading integrations…" />;
  if (!data) return <ErrorNote>{error}</ErrorNote>;

  const g = data.google;
  const s = data.stripe;

  // One status per service, in the three states the owner cares about:
  // working, not set up, or set up but failing.
  const googleFailing = g.connected && Boolean(g.lastError || g.listError);
  const services: {
    id: ServiceId;
    name: string;
    blurb: string;
    detail: string;
    logo: ReactNode;
    tone: Tone;
    status: string;
    action: string;
  }[] = [
    {
      id: "google",
      name: "Google Calendar",
      blurb: "Busy times block bookings; bookings become events.",
      detail: g.connected ? g.accountEmail || "Connected account" : "Not linked to a Google account",
      logo: <GoogleCalendarLogo />,
      tone: !g.connected ? "neutral" : googleFailing ? "danger" : "success",
      status: !g.connected ? "Not connected" : googleFailing ? "Error" : "Connected",
      action: g.connected ? "Manage" : "Connect",
    },
    {
      id: "email",
      name: "Email",
      blurb: "Confirmations, reminders and follow-ups, sent by Resend.",
      detail: data.email.configured ? `Sending as ${data.email.from}` : "No sending address yet",
      logo: <ResendLogo />,
      tone: data.email.configured ? "success" : "neutral",
      status: data.email.configured ? "Connected" : "Not connected",
      action: data.email.configured ? "Manage" : "Connect",
    },
    {
      id: "stripe",
      name: "Stripe",
      blurb: "Card payment links for what a customer owes.",
      detail: s.configured
        ? s.accountName
          ? `${s.accountName}${s.livemode ? "" : " (test mode)"}`
          : `Key ${s.keyHint}`
        : "No API key saved",
      logo: <StripeLogo />,
      tone: s.configured ? "success" : "neutral",
      status: s.configured ? "Connected" : "Not connected",
      action: s.configured ? "Manage" : "Connect",
    },
    {
      id: "webhooks",
      name: "Webhooks",
      blurb: "Booking events to Zapier, Make, n8n or your own script.",
      detail: data.webhook.url || "No endpoint yet",
      logo: <WebhookLogo />,
      tone: data.webhook.url ? "success" : "neutral",
      status: data.webhook.url ? "Active" : "Not set up",
      action: data.webhook.url ? "Manage" : "Set up",
    },
  ];
  const liveCount = services.filter((x) => x.tone === "success").length;

  return (
    <>
      <PageHeader
        title="Integrations"
        subtitle="Connect the outside services this shop relies on."
        actions={
          <Badge tone={liveCount === services.length ? "success" : "neutral"}>
            {liveCount} of {services.length} connected
          </Badge>
        }
      />

      <AnimatePresence>
        {error && (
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

      {/* Services on the left (a grid on tablets, a list on phones), the open
          one's setup on the right. Every card shows its state, so you can see
          what's working without opening anything. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="grid content-start gap-2.5 sm:grid-cols-2 lg:sticky lg:top-4 lg:grid-cols-1 lg:self-start">
          {services.map((svc) => (
            <ServiceCard
              key={svc.id}
              {...svc}
              active={selected === svc.id}
              onOpen={() => select(svc.id)}
            />
          ))}

          <div className="rounded-[14px] border border-dashed border-[var(--line-2)] p-4">
            <div className="flex items-center gap-2">
              <Plug className="h-3.5 w-3.5 text-muted-foreground" />
              <p className="text-[13px] font-medium text-foreground">Also planned</p>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
              SMS reminders (Twilio), and accounting export to QuickBooks or Wave. Say the word and
              either can be wired up.
            </p>
          </div>
        </div>

        <div ref={panelRef} className="min-w-0 scroll-mt-4 space-y-4">
          <TabPanel key={selected} tabKey={selected}>
            <div className="space-y-4">
              {selected === "google" && (
                <>
                  <Section
                    title="Google Calendar"
                    description="Two-way sync. Busy events on your calendar remove those times from the booking form, and every confirmed booking creates an event. Cancelling deletes it."
                    actions={
                      <Badge tone={services[0].tone}>{services[0].status}</Badge>
                    }
                    footer={
                      g.connected ? (
                        <>
                          <Button
                            variant="danger"
                            size="sm"
                            className="mr-auto"
                            loading={busy === "disconnect"}
                            onClick={async () => {
                              if (!confirm("Disconnect Google Calendar? Existing bookings are kept.")) return;
                              setBusy("disconnect");
                              try {
                                await disconnectGoogle();
                                flash("Disconnected.");
                                await load();
                              } finally {
                                setBusy(null);
                              }
                            }}
                          >
                            <Unplug className="h-3.5 w-3.5" /> Disconnect
                          </Button>
                          <Button size="sm" onClick={connect}>
                            <Link2 className="h-3.5 w-3.5" /> Switch Google account
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            loading={busy === "test"}
                            onClick={async () => {
                              setBusy("test");
                              setTest(null);
                              try {
                                setTest(await testGoogleConnection());
                              } finally {
                                setBusy(null);
                              }
                            }}
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Test connection
                          </Button>
                        </>
                      ) : undefined
                    }
                  >
                    {/* A calendar failure never breaks a booking, so it would
                        otherwise leave no trace at all. This is that trace. */}
                    {g.connected && g.lastError && (
                      <Callout tone="warning" title="Last calendar problem" className="mb-2">
                        <p>{g.lastError}</p>
                        {g.lastErrorAt && (
                          <p className="mt-1 text-[11.5px] text-muted-foreground">
                            {new Date(g.lastErrorAt).toLocaleString()}
                          </p>
                        )}
                        <p className="mt-2 text-[11.5px] text-muted-foreground">
                          Fix it, then hit Test connection — this clears once a call succeeds.
                        </p>
                      </Callout>
                    )}

                    {g.connected ? (
                      <>
                        <SettingsRow label="Google account">
                          <p className="pt-0.5 text-[13.5px] font-medium text-foreground">
                            {g.accountEmail || "Connected account"}
                          </p>
                        </SettingsRow>

                        <SettingsRow
                          label="Calendar to sync with"
                          description="Bookings are written here, and this calendar's busy times block your availability."
                        >
                          {g.listError ? (
                            <p className="text-[12.5px] text-destructive">{g.listError}</p>
                          ) : (
                            <Select
                              aria-label="Calendar to sync with"
                              value={g.calendarId}
                              onChange={async (e) => {
                                setBusy("cal");
                                try {
                                  await setGoogleCalendar({ data: { calendarId: e.target.value } });
                                  flash("Calendar updated.");
                                  await load();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : "Couldn't switch calendar.");
                                } finally {
                                  setBusy(null);
                                }
                              }}
                            >
                              {g.calendars.length === 0 && <option value={g.calendarId}>{g.calendarId}</option>}
                              {g.calendars.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.summary}
                                  {c.primary ? " (primary)" : ""}
                                </option>
                              ))}
                            </Select>
                          )}
                        </SettingsRow>

                        <AnimatePresence>
                          {test && (
                            <motion.div
                              initial={{ opacity: 0, y: -6 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="pt-2"
                            >
                              {test.ok ? (
                                <SuccessNote>{test.detail}</SuccessNote>
                              ) : (
                                <ErrorNote>{test.detail}</ErrorNote>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </>
                    ) : (
                      <ol className="pt-1">
                        <Step n={1} title="Create a Google Cloud project and enable the Calendar API">
                          <a
                            href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com"
                            target="_blank"
                            rel="noreferrer"
                            className={linkCls}
                          >
                            Open the Calendar API page <ExternalLink className="h-3 w-3" />
                          </a>{" "}
                          and click Enable.
                        </Step>

                        <Step n={2} title="Create an OAuth client">
                          Go to{" "}
                          <a
                            href="https://console.cloud.google.com/apis/credentials"
                            target="_blank"
                            rel="noreferrer"
                            className={linkCls}
                          >
                            Credentials <ExternalLink className="h-3 w-3" />
                          </a>{" "}
                          → Create credentials → OAuth client ID → application type{" "}
                          <strong className="font-medium text-foreground">Web application</strong>. Under{" "}
                          <em>Authorised redirect URIs</em>, add exactly this:
                          <CopyRow value={g.redirectUri} />
                          <span className="mt-1.5 block text-[11.5px] text-muted-foreground">
                            When you deploy to a real domain, add that version too — the URI must match the
                            address you're using at the time.
                          </span>
                        </Step>

                        <Step n={3} title="Paste the credentials here">
                          <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                            <Field label="Client ID">
                              <input
                                className={inputCls}
                                value={clientId}
                                placeholder="1234-abc.apps.googleusercontent.com"
                                onChange={(e) => setClientId(e.target.value)}
                              />
                            </Field>
                            <Field
                              label="Client secret"
                              hint={g.hasClientSecret ? "A secret is saved. Leave blank to keep it." : undefined}
                            >
                              <input
                                className={inputCls}
                                type="password"
                                value={clientSecret}
                                placeholder={g.hasClientSecret ? "••••••••••" : "GOCSPX-..."}
                                onChange={(e) => setClientSecret(e.target.value)}
                              />
                            </Field>
                          </div>
                          <Button
                            size="sm"
                            className="mt-3"
                            loading={busy === "save"}
                            disabled={!clientId}
                            onClick={saveCreds}
                          >
                            <Save className="h-3.5 w-3.5" /> Save credentials
                          </Button>
                        </Step>

                        <Step n={4} title="Connect your Google account" last>
                          Click below, choose the Google account whose calendar you want to use, and approve.
                          You'll come straight back here.
                          <div>
                            <Button
                              variant="primary"
                              className="mt-3"
                              loading={busy === "connect"}
                              disabled={!g.hasClientId || !g.hasClientSecret}
                              onClick={connect}
                            >
                              <Link2 className="h-3.5 w-3.5" /> Connect Google account
                            </Button>
                          </div>
                          {(!g.hasClientId || !g.hasClientSecret) && (
                            <span className="mt-2 block text-[11.5px] text-muted-foreground">
                              Save your Client ID and secret first.
                            </span>
                          )}
                        </Step>
                      </ol>
                    )}
                  </Section>

                  <CalendarTemplateCard />
                </>
              )}

              {selected === "email" && (
                <Section
                  title="Email (Resend)"
                  description="Sends confirmations, reminders and follow-ups. The API key, sender and every email's wording live in Automation."
                  actions={<Badge tone={services[1].tone}>{services[1].status}</Badge>}
                  footer={
                    <Link to="/admin/automation">
                      <Button size="sm" variant="primary" tabIndex={-1}>
                        Configure it in Automation <ArrowUpRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  }
                >
                  <SettingsRow label="Sending as">
                    <p className="pt-0.5 text-[13.5px] font-medium text-foreground">
                      {data.email.configured ? data.email.from : "Not connected"}
                    </p>
                  </SettingsRow>
                  <SettingsRow label="Provider" description="Free for 3,000 emails a month.">
                    <a href="https://resend.com" target="_blank" rel="noreferrer" className={linkCls}>
                      resend.com <ExternalLink className="h-3 w-3" />
                    </a>
                  </SettingsRow>
                </Section>
              )}

              {selected === "stripe" && <StripeCard data={data.stripe} onSaved={load} />}

              {selected === "webhooks" && <WebhookCard data={data.webhook} onSaved={load} />}
            </div>
          </TabPanel>
        </div>
      </div>
    </>
  );
}

// =========================== Local pieces ================================

const linkCls =
  "inline-flex items-center gap-1 font-medium text-foreground underline decoration-[var(--line-3)] underline-offset-2 transition-colors hover:decoration-foreground";

/**
 * One service in the left-hand list. Local because it is specific to this
 * page: logo tile, name, one line on what it does, live status and the action.
 * The whole card opens the service; the button is there so the action is
 * named (Connect vs Manage) and reachable by keyboard.
 */
function ServiceCard({
  name,
  blurb,
  detail,
  logo,
  tone,
  status,
  action,
  active,
  onOpen,
}: {
  name: string;
  blurb: string;
  detail: string;
  logo: ReactNode;
  tone: Tone;
  status: string;
  action: string;
  active: boolean;
  onOpen: () => void;
}) {
  return (
    <div
      onClick={onOpen}
      className={`flex cursor-pointer flex-col rounded-[14px] border bg-[var(--card)] p-4 shadow-[var(--edge-light)] transition-colors ${
        active ? "border-primary/45" : "border-[var(--line-1)] hover:border-[var(--line-3)]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        {logo}
        <Badge tone={tone}>{status}</Badge>
      </div>
      <p className="mt-3 text-[14px] font-semibold tracking-[-0.012em] text-foreground">{name}</p>
      <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{blurb}</p>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--line-1)] pt-3">
        <p className="min-w-0 truncate text-[11.5px] text-muted-foreground">{detail}</p>
        <Button
          size="sm"
          variant={active ? "primary" : "outline"}
          aria-pressed={active}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {action}
        </Button>
      </div>
    </div>
  );
}

// Logo tiles. The only place on the page with colour of its own: each brand
// keeps its own colour inside its small tile, everything else is tokens.
const tileCls = "flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] ring-1 ring-inset";

function GoogleCalendarLogo() {
  return (
    <span className={`${tileCls} bg-[#ffffff] ring-[var(--line-2)]`} aria-hidden>
      <CalendarDays className="h-5 w-5 text-[#1a73e8]" />
    </span>
  );
}

function StripeLogo() {
  return (
    <span
      className={`${tileCls} bg-[#635bff] text-[17px] font-bold leading-none text-[#ffffff] ring-[#635bff]`}
      aria-hidden
    >
      S
    </span>
  );
}

function ResendLogo() {
  return (
    <span className={`${tileCls} bg-[#000000] ring-[var(--line-2)]`} aria-hidden>
      <Mail className="h-[18px] w-[18px] text-[#ffffff]" />
    </span>
  );
}

function WebhookLogo() {
  return (
    <span className={`${tileCls} bg-[var(--fill-2)] text-muted-foreground ring-[var(--line-1)]`} aria-hidden>
      <Webhook className="h-[18px] w-[18px]" />
    </span>
  );
}

/** Tinted note inside a Section, for a problem worth reading before the form. */
function Callout({
  tone,
  title,
  children,
  className = "",
}: {
  tone: "warning" | "neutral";
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[12px] px-4 py-3 text-[12.5px] leading-relaxed text-foreground ring-1 ring-inset ${
        tone === "warning"
          ? "bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] ring-[color-mix(in_srgb,var(--warning)_26%,transparent)]"
          : "bg-[var(--fill-1)] ring-[var(--line-1)]"
      } ${className}`}
    >
      <p className="mb-1 flex items-center gap-2 font-semibold">
        {tone === "warning" && <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning)]" />}
        {title}
      </p>
      {children}
    </div>
  );
}

/** "Insert this tag" chip; the kit has labels and switches but no clickable token. */
function TokenChip({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full bg-[var(--fill-2)] px-2.5 py-1 font-mono text-[11px] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)] transition-colors hover:bg-[var(--fill-3)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    >
      {children}
    </button>
  );
}

const CAL_VARS = [
  "service","addOns","fullName","name","phone","email","vehicle","location",
  "date","time","total","reference","notes","customFields","business","businessPhone",
];

/** Lets the owner control exactly what a synced calendar event says. */
function CalendarTemplateCard() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState<{ title: string; description: string; usedSample: boolean } | null>(null);

  useEffect(() => {
    getAdminSettings()
      .then((r) => {
        setTitle(r.settings.calendarEventTitle);
        setBody(r.settings.calendarEventDescription);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  if (!loaded) return null;

  return (
    <Section
      title="Calendar event template"
      description="What each synced event says in Google Calendar. Click a tag to insert it."
      footer={
        <>
          <Button
            size="sm"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                setPreview(await previewCalendarTemplate({ data: { title, description: body } }));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Eye className="h-3.5 w-3.5" /> Preview
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setMsg(null);
              try {
                await saveCalendarTemplates({
                  data: { calendarEventTitle: title, calendarEventDescription: body },
                });
                setMsg({ ok: true, text: "Saved. New bookings will use this." });
              } catch (e) {
                setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
              } finally {
                setBusy(false);
              }
            }}
          >
            <Save className="h-3.5 w-3.5" /> Save template
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Event title">
          <input
            className={inputCls}
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Event description">
          <textarea
            className={`${inputCls} min-h-[180px] resize-y font-mono text-[12.5px] leading-relaxed`}
            value={body}
            maxLength={4000}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[11.5px] text-muted-foreground">Insert:</span>
          {CAL_VARS.map((v) => (
            <TokenChip key={v} onClick={() => setBody((b) => `${b}{{${v}}}`)}>
              {`{{${v}}}`}
            </TokenChip>
          ))}
        </div>

        <AnimatePresence>
          {msg &&
            (msg.ok ? <SuccessNote>{msg.text}</SuccessNote> : <ErrorNote>{msg.text}</ErrorNote>)}
        </AnimatePresence>

        {/* Fades in rather than growing its height: transform and opacity
            only (CLAUDE.md #27). */}
        <AnimatePresence>
          {preview && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-4"
            >
              <p className="mb-2 text-[11.5px] font-medium text-muted-foreground">
                Preview{preview.usedSample ? " (sample data — no bookings yet)" : ""}
              </p>
              <p className="text-[14px] font-semibold text-foreground">{preview.title}</p>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-muted-foreground">
                {preview.description}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Section>
  );
}

/** A numbered setup step, joined to the next by a hairline. */
function Step({
  n,
  title,
  last = false,
  children,
}: {
  n: number;
  title: string;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="relative flex gap-3.5 pb-6 last:pb-1">
      {!last && (
        <span className="absolute bottom-0 left-[13px] top-8 w-px bg-[var(--line-2)]" aria-hidden />
      )}
      <span className="tnum flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--card)] text-[12px] font-semibold text-foreground ring-1 ring-inset ring-[var(--line-2)] shadow-[var(--edge-light)]">
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[13.5px] font-medium text-foreground">{title}</p>
        <div className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

function CopyRow({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex items-center gap-2 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] py-1 pl-3 pr-1 ring-1 ring-inset ring-[var(--line-2)]">
      <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">{value}</code>
      <IconButton
        size="sm"
        label={copied ? "Copied" : "Copy"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            /* clipboard blocked — the value is selectable on screen anyway */
          }
        }}
      >
        {copied ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </IconButton>
    </div>
  );
}

// ============================ Stripe ====================================

function StripeCard({
  data,
  onSaved,
}: {
  data: Awaited<ReturnType<typeof getIntegrations>>["stripe"];
  onSaved: () => Promise<void>;
}) {
  const [secret, setSecret] = useState("");
  const [publishable, setPublishable] = useState(data.publishableKey);
  const [currency, setCurrency] = useState(data.currency);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (id: string, fn: () => Promise<string>) => {
    setBusy(id);
    setNote(null);
    try {
      setNote({ ok: true, text: await fn() });
      await onSaved();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title="Stripe"
      description="Send a customer a card payment link for what they owe. Created from the Payments page once connected."
      actions={
        <>
          {data.configured && !data.livemode && (
            <Badge variant="soft" tone="warning">
              Test mode
            </Badge>
          )}
          <Badge tone={data.configured ? "success" : "neutral"}>
            {data.configured ? "Connected" : "Not connected"}
          </Badge>
        </>
      }
      footer={
        <>
          {data.configured && (
            <Button
              variant="danger"
              size="sm"
              className="mr-auto"
              loading={busy === "off"}
              onClick={() =>
                run("off", async () => {
                  if (!confirm("Disconnect Stripe? Existing bookings are unaffected.")) {
                    throw new Error("Cancelled.");
                  }
                  await disconnectStripe();
                  return "Disconnected.";
                })
              }
            >
              <Unplug className="h-3.5 w-3.5" /> Disconnect
            </Button>
          )}
          <Button
            size="sm"
            loading={busy === "test"}
            disabled={!data.configured}
            onClick={() =>
              run("test", async () => {
                const info = await testStripeConnection();
                return `Connected to ${info.accountName}${info.country ? ` (${info.country})` : ""}${
                  info.livemode ? "" : " — test mode"
                }.`;
              })
            }
          >
            <RefreshCw className="h-3.5 w-3.5" /> Test connection
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy === "save"}
            onClick={() =>
              run("save", async () => {
                await saveStripeSettings({
                  data: {
                    // Blank means "leave the stored key alone" — otherwise
                    // saving the currency would wipe the key.
                    ...(secret.trim() ? { stripeSecretKey: secret.trim() } : {}),
                    stripePublishableKey: publishable.trim(),
                    stripeCurrency: currency,
                  },
                });
                setSecret("");
                return "Saved.";
              })
            }
          >
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
        </>
      }
    >
      {data.configured && (
        <SettingsRow label="Account">
          <p className="pt-0.5 text-[13.5px] font-medium text-foreground">
            {data.accountName
              ? `${data.accountName}${data.livemode ? "" : " (test mode)"}`
              : `Key ${data.keyHint}`}
          </p>
        </SettingsRow>
      )}
      <SettingsRow
        label="Secret key"
        description={
          data.configured
            ? `Saved (${data.keyHint}). Enter a new one to replace it.`
            : "From Stripe, under Developers then API keys. Starts with sk_"
        }
      >
        <input
          className={inputCls}
          type="password"
          aria-label="Secret key"
          value={secret}
          placeholder={data.configured ? "••••••••••••" : "sk_test_…"}
          autoComplete="off"
          onChange={(e) => setSecret(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="Publishable key" description="Optional, safe to expose. Starts with pk_">
        <input
          className={inputCls}
          aria-label="Publishable key"
          value={publishable}
          placeholder="pk_test_…"
          autoComplete="off"
          onChange={(e) => setPublishable(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="Currency">
        <Select
          className="sm:max-w-[260px]"
          aria-label="Currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
        >
          <option value="cad">CAD — Canadian dollar</option>
          <option value="usd">USD — US dollar</option>
          <option value="gbp">GBP — Pound sterling</option>
          <option value="eur">EUR — Euro</option>
          <option value="aud">AUD — Australian dollar</option>
        </Select>
      </SettingsRow>

      <div className="space-y-3 pt-3">
        <AnimatePresence>
          {note && (note.ok ? <SuccessNote>{note.text}</SuccessNote> : <ErrorNote>{note.text}</ErrorNote>)}
        </AnimatePresence>

        <p className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
          The site never handles card numbers — Stripe hosts the payment page. Deposits at booking
          time, and marking a job paid automatically when a link is settled, would each need more
          wiring: right now a link is created on demand and you mark it paid once the money lands.
        </p>
      </div>
    </Section>
  );
}

// ============================ Webhooks ==================================

const WEBHOOK_EVENTS = [
  { id: "booking_created", label: "Booking created" },
  { id: "booking_cancelled", label: "Booking cancelled" },
  { id: "booking_completed", label: "Job completed" },
] as const;

type WebhookEventId = (typeof WEBHOOK_EVENTS)[number]["id"];

function WebhookCard({
  data,
  onSaved,
}: {
  data: Awaited<ReturnType<typeof getIntegrations>>["webhook"];
  onSaved: () => Promise<void>;
}) {
  const [url, setUrl] = useState(data.url);
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<string[]>(data.events);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (id: string, fn: () => Promise<string>) => {
    setBusy(id);
    setNote(null);
    try {
      setNote({ ok: true, text: await fn() });
      await onSaved();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title="Webhooks"
      description="POST every booking event to a URL of your choice — Zapier, Make, n8n, or your own script. This is how you connect anything not listed here."
      actions={
        <Badge tone={data.url ? "success" : "neutral"}>{data.url ? "Active" : "Not set up"}</Badge>
      }
      footer={
        <>
          <Button
            size="sm"
            loading={busy === "test"}
            disabled={!data.url}
            onClick={() =>
              run("test", async () => {
                const res = await testWebhook();
                return res.ok
                  ? `Endpoint replied ${res.status}.`
                  : `Endpoint replied ${res.status} — it received the call but rejected it.`;
              })
            }
          >
            <Send className="h-3.5 w-3.5" /> Send test
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy === "save"}
            onClick={() =>
              run("save", async () => {
                await saveWebhookSettings({
                  data: {
                    webhookUrl: url.trim(),
                    ...(secret.trim() ? { webhookSecret: secret.trim() } : {}),
                    webhookEvents: events as WebhookEventId[],
                  },
                });
                setSecret("");
                return "Saved.";
              })
            }
          >
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
        </>
      }
    >
      <SettingsRow label="Endpoint URL" description="Must use https.">
        <input
          className={inputCls}
          aria-label="Endpoint URL"
          value={url}
          placeholder="https://hooks.zapier.com/…"
          onChange={(e) => setUrl(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow
        label="Signing secret"
        description={
          data.hasSecret
            ? "Saved. Enter a new value to replace it."
            : "Optional. Sent as an HMAC-SHA256 digest in x-dbn-signature."
        }
      >
        <input
          className={inputCls}
          type="password"
          aria-label="Signing secret"
          value={secret}
          placeholder={data.hasSecret ? "••••••••••••" : "any long random string"}
          autoComplete="off"
          onChange={(e) => setSecret(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="Send on" description="Which booking events are posted. Takes effect when saved.">
        <div className="flex flex-wrap gap-1.5">
          {WEBHOOK_EVENTS.map((e) => (
            <ToggleChip
              key={e.id}
              on={events.includes(e.id)}
              labels={[e.label, e.label]}
              onChange={() =>
                setEvents((cur) =>
                  cur.includes(e.id) ? cur.filter((x) => x !== e.id) : [...cur, e.id],
                )
              }
            />
          ))}
        </div>
      </SettingsRow>

      <AnimatePresence>
        {note && (
          <div className="pt-3">
            {note.ok ? <SuccessNote>{note.text}</SuccessNote> : <ErrorNote>{note.text}</ErrorNote>}
          </div>
        )}
      </AnimatePresence>
    </Section>
  );
}
