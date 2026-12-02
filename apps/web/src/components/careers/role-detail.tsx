import Link from 'next/link';
import { ActionLink, Surface } from '@tipme/ui';
import { Markdown, MarkdownInline } from '@/components/careers/markdown';
import { longDate, mailtoHref } from '@/lib/careers/careers';
import type { CareerRole, CareerSection } from '@/lib/careers/roles';

const CLOSED = 'Applications for this role have closed.';

function ApplyAction({ role }: { role: CareerRole }) {
  return (
    <div className="role-apply">
      <ActionLink variant="primary" href={mailtoHref(role)}>
        Apply by email
      </ActionLink>
      <p className="role-apply__address">
        Or write to <span className="role-email">{role.applyEmail}</span>
      </p>
    </div>
  );
}

/**
 * The "How to apply" section's text with the Apply button after its numbered steps (or at its end
 * when it has none), as the page has always shown it; once the role closes, only a line saying so.
 */
function ApplySection({
  section,
  role,
  open,
}: {
  section: CareerSection;
  role: CareerRole;
  open: boolean;
}) {
  if (!open) return <p>{CLOSED}</p>;
  const steps = section.blocks.findIndex((b) => b.type === 'list' && b.ordered);
  const split = steps === -1 ? section.blocks.length : steps + 1;
  return (
    <>
      <Markdown blocks={section.blocks.slice(0, split)} />
      <ApplyAction role={role} />
      <Markdown blocks={section.blocks.slice(split)} />
    </>
  );
}

/**
 * One role, in the owner's words from its Markdown file (content/careers). `open` is false once its
 * closing date has passed: the words stay but the way to apply goes. Applications are plain email, so nothing about a candidate is stored.
 */
export function RoleDetail({
  role,
  open,
}: {
  role: CareerRole;
  open: boolean;
}) {
  const meta: [string, string][] = [
    ['Team', role.team],
    ['Reports to', role.reportsTo],
    ['Employment type', role.employmentType],
    ['Location', role.location],
    ['Interviews begin', longDate(role.interviewsBegin)],
  ];
  return (
    <Surface material="paper" className="role-column">
      <Link className="text-link careers-back" href="/careers">
        All open roles
      </Link>
      <header className="role-head">
        <p className="eyebrow">Role</p>
        <h1>{role.title}</h1>
        <dl className="role-meta">
          {meta.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {open ? (
          <ApplyAction role={role} />
        ) : (
          <p className="role-closed">{CLOSED}</p>
        )}
      </header>
      <section aria-labelledby="role-about">
        <h2 id="role-about">About TipMe and the role</h2>
        <Markdown blocks={role.summary} />
      </section>
      {role.sections.map((section, i) => (
        <section key={section.id} aria-labelledby={section.id}>
          <h2 id={section.id}>
            <MarkdownInline nodes={section.title} />
          </h2>
          {section.apply ? (
            <ApplySection section={section} role={role} open={open} />
          ) : (
            <Markdown blocks={section.blocks} />
          )}
          {role.signOff && i === role.sections.length - 1 ? (
            <p className="role-sign">
              <MarkdownInline nodes={role.signOff} />
            </p>
          ) : null}
        </section>
      ))}
    </Surface>
  );
}
