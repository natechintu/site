import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Bell, Building2, Clock, Receipt, UserRound, Users } from "lucide-react";

import { getAdminSettings, saveSettings } from "@/lib/api/admin.functions";
import { TeamCard } from "@/components/admin/TeamCard";
import { SaveStatus, ScheduleCard, UnitInput } from "@/components/admin/ScheduleCard";
import { AvailabilityRangesCard } from "@/components/admin/AvailabilityRangesCard";
import { PolicyCard } from "@/components/admin/PolicyCard";
import { PushCard } from "@/components/admin/PushCard";
import { changePassword, getMe, updateProfile } from "@/lib/api/auth.functions";
import { AvatarPicker } from "@/components/admin/AvatarPicker";
import { TabBar } from "@/components/admin/TabBar";
import {
  Button,
  ErrorNote,
  PageHeader,
  Section,
  Select,
  SettingsRow,
  Spinner,
  inputCls,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, freshValue, useSkipFirst } from "@/components/admin/preload";

/**
 * The zones a mobile detailer in North America plausibly works in, plus UTC.
 * Anything else already stored is preserved as its own option rather than
 * being silently replaced — see the select below.
 */
const TIMEZONES = [
  { id: "America/Toronto", label: "Eastern Time — Toronto (EST/EDT)" },
  { id: "America/New_York", label: "Eastern Time — New York (EST/EDT)" },
  { id: "America/Chicago", label: "Central Time — Chicago (CST/CDT)" },
  { id: "America/Denver", label: "Mountain Time — Denver (MST/MDT)" },
  { id: "America/Phoenix", label: "Mountain Time — Phoenix (no DST)" },
  { id: "America/Vancouver", label: "Pacific Time — Vancouver (PST/PDT)" },
  { id: "America/Los_Angeles", label: "Pacific Time — Los Angeles (PST/PDT)" },
  { id: "America/Halifax", label: "Atlantic Time — Halifax (AST/ADT)" },
  { id: "America/St_Johns", label: "Newfoundland Time — St. John's" },
  { id: "UTC", label: "UTC" },
];

/** The current time in a zone, so the choice can be checked at a glance. */
function formatNow(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date());
  } catch {
    return "an unrecognised zone";
  }
}

export const Route = createFileRoute("/admin/settings")({
  ...adminRoute,
  loader: adminLoader(() => getAdminSettings()),
  component: SettingsPage,
});

type Settings = Awaited<ReturnType<typeof getAdminSettings>>["settings"];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Settings is split into sub-sections because it holds a dozen unrelated
 * cards. On large screens they're a sticky list on the left; below that, a
 * pill strip that scrolls sideways rather than wrapping onto three lines.
 */
type TabId = "business" | "hours" | "policies" | "notifications" | "team" | "account";

const TABS: { value: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: "business", label: "Business", icon: Building2 },
  { value: "hours", label: "Hours & booking", icon: Clock },
  { value: "policies", label: "Policies", icon: Receipt },
  { value: "notifications", label: "Notifications", icon: Bell },
  { value: "team", label: "Team", icon: Users },
  { value: "account", label: "Account", icon: UserRound },
];

