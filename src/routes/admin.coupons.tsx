import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Pencil, Plus, Tag, Trash2, Users } from "lucide-react";

import { listAdminCoupons, removeCoupon, saveCoupon } from "@/lib/api/admin.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import { TabBar } from "@/components/admin/TabBar";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  Meter,
  PageHeader,
  SearchInput,
  Section,
  Select,
  Spinner,
  Th,
  Toggle,
  Toolbar,
  inputCls,
  type Tone,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/coupons")({
  ...adminRoute,
  loader: adminLoader(() => listAdminCoupons()),
  component: Coupons,
});

type Row = Awaited<ReturnType<typeof listAdminCoupons>>["coupons"][number];
type Draft = {
  id?: string;
  code: string;
  type: "percent" | "fixed";
  value: number;
  active: boolean;
  maxUses?: number;
  oncePerCustomer?: boolean;
  expiresAt?: string;
};

const blank: Draft = { code: "", type: "percent", value: 10, active: true };

type Filter = "all" | "active" | "paused";

/**
 * What a customer would experience with this code today. Purely a reading of
 * the row: the server (evaluateCoupon) is still the only thing that decides
 * whether a code applies.
 */
function couponState(c: Row): { label: string; tone: Tone } {
  if (!c.active) return { label: "Paused", tone: "neutral" };
  if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) {
    return { label: "Expired", tone: "warning" };
  }
  if (c.maxUses && c.timesUsed >= c.maxUses) return { label: "Used up", tone: "warning" };
  return { label: "Active", tone: "success" };
}

function discountLabel(type: Draft["type"], value: number): string {
  return type === "percent" ? `${value}% off` : `$${value} off`;
}

