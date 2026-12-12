import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeft, Lock, Mail, User } from "lucide-react";

import logo from "@/assets/logo.png";
import { getAuthStatus, login, setupOwner } from "@/lib/api/auth.functions";
import { useAdminTheme } from "@/components/admin/theme";
import { Badge, Button, ErrorNote, Field, inputCls } from "@/components/admin/ui";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in — Detailed by Nate" },
      // Keep the admin out of search results.
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  // Same light/dark preference as the admin, so signing in doesn't flash
  // from one theme to the other. The hook also restores <html>/<body> when
  // this page unmounts, and the admin shell takes over from there.
  const { themeRef } = useAdminTheme();
  const [mode, setMode] = useState<"loading" | "login" | "setup">("loading");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Decide between "sign in" and "create the first account" — and bounce
  // straight through if there's already a valid session cookie.
  useEffect(() => {
    let cancelled = false;
    getAuthStatus()
      .then((res) => {
        if (cancelled) return;
        if (res.user) {
          void navigate({ to: "/admin" });
          return;
        }
        setMode(res.needsSetup ? "setup" : "login");
      })
      .catch(() => {
        if (!cancelled) setMode("login");
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "setup" && password !== confirm) {
      setError("Those passwords don't match.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "setup") {
        await setupOwner({ data: { name: name.trim(), email: email.trim(), password } });
      } else {
        await login({ data: { email: email.trim(), password } });
      }
      await navigate({ to: "/admin" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    /*
      Drawn inside `.admin-theme` so it shares the admin's neutral ground,
      tokens and light/dark handling — the old teal/purple ambient glow went
      with the redesign. The logo is white artwork; `.admin-logo` inks it on
      the light ground.
    */
    <div
      ref={themeRef}
      className="admin-theme relative flex min-h-screen flex-col items-center justify-center px-4 py-20"
    >
      <Link
        to="/"
        className="absolute left-4 top-4 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-[var(--fill-2)] hover:text-foreground sm:left-6 sm:top-6"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to site
      </Link>

      {/* The page settles in once, as a whole — no springs on the pieces. */}
      <div className="admin-page-in flex w-full max-w-[400px] flex-col items-center">
        <img src={logo} alt="Nate Auto Detailing" className="admin-logo mb-7 h-6 w-auto" />

        <div className="w-full overflow-hidden rounded-[18px] border border-[var(--line-1)] bg-[var(--panel)] shadow-[var(--edge-light),0_1px_2px_oklch(0_0_0/0.06),0_24px_60px_-28px_oklch(0_0_0/0.45)]">
          <div className="px-6 pb-6 pt-7 sm:px-8 sm:pb-8 sm:pt-8">
            {mode === "setup" && (
              <Badge variant="soft" tone="accent" className="mb-3">
                First-run setup
              </Badge>
            )}
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.03em] text-foreground">
              {mode === "setup" ? "Create your account" : "Sign in to the admin"}
            </h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              {mode === "setup"
                ? "No account exists yet. This first one becomes the owner."
                : "Sign in to manage bookings, customers and settings."}
            </p>

            {mode === "loading" ? (
              <div className="mt-7 space-y-4" aria-busy="true" aria-label="Loading">
                <div className="space-y-1.5">
                  <div className="h-3 w-12 rounded-full bg-[var(--fill-2)]" />
                  <div className="h-[38px] animate-pulse rounded-[10px] bg-[var(--fill-2)]" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-3 w-16 rounded-full bg-[var(--fill-2)]" />
                  <div className="h-[38px] animate-pulse rounded-[10px] bg-[var(--fill-2)]" />
                </div>
                <div className="h-10 animate-pulse rounded-full bg-[var(--fill-3)]" />
              </div>
            ) : (
              <form onSubmit={submit} className="mt-7 space-y-4">
                <AnimatePresence initial={false}>
                  {mode === "setup" && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <Field label="Your name">
                        <div className="relative">
                          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                          <input
                            className={`${inputCls} pl-9`}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Nate"
                            autoComplete="name"
                            required
                            maxLength={80}
                          />
                        </div>
                      </Field>
                    </motion.div>
                  )}
                </AnimatePresence>

                <Field label="Email">
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      className={`${inputCls} pl-9`}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@detailedbynate.com"
                      autoComplete="email"
                      required
                      maxLength={255}
                    />
                  </div>
                </Field>

                <Field
                  label="Password"
                  hint={mode === "setup" ? "At least 10 characters, with a number." : undefined}
                >
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      className={`${inputCls} pl-9`}
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••"
                      autoComplete={mode === "setup" ? "new-password" : "current-password"}
                      required
                      maxLength={200}
                    />
                  </div>
                </Field>

                <AnimatePresence initial={false}>
                  {mode === "setup" && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <Field label="Confirm password">
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                          <input
                            className={`${inputCls} pl-9`}
                            type="password"
                            value={confirm}
                            onChange={(e) => setConfirm(e.target.value)}
                            placeholder="••••••••••"
                            autoComplete="new-password"
                            required
                            maxLength={200}
                          />
                        </div>
                      </Field>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

                <div className="pt-2">
                  <Button type="submit" variant="primary" loading={busy} className="h-10 w-full">
                    {mode === "setup" ? "Create account" : "Sign in"}
                  </Button>
                </div>
              </form>
            )}
          </div>

          {/* Small print: what to do if you're stuck, plainly. */}
          <div className="border-t border-[var(--line-1)] bg-[var(--fill-1)] px-6 py-3.5 text-center text-[12px] leading-relaxed text-muted-foreground sm:px-8">
            {mode === "setup"
              ? "This screen only appears until the first account exists."
              : "Locked out? An owner can reset your password under Settings → Team."}
          </div>
        </div>
      </div>
    </div>
  );
}