function SettingsPage() {
  const pre = Route.useLoaderData();
  const [s, setS] = useState<Settings | null>(() => freshValue(pre)?.settings ?? null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<TabId>("business");
  const skipFirst = useSkipFirst(pre);

  useEffect(() => {
    if (skipFirst()) return;
    getAdminSettings()
      .then((r) => setS(r.settings))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load."));
  }, []);

  const flash = (msg: string) => {
    setOk(msg);
    setTimeout(() => setOk(null), 3500);
  };

  const save = async () => {
    if (!s) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({ data: s });
      setS(res.settings);
      flash("Business details saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  if (!s && !error) return <Spinner label="Loading settings…" />;
  if (!s) return <ErrorNote>{error}</ErrorNote>;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Business details and the rules that govern what customers can book."
      />

      <div className="lg:grid lg:grid-cols-[208px_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* Phones and tablets: the sub-sections as a scrollable pill strip.
            `w-max` stops the TabBar wrapping; the strip scrolls instead, and
            bleeds to the screen edge so it doesn't look clipped. */}
        <div className="-mx-4 mb-5 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:hidden">
          <div className="isolate w-max">
            <TabBar tabs={TABS} value={tab} onChange={setTab} layoutId="settings-tabs-strip" />
          </div>
        </div>

        {/* Large screens: a sticky list beside the content. */}
        <nav aria-label="Settings sections" className="sticky top-8 hidden lg:block">
          <SettingsNav value={tab} onChange={setTab} />
        </nav>

        {/* Every panel stays mounted and only the active one is shown. Cards
            hold unsaved edits in their own state, so unmounting on a tab
            switch would silently throw away a half-edited schedule. */}
        <div className="min-w-0">
          <Panel active={tab === "business"}>
            <Section
              title="Business details"
              description="Shown on the booking confirmation and used as the reply-to."
              footer={
                <>
                  <SaveStatus ok={ok} error={error} />
                  <Button variant="primary" loading={busy} onClick={save}>
                    Save changes
                  </Button>
                </>
              }
            >
              <SettingsRow label="Business name" description="How the shop is named to customers.">
                <input
                  className={inputCls}
                  aria-label="Business name"
                  value={s.businessName}
                  maxLength={80}
                  onChange={(e) => set("businessName", e.target.value)}
                />
              </SettingsRow>
              <SettingsRow label="Contact email" description="Customers' replies come here.">
                <input
                  className={inputCls}
                  aria-label="Contact email"
                  type="email"
                  value={s.contactEmail}
                  onChange={(e) => set("contactEmail", e.target.value)}
                />
              </SettingsRow>
              <SettingsRow label="Contact phone">
                <input
                  className={inputCls}
                  aria-label="Contact phone"
                  value={s.contactPhone}
                  onChange={(e) => set("contactPhone", e.target.value)}
                />
              </SettingsRow>
              <SettingsRow label="Service area">
                <input
                  className={inputCls}
                  aria-label="Service area"
                  value={s.serviceArea}
                  maxLength={120}
                  onChange={(e) => set("serviceArea", e.target.value)}
                />
              </SettingsRow>
              <SettingsRow
                label="Time zone"
                description="Every booking time, calendar event and reminder is in this zone. Toronto and New York are both Eastern — same clock."
              >
                <Select
                  aria-label="Time zone"
                  value={s.timezone}
                  onChange={(e) => set("timezone", e.target.value)}
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz.id} value={tz.id}>
                      {tz.label}
                    </option>
                  ))}
                  {/* Whatever is stored wins, even if it isn't in the list —
                      never silently switch someone's zone by rendering a select
                      that can't represent their current value. */}
                  {!TIMEZONES.some((t) => t.id === s.timezone) && (
                    <option value={s.timezone}>{s.timezone}</option>
                  )}
                </Select>
                <p className="mt-2 text-[12px] text-muted-foreground">
                  Right now that reads{" "}
                  <span className="tnum font-medium text-foreground">{formatNow(s.timezone)}</span>.
                </p>
              </SettingsRow>
              <SettingsRow
                label="Mobile travel fee"
                description="Added when a customer picks mobile service."
              >
                <UnitInput
                  prefix="$"
                  aria-label="Mobile travel fee in dollars"
                  min={0}
                  value={s.travelFee}
                  onChange={(e) => set("travelFee", Number(e.target.value))}
                />
              </SettingsRow>
            </Section>
          </Panel>

          <Panel active={tab === "hours"}>
            <ScheduleCard />
            <AvailabilityRangesCard />
          </Panel>

          <Panel active={tab === "policies"}>
            <PolicyCard />
          </Panel>

          <Panel active={tab === "notifications"}>
            <PushCard />
          </Panel>

          <Panel active={tab === "team"}>
            <TeamCard />
          </Panel>

          <Panel active={tab === "account"}>
            <AccountCard />
            <SecurityCard />
          </Panel>
        </div>
      </div>
    </>
  );
}

