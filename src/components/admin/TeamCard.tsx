import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { KeyRound, Lock, Plus, Trash2, UserPlus } from "lucide-react";

import {
  addUser,
  getMe,
  listTeam,
  removeUser,
  resetUserPassword,
  setUserRole,
} from "@/lib/api/auth.functions";
import { EditorModal } from "./EditorModal";
import {
  Avatar,
  Badge,
  Button,
  ErrorNote,
  Field,
  IconButton,
  Section,
  Select,
  SuccessNote,
  inputCls,
} from "./ui";

type Member = Awaited<ReturnType<typeof listTeam>>["users"][number];

/**
 * Team management. Owner-only — staff get a clear explanation instead of a
 * broken panel, since listTeam() throws FORBIDDEN for them.
 */
export function TeamCard() {
  const [users, setUsers] = useState<Member[] | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);

  const [draft, setDraft] = useState({
    name: "",
    email: "",
    password: "",
    role: "staff" as "owner" | "staff",
  });
  const [newPassword, setNewPassword] = useState("");

  const load = async () => {
    try {
      const [team, me] = await Promise.all([listTeam(), getMe()]);
      setUsers(team.users);
      setMeId(me.user?.id ?? null);
      setAllowed(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg.includes("FORBIDDEN")) setAllowed(false);
      else setError(msg || "Couldn't load the team.");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 3500);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await addUser({
        data: {
          name: draft.name.trim(),
          email: draft.email.trim(),
          password: draft.password,
          role: draft.role,
        },
      });
      setAdding(false);
      setDraft({ name: "", email: "", password: "", role: "staff" });
      flash("Account created. Send them the password to sign in with.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create that account.");
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (m: Member, role: "owner" | "staff") => {
    setError(null);
    try {
      await setUserRole({ data: { userId: m.id, role } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change that role.");
    }
  };

  const remove = async (m: Member) => {
    if (!confirm(`Remove ${m.name}? They'll be signed out immediately.`)) return;
    setError(null);
    try {
      await removeUser({ data: { userId: m.id } });
      flash(`${m.name} removed.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove them.");
    }
  };

  const doReset = async () => {
    if (!resetting) return;
    setBusy(true);
    setError(null);
    try {
      await resetUserPassword({ data: { userId: resetting.id, newPassword } });
      setResetting(null);
      setNewPassword("");
      flash("Password reset. They've been signed out of all devices.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reset it.");
    } finally {
      setBusy(false);
    }
  };

  if (!allowed) {
    return (
      <Section title="Team">
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
            <Lock className="h-3.5 w-3.5" />
          </span>
          <p className="pt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            Only owners can manage accounts. Ask an owner if you need access.
          </p>
        </div>
      </Section>
    );
  }

  const owners = users?.filter((u) => u.role === "owner").length ?? 0;

  return (
    <Section
      flush
      title="Team"
      description="Owners can manage everything. Staff can run the shop but can't add or remove accounts, delete records, or change the catalog permanently."
      actions={
        <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
          <UserPlus className="h-3.5 w-3.5" /> Add admin
        </Button>
      }
    >
      <AnimatePresence>
        {(error || ok) && !adding && !resetting && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="border-b border-[var(--line-1)] px-5 py-3 sm:px-6"
          >
            {error ? <ErrorNote>{error}</ErrorNote> : <SuccessNote>{ok}</SuccessNote>}
          </motion.div>
        )}
      </AnimatePresence>

      {users && (
        <div className="flex items-center gap-2 border-b border-[var(--line-1)] bg-[var(--fill-1)] px-5 py-2 text-[12px] text-muted-foreground sm:px-6">
          <span className="tnum">
            {users.length} {users.length === 1 ? "account" : "accounts"}
          </span>
          <span aria-hidden>·</span>
          <span className="tnum">
            {owners} {owners === 1 ? "owner" : "owners"}
          </span>
        </div>
      )}

      <div>
        {users?.map((m) => (
          <motion.div
            key={m.id}
            layout="position"
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)] sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-6"
          >
            <Avatar name={m.name} />
            <div className="min-w-0">
              <p className="flex min-w-0 items-center gap-2 text-[13.5px] font-semibold text-foreground">
                <span className="truncate">{m.name}</span>
                {m.id === meId && (
                  <Badge variant="soft" tone="neutral">
                    You
                  </Badge>
                )}
              </p>
              <p className="truncate text-[12px] text-muted-foreground">
                {m.email}
                {m.lastLoginAt && ` · last in ${new Date(m.lastLoginAt).toLocaleDateString()}`}
              </p>
            </div>

            {/* On a phone the controls drop under the name, lined up with it. */}
            <div className="col-start-2 flex items-center gap-1 sm:col-start-auto">
              <Select
                compact
                aria-label={`${m.name}'s role`}
                className="mr-1 w-[104px]"
                value={m.role}
                onChange={(e) => changeRole(m, e.target.value as "owner" | "staff")}
              >
                <option value="owner">Owner</option>
                <option value="staff">Staff</option>
              </Select>
              <IconButton label="Reset password" onClick={() => setResetting(m)}>
                <KeyRound className="h-3.5 w-3.5" />
              </IconButton>
              {m.id !== meId ? (
                <IconButton
                  label="Remove"
                  onClick={() => remove(m)}
                  className="hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              ) : (
                // Keeps the columns lined up on your own row, which can't be removed.
                <span className="h-8 w-8" aria-hidden />
              )}
            </div>
          </motion.div>
        ))}
      </div>

      {/* Add admin */}
      <EditorModal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add an admin"
        footer={
          <>
            <Button onClick={() => setAdding(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!draft.name || !draft.email || !draft.password}
              onClick={create}
            >
              <Plus className="h-3.5 w-3.5" /> Create account
            </Button>
          </>
        }
      >
        {/* Errors from the create call show here too: the card's own note is
            hidden behind the dialog while it's open. */}
        {error && <ErrorNote>{error}</ErrorNote>}
        <Field label="Name">
          <input
            className={inputCls}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field label="Email" hint="They'll sign in with this.">
          <input
            className={inputCls}
            type="email"
            value={draft.email}
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
          />
        </Field>
        <Field
          label="Temporary password"
          hint="At least 10 characters with a number. Share it with them, then they can change it in Settings."
        >
          <input
            className={inputCls}
            type="text"
            value={draft.password}
            onChange={(e) => setDraft({ ...draft, password: e.target.value })}
          />
        </Field>
        <Field label="Role">
          <Select
            value={draft.role}
            onChange={(e) => setDraft({ ...draft, role: e.target.value as "owner" | "staff" })}
          >
            <option value="staff">Staff</option>
            <option value="owner">Owner</option>
          </Select>
        </Field>
      </EditorModal>

      <EditorModal
        open={Boolean(resetting)}
        onClose={() => setResetting(null)}
        title={resetting ? `Reset ${resetting.name}'s password` : "Reset password"}
        footer={
          <>
            <Button onClick={() => setResetting(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!newPassword} onClick={doReset}>
              Reset password
            </Button>
          </>
        }
      >
        {error && <ErrorNote>{error}</ErrorNote>}
        <Field label="New password" hint="They'll be signed out of every device.">
          <input
            className={inputCls}
            type="text"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </Field>
      </EditorModal>
    </Section>
  );
}
