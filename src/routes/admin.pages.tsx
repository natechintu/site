import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType } from "react";
import { AnimatePresence } from "motion/react";
import { BarChart3, ChevronRight, ExternalLink, FileText, RotateCcw, Save, Scale } from "lucide-react";

import { getSitePages, saveSitePages } from "@/lib/api/admin.functions";
import { TabPanel } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  ErrorNote,
  Field,
  PageHeader,
  Section,
  SettingsRow,
  Spinner,
  SuccessNote,
  inputCls,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, freshValue, useSkipFirst } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/pages")({
  ...adminRoute,
  loader: adminLoader(() => getSitePages()),
  component: SitePages,
});

type Data = Awaited<ReturnType<typeof getSitePages>>;
type Tab = "privacy" | "terms" | "analytics";

// The policy editor is a long document, so it gets a monospace face (the
// ## / - / ** markup lines up) on top of the standard field style.
const editorCls = `${inputCls} min-h-[420px] resize-y px-4 py-3 font-mono text-[12.5px] leading-relaxed`;

/** Hostname of the analytics script, for the at-a-glance line. */
function providerOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function SitePages() {
  const pre = Route.useLoaderData();
  const [d, setD] = useState<Data | null>(() => freshValue(pre));
  const [tab, setTab] = useState<Tab>("privacy");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const skipFirst = useSkipFirst(pre);

  useEffect(() => {
    if (skipFirst()) return;
    getSitePages()
      .then(setD)
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load."));
  }, []);

  if (!d && !error) return <Spinner label="Loading pages…" />;
  if (!d) return <ErrorNote>{error}</ErrorNote>;

  const set = <K extends keyof Data>(k: K, v: Data[K]) => setD({ ...d, [k]: v });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSitePages({
        data: {
          privacyBody: d.privacyBody,
          termsBody: d.termsBody,
          analyticsScriptUrl: d.analyticsScriptUrl,
          analyticsSiteId: d.analyticsSiteId,
        },
      });
      setD({
        ...d,
        privacyUpdated: res.settings.privacyUpdated,
        termsUpdated: res.settings.termsUpdated,
      });
      setOk("Saved. The public pages update immediately.");
      setTimeout(() => setOk(null), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const isPrivacy = tab === "privacy";
  const body = isPrivacy ? d.privacyBody : d.termsBody;
  const fallback = isPrivacy ? d.defaultPrivacy : d.defaultTerms;
  const updated = isPrivacy ? d.privacyUpdated : d.termsUpdated;
  const usingDefault = !body.trim();

  // One line of state per page, so the list on the left says which pages are
  // still the starting draft without opening each one.
  const pageState = (own: string, date: string): { tone: Tone; badge: string; sub: string } =>
    own.trim()
      ? { tone: "success", badge: "Your wording", sub: `Updated ${date || "—"}` }
      : { tone: "warning", badge: "Starting draft", sub: "Not edited yet" };
  const privacyState = pageState(d.privacyBody, d.privacyUpdated);
  const termsState = pageState(d.termsBody, d.termsUpdated);
  const analyticsOn = Boolean(d.analyticsScriptUrl.trim());

  return (
    <>
      <PageHeader
        title="Pages & analytics"
        subtitle="Your privacy policy, terms, and how you measure traffic."
        actions={
          <Button variant="primary" loading={busy} onClick={save}>
            <Save className="h-3.5 w-3.5" /> Save changes
          </Button>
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

      {/* Settings pattern: the list of things you can edit on the left (on top
          on a phone), the one you picked on the right. It replaces the old tab
          strip, and shows each page's state at a glance while it does. */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:sticky lg:top-4 lg:self-start">
          <Section title="Pages" description="Linked from the footer of every public page." flush>
            <div className="p-1.5">
              <PickRow
                icon={Scale}
                title="Privacy policy"
                sub={`/privacy · ${privacyState.sub}`}
                badge={<Badge tone={privacyState.tone}>{privacyState.badge}</Badge>}
                active={tab === "privacy"}
                onClick={() => setTab("privacy")}
              />
              <PickRow
                icon={FileText}
                title="Terms of service"
                sub={`/terms · ${termsState.sub}`}
                badge={<Badge tone={termsState.tone}>{termsState.badge}</Badge>}
                active={tab === "terms"}
                onClick={() => setTab("terms")}
              />
            </div>
            <div className="border-t border-[var(--line-1)] p-1.5">
              <PickRow
                icon={BarChart3}
                title="Analytics"
                sub={
                  analyticsOn
                    ? `${providerOf(d.analyticsScriptUrl)}${d.analyticsSiteId ? ` · ${d.analyticsSiteId}` : ""}`
                    : "No tracking script"
                }
                badge={<Badge tone={analyticsOn ? "success" : "neutral"}>{analyticsOn ? "On" : "Off"}</Badge>}
                active={tab === "analytics"}
                onClick={() => setTab("analytics")}
              />
            </div>
          </Section>
        </div>

        <div className="min-w-0 lg:col-span-2">
          {/* Keyed panels: switching pages re-runs the panel's short settle-in,
              with no exit to wait out (CLAUDE.md #15). */}
          {tab !== "analytics" ? (
              <TabPanel key={tab} tabKey={tab}>
                <Section
                  title={isPrivacy ? "Privacy policy" : "Terms of service"}
                  description={
                    usingDefault
                      ? "Showing the starting draft. Edit it and save to make it yours."
                      : `Your own wording. Last updated ${updated || "—"}.`
                  }
                  actions={
                    <a href={isPrivacy ? "/privacy" : "/terms"} target="_blank" rel="noreferrer">
                      <Button size="sm" variant="outline" tabIndex={-1}>
                        View page <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    </a>
                  }
                  footer={
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mr-auto"
                        onClick={() => set(isPrivacy ? "privacyBody" : "termsBody", fallback as never)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore the starting draft
                      </Button>
                      <Button variant="primary" size="sm" loading={busy} onClick={save}>
                        Save changes
                      </Button>
                    </>
                  }
                >
                  <div className="space-y-4">
                    <Field
                      label="Page text"
                      hint="Plain text. A line starting with ## is a heading, a line starting with - is a bullet, **bold** works, and a blank line starts a new paragraph."
                    >
                      <textarea
                        className={editorCls}
                        value={body || fallback}
                        onChange={(e) =>
                          set(isPrivacy ? "privacyBody" : "termsBody", e.target.value as never)
                        }
                      />
                    </Field>

                    <p className="text-[12px] text-muted-foreground">
                      {"{{business}}, {{email}}, {{phone}} and {{cancellationPolicy}} fill themselves in from Settings."}
                    </p>

                    <p className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-4 py-3 text-[12px] leading-relaxed text-muted-foreground">
                      These drafts describe what this site actually does — the fields the booking form
                      collects, and Stripe, Resend and Google Calendar as the only services your data
                      reaches. They are a starting point, not legal advice. Read them, make them true for
                      your business, and get anything that matters checked.
                    </p>
                  </div>
                </Section>
              </TabPanel>
            ) : (
              <TabPanel key="analytics" tabKey="analytics">
                <Section
                  title="Analytics"
                  description="For a cookieless provider — Plausible, Fathom or Umami. Deliberately not Google Analytics: a cookieless script needs no consent banner, and the only cookie this site sets anywhere is the admin session."
                  actions={
                    <Badge tone={analyticsOn ? "success" : "neutral"}>
                      {analyticsOn ? "Tracking on" : "Tracking off"}
                    </Badge>
                  }
                  footer={
                    <Button variant="primary" size="sm" loading={busy} onClick={save}>
                      Save changes
                    </Button>
                  }
                >
                  <SettingsRow
                    label="Script URL"
                    description="e.g. https://plausible.io/js/script.js — leave blank for no analytics."
                  >
                    <input
                      className={inputCls}
                      value={d.analyticsScriptUrl}
                      aria-label="Script URL"
                      placeholder="https://plausible.io/js/script.js"
                      onChange={(e) => set("analyticsScriptUrl", e.target.value as never)}
                    />
                  </SettingsRow>
                  <SettingsRow
                    label="Site / domain"
                    description="Sent as data-domain. Your domain, no https://."
                  >
                    <input
                      className={inputCls}
                      value={d.analyticsSiteId}
                      aria-label="Site / domain"
                      placeholder="detailedbynate.com"
                      onChange={(e) => set("analyticsSiteId", e.target.value as never)}
                    />
                  </SettingsRow>
                </Section>
              </TabPanel>
            )}
        </div>
      </div>
    </>
  );
}

/**
 * One entry in the left-hand list. Local because the kit's ListRow is a
 * stand-alone bordered card that animates in; inside a Section the rows want
 * to be flat, with a fill marking the one that's open.
 */
function PickRow({
  icon: Icon,
  title,
  sub,
  badge,
  active,
  onClick,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  sub: string;
  badge: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
        active ? "bg-[var(--fill-2)]" : "hover:bg-[var(--fill-1)]"
      }`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] ring-1 ring-inset ${
          active
            ? "bg-primary/10 text-primary ring-primary/20"
            : "bg-[var(--fill-2)] text-muted-foreground ring-[var(--line-1)]"
        }`}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-foreground">{title}</span>
        <span className="block truncate text-[11.5px] text-muted-foreground">{sub}</span>
      </span>
      <span className="hidden shrink-0 sm:inline-flex lg:hidden xl:inline-flex">{badge}</span>
      <ChevronRight
        className={`h-3.5 w-3.5 shrink-0 transition-colors ${active ? "text-foreground" : "text-muted-foreground/50"}`}
      />
    </button>
  );
}
