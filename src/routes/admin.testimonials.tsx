import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ChevronUp, HelpCircle, MessageSquareQuote, Plus, Star, Trash2 } from "lucide-react";

import {
  listAdminFaqs,
  listAdminTestimonials,
  removeFaq,
  removeTestimonial,
  saveFaq,
  saveTestimonial,
} from "@/lib/api/content.functions";
import { EditorModal, FieldRow } from "@/components/admin/EditorModal";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  PageHeader,
  Section,
  Spinner,
  SuccessNote,
  Toggle,
  ToggleChip,
  inputCls,
} from "@/components/admin/ui";
import { adminLoader, adminRoute, usePreloaded } from "@/components/admin/preload";

export const Route = createFileRoute("/admin/testimonials")({
  ...adminRoute,
  loader: adminLoader(() => listAdminTestimonials()),
  component: Testimonials,
});

type Data = Awaited<ReturnType<typeof listAdminTestimonials>>;
type Item = Data["testimonials"][number];

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `t-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const blank = (sortOrder: number): Item => ({
  id: uid(),
  name: "",
  vehicle: "",
  rating: 5,
  text: "",
  active: true,
  sortOrder,
  createdAt: new Date().toISOString(),
});

// ------------------------------------------------------------------------
// Local pieces. Both lists share the same row furniture, so it lives here
// once rather than being copied into each list.
// ------------------------------------------------------------------------

/**
 * Up/down arrows that set the homepage order. Buttons rather than drag and
 * drop on purpose: they work the same with a thumb on a phone, a mouse, or
 * the keyboard.
 */
function ReorderButtons({
  name,
  first,
  last,
  onMove,
}: {
  name: string;
  first: boolean;
  last: boolean;
  onMove: (dir: -1 | 1) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <IconButton size="sm" label={`Move ${name} up`} disabled={first} onClick={() => onMove(-1)}>
        <ChevronUp className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton size="sm" label={`Move ${name} down`} disabled={last} onClick={() => onMove(1)}>
        <ChevronDown className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

/**
 * One row in a reorderable list.
 *
 * Phones: arrows on the left, the text beside them, and the live/hidden chip
 * and delete on a line of their own underneath, so the text keeps most of
 * the width. From `sm`: one line, controls on the right.
 *
 * Rows don't stagger in on load; the presence around the list starts with
 * `initial={false}`, so only a row you add, remove or move animates.
 */
function ContentRow({
  muted,
  reorder,
  lead,
  actions,
  children,
}: {
  muted: boolean;
  reorder: ReactNode;
  lead: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.99 }}
      transition={{ type: "spring", stiffness: 520, damping: 42 }}
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 px-3 py-3 transition-colors hover:bg-[var(--fill-1)] sm:grid-cols-[auto_auto_minmax(0,1fr)_auto] sm:items-start sm:px-5 sm:py-3.5"
    >
      <div className="row-span-2 sm:row-span-1">{reorder}</div>
      <div className={`hidden pt-1 sm:block ${muted ? "opacity-55" : ""}`}>{lead}</div>
      <div className={`min-w-0 ${muted ? "opacity-55" : ""}`}>{children}</div>
      <div className="col-start-2 flex items-center gap-1 sm:col-start-auto sm:pt-1">{actions}</div>
    </motion.li>
  );
}

/** Live/hidden chip plus delete, the same on both lists. */
function RowActions({
  active,
  onToggle,
  deleteLabel,
  onDelete,
}: {
  active: boolean;
  onToggle: (next: boolean) => void;
  deleteLabel: string;
  onDelete: () => void;
}) {
  return (
    <>
      <ToggleChip on={active} labels={["Live", "Hidden"]} onChange={onToggle} />
      {/* Always visible: a delete that only appears on hover can't be
          reached on a phone. Muted until pointed at. */}
      <IconButton
        size="sm"
        label={deleteLabel}
        onClick={onDelete}
        className="hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </>
  );
}

function Stars({ rating, className = "h-3 w-3" }: { rating: number; className?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${className} ${n <= rating ? "fill-primary text-primary" : "text-[var(--line-3)]"}`}
        />
      ))}
    </span>
  );
}

/** "12 / 1000" under a textarea, amber when close to the limit. */
function Count({ n, max }: { n: number; max: number }) {
  return (
    <span
      className={`tnum mt-1 block text-right text-[11px] ${
        n > max * 0.9 ? "text-[var(--warning)]" : "text-muted-foreground"
      }`}
    >
      {n} / {max}
    </span>
  );
}

