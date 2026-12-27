import Link from 'next/link';
import { Markdown, MarkdownInline } from '@/components/careers/markdown';
import { longDate, mailtoHref } from '@/lib/careers/careers';
import { plainText } from '@/lib/careers/markdown';
import type { CareerRole, CareerSection } from '@/lib/careers/roles';
import { SiteToc } from './site-toc';

const CLOSED = 'Applications for this role have closed.';

function Apply({ role, onBlock }: { role: CareerRole; onBlock?: boolean }) {
  return (
    <div className="st-apply">
      <a
        className={onBlock ? 'pill pill-white' : 'pill pill-purple'}
        href={mailtoHref(role)}
      >
        Apply by email
      </a>
      <p>
        Or write to <span className="role-email">{role.applyEmail}</span>
      </p>
    </div>
  );
}

/** "How to apply" with the button after its numbered steps, or only that it has closed. */
function HowToApply({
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
      <Apply role={role} />
      <Markdown blocks={section.blocks.slice(split)} />
    </>
  );
}

/** One role in the home page's look: its facts on a black block, then the owner's own words. */
export function SiteRole({ role, open }: { role: CareerRole; open: boolean }) {
  const facts: [string, string][] = [
    ['Team', role.team],
    ['Reports to', role.reportsTo],
    ['Employment type', role.employmentType],
    ['Location', role.location],
    ['Interviews begin', longDate(role.interviewsBegin)],
  ];
  return (
    <div className="wrap" id="top">
      <Link className="st-back" href="/careers">
        ← All open roles
      </Link>
      <header className="st-role">
        <h1 className="st-h1">{role.title}</h1>
        <dl className="role-meta">
          {facts.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {open ? (
          <Apply role={role} onBlock />
        ) : (
          <p className="st-closed">{CLOSED}</p>
        )}
      </header>
      <div className="st-doc">
        <SiteToc
          items={[
            { id: 'role-about', label: 'About TipMe and the role' },
            ...role.sections.map((section) => ({
              id: section.id,
              label: plainText(section.title),
            })),
          ]}
        />
        <div className="st-prose">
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
                <HowToApply section={section} role={role} open={open} />
              ) : (
                <Markdown blocks={section.blocks} />
              )}
              {role.signOff && i === role.sections.length - 1 ? (
                <p className="st-sign">
                  <MarkdownInline nodes={role.signOff} />
                </p>
              ) : null}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
