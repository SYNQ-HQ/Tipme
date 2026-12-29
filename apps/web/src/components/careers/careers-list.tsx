import { ActionLink, Surface } from '@tipme/ui';
import { closedWords, interviewsFact } from '@/lib/careers/careers';
import type { CareerRole } from '@/lib/careers/roles';

function Cards({
  roles,
  label,
}: {
  roles: readonly CareerRole[];
  label: string;
}) {
  return (
    <ul className="careers-list" aria-label={label}>
      {roles.map((role) => (
        <li key={role.slug}>
          <Surface material="paper" className="careers-card">
            <h2 className="careers-card__title">{role.title}</h2>
            <p className="careers-card__meta">
              {[role.team, role.location, role.employmentType].join(' · ')}
            </p>
            <p className="careers-card__when">
              {role.filled ? closedWords(role) : interviewsFact(role).join(' ')}
            </p>
            <ActionLink
              variant={role.filled ? 'secondary' : 'primary'}
              href={`/careers/${role.slug}`}
              aria-label={`View role: ${role.title}`}
              className="careers-card__go"
            >
              View role
            </ActionLink>
          </Surface>
        </li>
      ))}
    </ul>
  );
}

/**
 * The open roles as cards, or a quiet line when there are none, then the roles already filled.
 * Plain server HTML.
 */
export function CareersList({
  roles,
  filled = [],
}: {
  roles: readonly CareerRole[];
  filled?: readonly CareerRole[];
}) {
  return (
    <>
      {roles.length === 0 ? (
        <p className="careers-empty" role="status">
          There are no open roles right now. Please check back soon.
        </p>
      ) : (
        <Cards roles={roles} label="Open roles" />
      )}
      {filled.length > 0 && <Cards roles={filled} label="Filled roles" />}
    </>
  );
}
