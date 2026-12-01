import { ActionLink, Surface } from '@tipme/ui';
import { longDate } from '@/lib/careers/careers';
import type { CareerRole } from '@/lib/careers/roles';

/** The open roles as cards, or a quiet line when there are none. Plain server HTML. */
export function CareersList({ roles }: { roles: readonly CareerRole[] }) {
  if (roles.length === 0)
    return (
      <p className="careers-empty" role="status">
        There are no open roles right now. Please check back soon.
      </p>
    );
  return (
    <ul className="careers-list" aria-label="Open roles">
      {roles.map((role) => (
        <li key={role.slug}>
          <Surface material="paper" className="careers-card">
            <h2 className="careers-card__title">{role.title}</h2>
            <p className="careers-card__meta">
              {[role.team, role.location, role.employmentType].join(' · ')}
            </p>
            <p className="careers-card__when">
              Interviews begin {longDate(role.interviewsBegin)}
            </p>
            <ActionLink
              variant="primary"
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