function Coupons() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  // View-only filters for the list; nothing here is sent to the server.
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const loadWith = async (given?: Awaited<ReturnType<typeof listAdminCoupons>>) => {
    try {
      const res = (given ?? (await listAdminCoupons()));
      setRows(res.coupons);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load coupons.");
    }
  };
  const load = () => loadWith();

  usePreloaded(Route.useLoaderData(), loadWith);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      await saveCoupon({
        data: {
          id: draft.id,
          code: draft.code.trim(),
          type: draft.type,
          value: draft.value,
          active: draft.active,
          maxUses: draft.maxUses || undefined,
          oncePerCustomer: draft.oncePerCustomer ?? false,
          expiresAt: draft.expiresAt || undefined,
        },
      });
      setDraft(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const edit = (c: Row) =>
    setDraft({
      id: c.id,
      code: c.code,
      type: c.type,
      value: c.value,
      active: c.active,
      maxUses: c.maxUses,
      oncePerCustomer: c.oncePerCustomer,
      expiresAt: c.expiresAt?.slice(0, 10),
    });

  const del = async (c: Row) => {
    if (!confirm(`Delete ${c.code}?`)) return;
    await removeCoupon({ data: { id: c.id } });
    await load();
  };

  if (!rows && !error) return <Spinner label="Loading coupons…" />;

  const all = rows ?? [];
  const activeCount = all.filter((c) => c.active).length;
  const q = query.trim().toLowerCase();
  const shown = all.filter(
    (c) =>
      (filter === "all" || (filter === "active" ? c.active : !c.active)) &&
      (!q || c.code.toLowerCase().includes(q)),
  );

  const newButton = (
    <Button variant="primary" onClick={() => setDraft({ ...blank })}>
      <Plus className="h-4 w-4" /> New coupon
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Coupons"
        subtitle="Discount codes you can hand out. Customers enter them on the booking form's review step, and the discount is checked on the server."
        actions={newButton}
      />

      <AnimatePresence>
        {error && !draft && (
          <div className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </AnimatePresence>

      {!rows?.length ? (
        <EmptyState
          icon={Tag}
          title="No coupons yet"
          body="Create a code like SPRING20 and share it with customers."
          action={newButton}
        />
      ) : (
        <>
          {/* isolate: TabBar's pill sits at -z-10 and needs a stacking context above the sheet. */}
          <Toolbar className="isolate">
            <TabBar
              layoutId="coupons-filter"
              value={filter}
              onChange={setFilter}
              tabs={[
                { value: "all", label: "All", count: all.length },
                { value: "active", label: "Active", count: activeCount },
                { value: "paused", label: "Paused", count: all.length - activeCount },
              ]}
            />
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search codes…"
              className="w-full sm:ml-auto sm:w-64"
            />
          </Toolbar>

          <Section flush>
            {shown.length === 0 ? (
              <p className="px-6 py-12 text-center text-[13px] text-muted-foreground">
                No coupons match. Clear the search or pick another filter.
              </p>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <Th className="pl-6">Code</Th>
                        <Th>Discount</Th>
                        <Th>Used</Th>
                        <Th>Expires</Th>
                        <Th>Status</Th>
                        <Th className="pr-6 text-right">
                          <span className="sr-only">Actions</span>
                        </Th>
                      </tr>
                    </thead>
                    <tbody>
                      <AnimatePresence initial={false}>
                        {shown.map((c) => {
                          const state = couponState(c);
                          return (
                            <motion.tr
                              key={c.id}
                              layout
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              onClick={() => edit(c)}
                              className="cursor-pointer border-b border-[var(--line-1)] transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                            >
                              <td className="py-3 pl-6 pr-4 align-middle">
                                <div className="flex items-center gap-2">
                                  <CodeChip code={c.code} muted={!c.active} />
                                  {c.oncePerCustomer && (
                                    <span
                                      title="One use per customer"
                                      className="text-muted-foreground"
                                    >
                                      <Users className="h-3.5 w-3.5" />
                                      <span className="sr-only">One use per customer</span>
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 align-middle text-[13px] font-medium text-foreground">
                                {discountLabel(c.type, c.value)}
                              </td>
                              <td className="px-4 py-3 align-middle">
                                <Usage used={c.timesUsed} max={c.maxUses} />
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 align-middle text-[12.5px] text-muted-foreground">
                                {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : "Never"}
                              </td>
                              <td className="px-4 py-3 align-middle">
                                <Badge tone={state.tone}>{state.label}</Badge>
                              </td>
                              <td className="py-3 pl-4 pr-6 align-middle">
                                <RowActions
                                  code={c.code}
                                  onEdit={() => edit(c)}
                                  onDelete={() => del(c)}
                                />
                              </td>
                            </motion.tr>
                          );
                        })}
                      </AnimatePresence>
                    </tbody>
                  </table>
                </div>

                {/* Phone rows */}
                <ul className="md:hidden">
                  <AnimatePresence initial={false}>
                    {shown.map((c) => {
                      const state = couponState(c);
                      return (
                        <motion.li
                          key={c.id}
                          layout
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          onClick={() => edit(c)}
                          className="flex cursor-pointer items-start gap-3 border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <CodeChip code={c.code} muted={!c.active} />
                              <Badge tone={state.tone}>{state.label}</Badge>
                            </div>
                            <p className="mt-2 text-[13px] font-medium text-foreground">
                              {discountLabel(c.type, c.value)}
                            </p>
                            <p className="tnum mt-0.5 text-[12px] text-muted-foreground">
                              {c.timesUsed}
                              {c.maxUses ? ` of ${c.maxUses}` : ""} used ·{" "}
                              {c.expiresAt
                                ? `expires ${new Date(c.expiresAt).toLocaleDateString()}`
                                : "never expires"}
                              {c.oncePerCustomer && " · one per customer"}
                            </p>
                          </div>
                          <RowActions
                            code={c.code}
                            onEdit={() => edit(c)}
                            onDelete={() => del(c)}
                          />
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

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Edit coupon" : "New coupon"}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={save}>
              {draft?.id ? "Save changes" : "Create coupon"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            <AnimatePresence>{error && <ErrorNote>{error}</ErrorNote>}</AnimatePresence>

            {/* A live preview of the code as a customer would read it. */}
            <div className="flex items-center justify-between gap-3 rounded-[12px] border border-dashed border-[var(--line-3)] bg-[var(--fill-1)] px-4 py-3">
              <span className="min-w-0 truncate font-mono text-[15px] font-semibold tracking-[0.04em] text-foreground">
                {draft.code || "CODE"}
              </span>
              <span className="tnum shrink-0 text-[13px] font-semibold text-primary">
                {discountLabel(draft.type, draft.value || 0)}
              </span>
            </div>

            <Field label="Code" hint="Letters, numbers, - and _ only.">
              <input
                className={`${inputCls} font-mono`}
                value={draft.code}
                maxLength={24}
                onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
                placeholder="SPRING20"
              />
            </Field>

            <FieldRow>
              <Field label="Type">
                <Select
                  value={draft.type}
                  onChange={(e) =>
                    setDraft({ ...draft, type: e.target.value as "percent" | "fixed" })
                  }
                >
                  <option value="percent">Percent off</option>
                  <option value="fixed">Fixed $ off</option>
                </Select>
              </Field>
              <Field label={draft.type === "percent" ? "Percent (%)" : "Amount ($)"}>
                <input
                  className={inputCls}
                  type="number"
                  min={1}
                  max={draft.type === "percent" ? 100 : 10000}
                  value={draft.value}
                  onChange={(e) => setDraft({ ...draft, value: Number(e.target.value) })}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field label="Max uses" hint="Blank = unlimited.">
                <input
                  className={inputCls}
                  type="number"
                  min={1}
                  value={draft.maxUses ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maxUses: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </Field>
              <Field label="Expires" hint="Blank = never.">
                <input
                  className={inputCls}
                  type="date"
                  value={draft.expiresAt ?? ""}
                  onChange={(e) => setDraft({ ...draft, expiresAt: e.target.value || undefined })}
                />
              </Field>
            </FieldRow>

            <div className="divide-y divide-[var(--line-1)] rounded-[12px] border border-[var(--line-1)] bg-[var(--card)]">
              <div className="px-4 py-3.5">
                <Toggle
                  checked={draft.oncePerCustomer ?? false}
                  onChange={(v: boolean) => setDraft({ ...draft, oncePerCustomer: v })}
                  label="One use per customer"
                  hint="Matched on email address. Anyone who has already redeemed it is told so before they book, rather than finding out when the discount silently doesn't apply."
                />
              </div>
              <div className="px-4 py-3.5">
                <Toggle
                  checked={draft.active}
                  onChange={(v: boolean) => setDraft({ ...draft, active: v })}
                  label="Active"
                  hint="Turn off to pause the code without deleting it or its usage count."
                />
              </div>
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}

/** The code itself, set in mono on a quiet chip so it reads as something to type. */
function CodeChip({ code, muted }: { code: string; muted?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-[8px] bg-[var(--fill-2)] px-2 py-0.5 font-mono text-[12.5px] font-semibold tracking-[0.03em] ring-1 ring-inset ring-[var(--line-1)] ${
        muted ? "text-muted-foreground" : "text-foreground"
      }`}
    >
      {code}
    </span>
  );
}

/** "3 / 50" with a thin meter when there's a cap; just the count when not. */
function Usage({ used, max }: { used: number; max?: number }) {
  if (!max) {
    return (
      <span className="tnum text-[13px] text-foreground">
        {used} <span className="text-muted-foreground">· no limit</span>
      </span>
    );
  }
  return (
    <div className="w-28">
      <p className="tnum text-[12.5px] text-foreground">
        {used} <span className="text-muted-foreground">/ {max}</span>
      </p>
      <Meter value={used} max={max} tone={used >= max ? "warning" : "accent"} className="mt-1.5" />
    </div>
  );
}

function RowActions({
  code,
  onEdit,
  onDelete,
}: {
  code: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-end gap-0.5"
      onClick={(e) => e.stopPropagation()}
    >
      <IconButton label={`Edit ${code}`} size="sm" onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton
        label={`Delete ${code}`}
        size="sm"
        onClick={onDelete}
        className="hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}
