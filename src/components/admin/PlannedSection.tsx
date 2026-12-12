import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Construction } from "lucide-react";

import { Badge, PageHeader, Section } from "./ui";

// Deliberately not fake UI. These sections exist in the nav because the
// owner asked for the full layout, but nothing backs them yet — so they say
// so plainly and point at the feature that does the job today.

export function PlannedSection({
  title,
  subtitle,
  what,
  insteadLabel,
  insteadTo,
}: {
  title: string;
  subtitle: string;
  what: string[];
  insteadLabel?: string;
  insteadTo?: string;
}) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />

      <Section
        title={
          <span className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-2)] text-muted-foreground ring-1 ring-inset ring-[var(--line-1)]">
              <Construction className="h-3.5 w-3.5" />
            </span>
            Not built yet
          </span>
        }
        actions={<Badge tone="warning">Planned</Badge>}
        footer={
          insteadLabel && insteadTo ? (
            <>
              <p className="mr-auto text-[12px] text-muted-foreground">
                Until then, this does the job:
              </p>
              <Link
                to={insteadTo}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--inverse)] px-4 text-[13px] font-medium text-[var(--inverse-foreground)] shadow-[inset_0_1px_0_oklch(1_0_0/0.22),0_1px_2px_oklch(0_0_0/0.25)] transition-opacity hover:opacity-90"
              >
                {insteadLabel} <ArrowUpRight className="h-4 w-4" />
              </Link>
            </>
          ) : undefined
        }
      >
        <p className="max-w-xl text-[13px] leading-relaxed text-muted-foreground">
          This section is in the layout so the shape of the admin is settled, but there's no data
          behind it yet. Here's what it would do:
        </p>

        <ul className="mt-4 overflow-hidden rounded-[12px] ring-1 ring-inset ring-[var(--line-1)]">
          {what.map((item) => (
            <li
              key={item}
              className="flex items-start gap-3 border-b border-[var(--line-1)] bg-[var(--card)] px-4 py-3 text-[13px] leading-relaxed text-foreground last:border-0"
            >
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
              {item}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
