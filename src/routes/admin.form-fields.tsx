import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlignLeft,
  Calendar,
  Check,
  CheckSquare,
  FileInput,
  Hash,
  List,
  Pencil,
  Plus,
  Trash2,
  Type,
} from "lucide-react";

import {
  listAdminFormFields,
  removeFormField,
  saveFormField,
} from "@/lib/api/admin.functions";
import { EditorModal } from "@/components/admin/EditorModal";
import {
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

export const Route = createFileRoute("/admin/form-fields")({
  ...adminRoute,
  loader: adminLoader(() => listAdminFormFields()),
  component: FormFields,
});

type Data = Awaited<ReturnType<typeof listAdminFormFields>>;
type FieldDef = Data["fields"][number];

const TYPES: { value: FieldDef["type"]; label: string; hint: string }[] = [
  { value: "text", label: "Short text", hint: "One line" },
  { value: "textarea", label: "Long text", hint: "Multi-line" },
  { value: "select", label: "Dropdown", hint: "Pick one option" },
  { value: "checkbox", label: "Yes / no", hint: "A single tickbox" },
  { value: "number", label: "Number", hint: "Numeric only" },
  { value: "date", label: "Date", hint: "Date picker" },
];

const blank = (sortOrder: number): FieldDef => ({
  id: "",
  label: "",
  type: "text",
  required: false,
  placeholder: "",
  helpText: "",
  options: [],
  onlyForServices: [],
  active: true,
  sortOrder,
});

function FormFields() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<FieldDef | null>(null);
  // The dialog fades out after `draft` is cleared; rendering the last draft
  // until then stops its contents vanishing mid-fade. Display only.
  const lastDraft = useRef<FieldDef | null>(null);
  if (draft) lastDraft.current = draft;
  const [busy, setBusy] = useState(false);

  const loadWith = async (given?: Awaited<ReturnType<typeof listAdminFormFields>>) => {
    try {
      setData((given ?? (await listAdminFormFields())));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load.");
    }
  };
  const load = () => loadWith();

  usePreloaded(Route.useLoaderData(), loadWith);

  const flash = (m: string) => {
    setOk(m);
    setTimeout(() => setOk(null), 3500);
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      await saveFormField({
        data: {
          id: draft.id || undefined,
          label: draft.label.trim(),
          type: draft.type,
          required: draft.required,
          placeholder: draft.placeholder?.trim() || undefined,
          helpText: draft.helpText?.trim() || undefined,
          options: draft.options.filter((o) => o.trim()),
          onlyForServices: draft.onlyForServices,
          active: draft.active,
          sortOrder: draft.sortOrder,
        },
      });
      setDraft(null);
      flash("Saved. The booking form is updated.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (f: FieldDef) => {
    try {
      await saveFormField({ data: { ...f, id: f.id, active: !f.active } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update.");
    }
  };

  if (!data && !error) return <Spinner label="Loading form fields…" />;
  if (!data) return <ErrorNote>{error}</ErrorNote>;

  const shown = data.fields.filter((f) => f.active).length;
  const editing = draft ?? lastDraft.current;
  const packagesFor = (f: FieldDef) =>
    f.onlyForServices.map((id) => data.services.find((s) => s.id === id)?.title ?? id).join(", ");

  return (
    <>
      <PageHeader
        title="Form fields"
        subtitle="Extra questions on the booking form. Answers are saved on the booking and can be included in emails and calendar events."
        actions={
          <Button variant="primary" onClick={() => setDraft(blank(data.fields.length))}>
            <Plus className="h-3.5 w-3.5" /> Add field
          </Button>
        }
      />

      <AnimatePresence>
        {error && !draft && (
          <div className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
        {ok && (
          <div className="mb-4">
            <SuccessNote>{ok}</SuccessNote>
          </div>
        )}
      </AnimatePresence>

      {data.fields.length === 0 ? (
        <EmptyState
          icon={FileInput}
          title="No custom fields"
          body="The booking form already collects name, contact, vehicle and notes. Add a field here for anything else you need to ask."
          action={
            <Button variant="primary" onClick={() => setDraft(blank(0))}>
              <Plus className="h-3.5 w-3.5" /> Add your first field
            </Button>
          }
        />
      ) : (
        <Section
          flush
          title="Booking form questions"
          description="Asked after the standard name, contact, vehicle and notes, in this order."
          actions={
            <span className="tnum text-[12px] text-muted-foreground">
              {shown} shown · {data.fields.length - shown} hidden
            </span>
          }
        >
          {/* Column labels, desktop only. On a phone the same facts sit as
              chips under each question. */}
          <div
            className={`hidden ${ROW_COLS} border-b border-[var(--line-1)] bg-[var(--fill-1)] px-6 py-2.5 text-[12px] font-medium text-muted-foreground md:grid`}
          >
            <span className="w-8" />
            <span>Question</span>
            <span>Type</span>
            <span>Required</span>
            <span className="text-right">Visibility</span>
          </div>

          <AnimatePresence initial={false}>
            {data.fields.map((f) => {
              const type = TYPES.find((t) => t.value === f.type);
              const Icon = TYPE_ICON[f.type] ?? Type;
              const dim = f.active ? "" : "opacity-55";
              return (
                <motion.div
                  key={f.id}
                  layout="position"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.99 }}
                  transition={{ duration: 0.2 }}
                  className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 border-b border-[var(--line-1)] px-5 py-3.5 transition-colors last:border-0 hover:bg-[var(--fill-1)] sm:px-6 md:items-center ${ROW_COLS}`}
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)] ${dim}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>

                  <div className={`min-w-0 ${dim}`}>
                    <p className="truncate text-[13.5px] font-semibold text-foreground">{f.label}</p>
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      {f.onlyForServices.length > 0 ? `Only for ${packagesFor(f)}` : "Every booking"}
                      {f.type === "select" && f.options.length > 0 && ` · ${f.options.join(", ")}`}
                    </p>
                    {/* Phone: type and required as chips. */}
                    <div className="mt-2 flex flex-wrap gap-1.5 md:hidden">
                      <Badge>{type?.label}</Badge>
                      {f.required && <Badge tone="warning">Required</Badge>}
                    </div>
                  </div>

                  <span className={`hidden text-[12.5px] text-foreground md:block ${dim}`}>
                    {type?.label}
                  </span>
                  <span className={`hidden md:block ${dim}`}>
                    {f.required ? (
                      <Badge tone="warning">Required</Badge>
                    ) : (
                      <span className="text-[12.5px] text-muted-foreground">Optional</span>
                    )}
                  </span>

                  {/* Phone: actions drop under the question, lined up with it. */}
                  <div className="col-start-2 mt-2.5 flex items-center gap-1 md:col-start-auto md:mt-0 md:justify-end">
                    <ToggleChip
                      on={f.active}
                      labels={["Shown", "Hidden"]}
                      onChange={() => toggle(f)}
                    />
                    <IconButton label={`Edit "${f.label}"`} onClick={() => setDraft(f)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton
                      label={`Delete "${f.label}"`}
                      className="hover:text-destructive"
                      onClick={async () => {
                        if (!confirm(`Delete "${f.label}"? Past answers stay on their bookings.`))
                          return;
                        await removeFormField({ data: { id: f.id } });
                        await load();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </Section>
      )}

      <EditorModal
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        width="lg"
        title={editing?.id ? "Edit field" : "New field"}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!draft?.label.trim()}
              onClick={save}
            >
              Save field
            </Button>
          </>
        }
      >
        {editing && (
          <>
            {/* A failed save keeps the dialog open, so say why in here. */}
            {error && <ErrorNote>{error}</ErrorNote>}

            <Field label="Question / label">
              <input
                className={inputCls}
                value={editing.label}
                maxLength={80}
                placeholder="e.g. Is there a gate code?"
                onChange={(e) => setDraft({ ...editing, label: e.target.value })}
              />
            </Field>

            <FieldGroup label="Field type">
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {TYPES.map((t) => {
                  const Icon = TYPE_ICON[t.value] ?? Type;
                  const on = editing.type === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setDraft({ ...editing, type: t.value })}
                      className={`flex items-start gap-2.5 rounded-[10px] px-3 py-2.5 text-left ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                        on
                          ? "bg-primary/10 ring-primary/40"
                          : "bg-[var(--card)] ring-[var(--line-2)] hover:bg-[var(--fill-1)] hover:ring-[var(--line-3)]"
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${on ? "text-primary" : "text-muted-foreground"}`}
                      />
                      <span className="min-w-0">
                        <span className="block text-[12.5px] font-medium text-foreground">
                          {t.label}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">{t.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </FieldGroup>

            {editing.type === "select" && (
              <Field label="Options" hint="One per line.">
                <textarea
                  className={`${inputCls} min-h-[90px] resize-y`}
                  value={editing.options.join("\n")}
                  placeholder={"Small\nMedium\nLarge"}
                  onChange={(e) => setDraft({ ...editing, options: e.target.value.split("\n") })}
                />
              </Field>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={editing.type === "checkbox" ? "Tickbox text" : "Placeholder"}>
                <input
                  className={inputCls}
                  value={editing.placeholder ?? ""}
                  maxLength={120}
                  onChange={(e) => setDraft({ ...editing, placeholder: e.target.value })}
                />
              </Field>
              <Field label="Help text" hint="Small note under the field.">
                <input
                  className={inputCls}
                  value={editing.helpText ?? ""}
                  maxLength={200}
                  onChange={(e) => setDraft({ ...editing, helpText: e.target.value })}
                />
              </Field>
            </div>

            <FieldGroup
              label="Show only for certain packages"
              hint="Leave all unticked to ask on every booking."
            >
              <div className="flex flex-wrap gap-1.5">
                {data.services.map((s) => {
                  const on = editing.onlyForServices.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setDraft({
                          ...editing,
                          onlyForServices: on
                            ? editing.onlyForServices.filter((x) => x !== s.id)
                            : [...editing.onlyForServices, s.id],
                        })
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                        on
                          ? "bg-primary/10 text-foreground ring-primary/40"
                          : "bg-[var(--card)] text-muted-foreground ring-[var(--line-2)] hover:text-foreground hover:ring-[var(--line-3)]"
                      }`}
                    >
                      {on && <Check className="h-3.5 w-3.5 text-primary" />}
                      {s.title}
                    </button>
                  );
                })}
              </div>
            </FieldGroup>

            <div className="space-y-4 rounded-[10px] bg-[var(--card)] shadow-[var(--shadow-card)] p-4">
              <Toggle
                checked={editing.required}
                onChange={(v) => setDraft({ ...editing, required: v })}
                label="Required"
                hint="Customers have to answer it to book."
              />
              <Toggle
                checked={editing.active}
                onChange={(v) => setDraft({ ...editing, active: v })}
                label="Show on the booking form"
                hint="Switch off to hide it without deleting it."
              />
            </div>
          </>
        )}
      </EditorModal>
    </>
  );
}

/** Desktop columns for a field row: icon, question, type, required, actions. */
const ROW_COLS = "md:grid-cols-[auto_minmax(0,1fr)_120px_96px_auto]";

const TYPE_ICON: Record<FieldDef["type"], React.ComponentType<{ className?: string }>> = {
  text: Type,
  textarea: AlignLeft,
  select: List,
  checkbox: CheckSquare,
  number: Hash,
  date: Calendar,
};

/**
 * Label + hint around a group of buttons. Field wraps its children in a
 * <label>, which forwards clicks on the label text to the first button inside
 * — so tapping "Field type" would quietly pick Short text. A plain group
 * avoids that.
 */
function FieldGroup({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 text-[12.5px] font-medium text-foreground/85">{label}</p>
      {children}
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