/** The large-screen version of the sub-section switcher: a vertical list
 *  whose highlight slides between items, like the TabBar pill does. */
function SettingsNav({ value, onChange }: { value: TabId; onChange: (next: TabId) => void }) {
  return (
    <ul className="isolate space-y-0.5" role="tablist" aria-orientation="vertical">
      {TABS.map((t) => {
        const active = t.value === value;
        const Icon = t.icon;
        return (
          <li key={t.value}>
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.value)}
              className={`relative flex h-9 w-full items-center gap-2.5 rounded-full px-3.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                active ? "text-foreground" : "text-muted-foreground hover:bg-[var(--fill-1)] hover:text-foreground"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="settings-tabs-list"
                  transition={{ type: "spring", stiffness: 480, damping: 38 }}
                  className="absolute inset-0 -z-10 rounded-full bg-[var(--card)] shadow-[0_0_0_1px_var(--line-1),var(--edge-light),0_1px_2px_oklch(0_0_0/0.12)]"
                />
              )}
              <Icon className={`h-4 w-4 shrink-0 ${active ? "text-primary" : ""}`} />
              {t.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One sub-section. Hidden (not unmounted) when inactive; fades up when it
 * becomes the active one, which is the only motion here — a response to the
 * tab being picked.
 */
function Panel({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <motion.div
      role="tabpanel"
      hidden={!active}
      initial={false}
      animate={active ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-4"
    >
      {children}
    </motion.div>
  );
}

function AccountCard() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [me, setMe] = useState<{ id: string; avatarPhotoId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadMe = async () => {
    const r = await getMe();
    if (r.user) {
      setName(r.user.name);
      setEmail(r.user.email);
      setMe({ id: r.user.id, avatarPhotoId: r.user.avatarPhotoId });
    }
  };

  useEffect(() => {
    void loadMe();
  }, []);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await updateProfile({ data: { name: name.trim(), email: email.trim() } });
      setMsg({ ok: true, text: "Profile updated." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Your profile"
      description="How you appear in the admin, and the address you sign in with."
      footer={
        <>
          <SaveStatus
            ok={msg?.ok ? msg.text : null}
            error={msg && !msg.ok ? msg.text : null}
          />
          <Button variant="primary" loading={busy} onClick={save}>
            Update profile
          </Button>
        </>
      }
    >
      {me && (
        <SettingsRow label="Photo">
          <AvatarPicker
            kind="user"
            id={me.id}
            name={name}
            photoId={me.avatarPhotoId}
            onChange={loadMe}
          />
        </SettingsRow>
      )}
      <SettingsRow label="Name">
        <input
          className={inputCls}
          aria-label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="Email" description="This is your sign-in address.">
        <input
          className={inputCls}
          aria-label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </SettingsRow>
    </Section>
  );
}

function SecurityCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    setMsg(null);
    if (next !== confirm) {
      setMsg({ ok: false, text: "New passwords don't match." });
      return;
    }
    setBusy(true);
    try {
      await changePassword({ data: { currentPassword: current, newPassword: next } });
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg({ ok: true, text: "Password changed. Other devices were signed out." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't change password." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Password"
      description="Changing this signs out every other device immediately."
      footer={
        <>
          <SaveStatus
            ok={msg?.ok ? msg.text : null}
            error={msg && !msg.ok ? msg.text : null}
          />
          <Button variant="primary" loading={busy} disabled={!current || !next} onClick={save}>
            Change password
          </Button>
        </>
      }
    >
      <SettingsRow label="Current password">
        <input
          className={inputCls}
          aria-label="Current password"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="New password" description="At least 10 characters, with a number.">
        <input
          className={inputCls}
          aria-label="New password"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </SettingsRow>
      <SettingsRow label="Confirm new password">
        <input
          className={inputCls}
          aria-label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </SettingsRow>
    </Section>
  );
}
