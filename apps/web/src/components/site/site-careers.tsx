import Link from 'next/link';
import type { CSSProperties } from 'react';
import { closedWords, interviewsFact } from '@/lib/careers/careers';
import type { CareerRole } from '@/lib/careers/roles';

function Rows({
  roles,
  label,
}: {
  roles: readonly CareerRole[];
  label: string;
}) {
  return (
    <ul className="st-roles" aria-label={label}>
      {roles.map((role, i) => (
        <li
          key={role.slug}
          className="rv"
          style={{ '--d': `${i * 0.08}s` } as CSSProperties}
        >
          <Link href={`/careers/${role.slug}`}>
            <div className="st-roles__what">
              <h2>{role.title}</h2>
              <span>
                {[role.team, role.location, role.employmentType].join(' · ')}
              </span>
              <span>
                {role.filled
                  ? closedWords(role)
                  : interviewsFact(role).join(' ')}
              </span>
            </div>
            <span className="st-roles__go" aria-hidden="true">
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The open roles, one wide row each: the whole row opens the role. Then the roles already filled. */
export function SiteCareers({
  roles,
  filled = [],
}: {
  roles: readonly CareerRole[];
  filled?: readonly CareerRole[];
}) {
  return (
    <div className="wrap" id="top">
      <header className="st-head st-head--big">
        <h1 className="st-h1 st-h1--big">Work with us at TipMe</h1>
        <p className="lede st-lede">
          We are building the future of how people say thank you, support what
          they believe in and get recognised for it.
        </p>
      </header>
      {roles.length === 0 ? (
        <p
          className={`st-none${filled.length ? ' st-none--more' : ''}`}
          role="status"
        >
          There are no open roles right now. Please check back soon.
        </p>
      ) : (
        <Rows roles={roles} label="Open roles" />
      )}
      {filled.length > 0 && <Rows roles={filled} label="Filled roles" />}
    </div>
  );
}