/** "5 live · 1 hidden" for a Section's header. */
function LiveCount({ live, total }: { live: number; total: number }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone="success">{live} live</Badge>
      {total !== live && <Badge tone="neutral">{total - live} hidden</Badge>}
    </div>
  );
}

// ============================== Reviews =================================

function Testimonials() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<Item | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadWith = useCallback(async (given?: Awaited<ReturnType<typeof listAdminTestimonials>>) => {
    try {
      setData((given ?? (await listAdminTestimonials())));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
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
    if (!draft.name.trim()) return setError("Whose review is it?");
    if (!draft.text.trim()) return setError("The review needs some text.");
    setSaving(true);
    setError(null);
    try {
      await saveTestimonial({
        data: {
          id: draft.id,
          name: draft.name.trim(),
          vehicle: draft.vehicle.trim(),
          rating: draft.rating,
          text: draft.text.trim(),
          active: draft.active,
          sortOrder: draft.sortOrder,
        },
      });
      setDraft(null);
      flash(isNew ? "Review added." : "Saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setSaving(false);
    }
  };

  const del = async (t: Item) => {
    if (!confirm(`Delete the review from ${t.name}? It comes off the homepage immediately.`)) return;
    try {
      await removeTestimonial({ data: { id: t.id } });
      flash("Deleted.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete it.");
    }
  };

  /** Swap sortOrder with the neighbour so the homepage order can be set. */
  const move = async (t: Item, dir: -1 | 1) => {
    if (!data) return;
    const list = [...data.testimonials];
    const i = list.findIndex((x) => x.id === t.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    try {
      await Promise.all([
        saveTestimonial({ data: { ...list[i], sortOrder: j } }),
        saveTestimonial({ data: { ...list[j], sortOrder: i } }),
      ]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reorder.");
    }
  };

  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Spinner label="Loading reviews…" />;

  const live = data.testimonials.filter((t) => t.active).length;
  const openNew = () => {
    setDraft(blank(data.testimonials.length));
    setIsNew(true);
  };

  return (
    <>
      <PageHeader
        title="Reviews & FAQ"
        subtitle="The reviews and the FAQ your customers read. Add, edit, reorder or hide any of them — the design doesn't change, only the words."
      />

      {/* Notes for both lists land here, above everything. The wrapper takes
          no space unless one is showing. */}
      <div className="space-y-2 [&:not(:empty)]:mb-4">
        <AnimatePresence>{ok && <SuccessNote>{ok}</SuccessNote>}</AnimatePresence>
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>

      <Section
        flush
        title="Reviews"
        description="They appear on the homepage in the order below. Click one to edit it."
        actions={
          <>
            {data.testimonials.length > 0 && (
              <LiveCount live={live} total={data.testimonials.length} />
            )}
            <Button variant="primary" size="sm" onClick={openNew}>
              <Plus className="h-3.5 w-3.5" /> Add review
            </Button>
          </>
        }
      >
        {data.testimonials.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={MessageSquareQuote}
              title="No reviews yet"
              body="Add what customers have told you. Real names and the car they drive make these far more convincing."
              action={
                <Button
                  variant="primary"
                  onClick={() => {
                    setDraft(blank(0));
                    setIsNew(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add review
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line-1)]">
            <AnimatePresence initial={false}>
              {data.testimonials.map((t, i) => (
                <ContentRow
                  key={t.id}
                  muted={!t.active}
                  reorder={
                    <ReorderButtons
                      name={t.name}
                      first={i === 0}
                      last={i === data.testimonials.length - 1}
                      onMove={(dir) => move(t, dir)}
                    />
                  }
                  lead={<Avatar name={t.name} />}
                  actions={
                    <RowActions
                      active={t.active}
                      onToggle={async (next) => {
                        await saveTestimonial({ data: { ...t, active: next } });
                        await load();
                      }}
                      deleteLabel={`Delete review from ${t.name}`}
                      onDelete={() => del(t)}
                    />
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(t);
                      setIsNew(false);
                    }}
                    className="block w-full rounded-[10px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[13.5px] font-semibold text-foreground">{t.name}</span>
                      {t.vehicle && (
                        <span className="text-[12px] text-muted-foreground">{t.vehicle}</span>
                      )}
                    </span>
                    <span className="mt-1 block">
                      <Stars rating={t.rating} />
                    </span>
                    <span className="mt-1.5 line-clamp-2 block text-[12.5px] leading-relaxed text-muted-foreground">
                      {t.text}
                    </span>
                  </button>
                </ContentRow>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Section>

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={isNew ? "Add a review" : `Edit ${draft?.name}'s review`}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={save}>
              {isNew ? "Add review" : "Save changes"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            {/* Validation messages are set on the page, which sits behind
                this dialog; repeat them here so they're actually seen. */}
            {error && <ErrorNote>{error}</ErrorNote>}

            <FieldRow>
              <Field label="Name" hint="First name and last initial reads well.">
                <input
                  className={inputCls}
                  value={draft.name}
                  maxLength={80}
                  placeholder="Marcus T."
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </Field>
              <Field label="Vehicle" hint="Optional">
                <input
                  className={inputCls}
                  value={draft.vehicle}
                  maxLength={80}
                  placeholder="BMW M4 Competition"
                  onChange={(e) => setDraft({ ...draft, vehicle: e.target.value })}
                />
              </Field>
            </FieldRow>

            <div>
              <p className="mb-1.5 text-[12.5px] font-medium text-foreground/85">Rating</p>
              <div className="flex items-center gap-3 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] px-3 py-2">
                <div className="flex gap-0.5" role="radiogroup" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={n === draft.rating}
                      aria-label={`${n} star${n === 1 ? "" : "s"}`}
                      onClick={() => setDraft({ ...draft, rating: n })}
                      className="rounded-full p-1 transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <Star
                        className={`h-5 w-5 transition-colors ${
                          n <= draft.rating
                            ? "fill-primary text-primary"
                            : "text-[var(--line-3)] hover:text-muted-foreground"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <span className="tnum text-[12px] text-muted-foreground">{draft.rating} of 5</span>
              </div>
            </div>

            <Field label="What they said">
              <textarea
                className={`${inputCls} min-h-[120px] resize-y`}
                value={draft.text}
                maxLength={1000}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
              <Count n={draft.text.length} max={1000} />
            </Field>

            <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-3.5">
              <Toggle
                checked={draft.active}
                onChange={(next) => setDraft({ ...draft, active: next })}
                label="Show on the site"
                hint="Hidden reviews are kept but don't appear on the homepage."
              />
            </div>
          </>
        )}
      </EditorModal>

      <FaqSection onError={setError} onOk={flash} error={error} />
    </>
  );
}

// ============================== FAQ =====================================

type FaqItem = Awaited<ReturnType<typeof listAdminFaqs>>["faqs"][number];

const blankFaq = (sortOrder: number): FaqItem => ({
  id: uid(),
  question: "",
  answer: "",
  active: true,
  sortOrder,
  createdAt: new Date().toISOString(),
});

function FaqSection({
  onError,
  onOk,
  error,
}: {
  onError: (m: string) => void;
  onOk: (m: string) => void;
  /** The page's current error, repeated inside the dialog so it's seen. */
  error?: string | null;
}) {
  const [faqs, setFaqs] = useState<FaqItem[] | null>(null);
  const [draft, setDraft] = useState<FaqItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setFaqs((await listAdminFaqs()).faqs);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't load the FAQ.");
    }
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!draft) return;
    if (!draft.question.trim() || !draft.answer.trim()) {
      return onError("A question and an answer are both needed.");
    }
    setSaving(true);
    try {
      await saveFaq({
        data: {
          id: draft.id,
          question: draft.question.trim(),
          answer: draft.answer.trim(),
          active: draft.active,
          sortOrder: draft.sortOrder,
        },
      });
      setDraft(null);
      onOk(isNew ? "Question added." : "Saved.");
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setSaving(false);
    }
  };

  const del = async (f: FaqItem) => {
    if (!confirm(`Delete "${f.question}"? It comes off the homepage immediately.`)) return;
    try {
      await removeFaq({ data: { id: f.id } });
      onOk("Deleted.");
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't delete it.");
    }
  };

  /** Swap sortOrder with the neighbour so the homepage order can be set. */
  const move = async (f: FaqItem, dir: -1 | 1) => {
    if (!faqs) return;
    const i = faqs.findIndex((x) => x.id === f.id);
    const j = i + dir;
    if (j < 0 || j >= faqs.length) return;
    try {
      await Promise.all([
        saveFaq({ data: { ...faqs[i], sortOrder: j } }),
        saveFaq({ data: { ...faqs[j], sortOrder: i } }),
      ]);
      await load();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't reorder.");
    }
  };

  const live = faqs?.filter((f) => f.active).length ?? 0;

  return (
    <>
      <Section
        flush
        className="mt-4"
        title="FAQ"
        description="The questions on your homepage, numbered in the order they appear. Same design, your words."
        actions={
          <>
            {faqs && faqs.length > 0 && <LiveCount live={live} total={faqs.length} />}
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setDraft(blankFaq(faqs?.length ?? 0));
                setIsNew(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add question
            </Button>
          </>
        }
      >
        {!faqs ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground sm:px-6">Loading…</p>
        ) : faqs.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={HelpCircle}
              title="No questions yet"
              body="Answer what customers actually ask you and it saves you repeating yourself."
              action={
                <Button
                  variant="primary"
                  onClick={() => {
                    setDraft(blankFaq(0));
                    setIsNew(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add question
                </Button>
              }
            />
          </div>
        ) : (
          <ol className="divide-y divide-[var(--line-1)]">
            <AnimatePresence initial={false}>
              {faqs.map((f, i) => (
                <ContentRow
                  key={f.id}
                  muted={!f.active}
                  reorder={
                    <ReorderButtons
                      name={`"${f.question}"`}
                      first={i === 0}
                      last={i === faqs.length - 1}
                      onMove={(dir) => move(f, dir)}
                    />
                  }
                  lead={
                    <span className="tnum flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fill-2)] text-[12px] font-semibold text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
                      {i + 1}
                    </span>
                  }
                  actions={
                    <RowActions
                      active={f.active}
                      onToggle={async (next) => {
                        await saveFaq({ data: { ...f, active: next } });
                        await load();
                      }}
                      deleteLabel={`Delete "${f.question}"`}
                      onDelete={() => del(f)}
                    />
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(f);
                      setIsNew(false);
                    }}
                    className="block w-full rounded-[10px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    <span className="block text-[13.5px] font-semibold leading-snug text-foreground">
                      {/* The number column is hidden on phones, so the
                          position rides along with the question there. */}
                      <span className="tnum mr-1.5 text-muted-foreground sm:hidden">{i + 1}.</span>
                      {f.question}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-[12.5px] leading-relaxed text-muted-foreground">
                      {f.answer}
                    </span>
                  </button>
                </ContentRow>
              ))}
            </AnimatePresence>
          </ol>
        )}
      </Section>

      <EditorModal
        open={!!draft}
        onClose={() => setDraft(null)}
        title={isNew ? "Add a question" : "Edit question"}
        width="lg"
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={save}>
              {isNew ? "Add question" : "Save changes"}
            </Button>
          </>
        }
      >
        {draft && (
          <>
            {error && <ErrorNote>{error}</ErrorNote>}

            <Field label="Question" hint="Word it the way a customer would ask it.">
              <input
                className={inputCls}
                value={draft.question}
                maxLength={200}
                placeholder="How long does a full detail take?"
                onChange={(e) => setDraft({ ...draft, question: e.target.value })}
              />
            </Field>
            <Field label="Answer">
              <textarea
                className={`${inputCls} min-h-[130px] resize-y`}
                value={draft.answer}
                maxLength={2000}
                onChange={(e) => setDraft({ ...draft, answer: e.target.value })}
              />
              <Count n={draft.answer.length} max={2000} />
            </Field>

            {/* How the open question reads on the homepage, so a long answer
                is caught here rather than on the live site. */}
            {(draft.question.trim() || draft.answer.trim()) && (
              <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-3.5">
                <p className="mb-2 text-[12px] font-medium text-muted-foreground">Preview</p>
                <div className="rounded-[10px] bg-[var(--card)] px-4 py-3 shadow-[var(--edge-light)] ring-1 ring-inset ring-[var(--line-1)]">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[13.5px] font-semibold text-foreground">
                      {draft.question || "Your question"}
                    </p>
                    <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-[12.5px] leading-relaxed text-muted-foreground">
                    {draft.answer || "Your answer"}
                  </p>
                </div>
              </div>
            )}

            <div className="rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-3.5">
              <Toggle
                checked={draft.active}
                onChange={(next) => setDraft({ ...draft, active: next })}
                label="Show on the site"
                hint="Hidden questions are kept but don't appear on the homepage."
              />
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}
