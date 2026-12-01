import Link from 'next/link';
import { ActionLink, Surface } from '@tipme/ui';
import { longDate, mailtoHref } from '@/lib/careers/careers';
import type { CareerList, CareerRole } from '@/lib/careers/roles';

function Bullets({ list, id }: { list: CareerList; id: string }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{list.heading}</h2>
      {list.intro ? <p>{list.intro}</p> : null}
      <ul>
        {list.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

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
 * One role, in the owner's words. `open` is false once its closing date has passed: the words stay
 * but the way to apply goes. Applications are plain email, so nothing about a candidate is stored.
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
          <p className="role-closed">Applications for this role have closed.</p>
        )}
      </header>
      <section aria-labelledby="role-about">
        <h2 id="role-about">About TipMe and the role</h2>
        {role.summary.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </section>
      <Bullets list={role.doing} id="role-doing" />
      <Bullets list={role.who} id="role-who" />
      <Bullets list={role.nice} id="role-nice" />
      <section aria-labelledby="role-success">
        <h2 id="role-success">{role.success.heading}</h2>
        <p>{role.success.intro}</p>
        <table className="role-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">What we expect</th>
            </tr>
          </thead>
          <tbody>
            {role.success.rows.map((row) => (
              <tr key={row.when}>
                <th scope="row">{row.when}</th>
                <td>{row.expect}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {role.success.note ? <p>{role.success.note}</p> : null}
      </section>
      <Bullets list={role.offer} id="role-offer" />
      <section aria-labelledby="role-apply">
        <h2 id="role-apply">{role.apply.heading}</h2>
        {open ? (
          <>
            <p>{role.apply.intro}</p>
            <ol>
              {role.apply.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <ApplyAction role={role} />
          </>
        ) : (
          <p>Applications for this role have closed.</p>
        )}
        <p>
          {role.apply.learnMore} <Link href="/">www.usetipme.xyz</Link>.
        </p>
        <p className="role-sign">{role.apply.closing}</p>
      </section>
    </Surface>
  );
}
