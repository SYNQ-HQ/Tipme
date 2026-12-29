import { careerRoles, type CareerRole } from './roles.ts';

/** 2026-12-07 → "Monday, 7 December 2026" (the owner's comma). Read as UTC so the machine's zone never moves the day. */
export function longDate(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatToParts(new Date(`${iso}T00:00:00Z`));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('weekday')}, ${part('day')} ${part('month')} ${part('year')}`;
}

/** The Lagos calendar day of an instant, as YYYY-MM-DD. */
export function lagosDay(now: Date): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
}

/** Open until it is filled or its closing day ends (Lagos); with no closing date it stays open. */
export function isOpen(role: CareerRole, now: Date): boolean {
  if (role.filled) return false;
  return role.closesOn === undefined || lagosDay(now) <= role.closesOn;
}

const FILLED = 'This role is filled.';
/** What a role that takes no more applications says in place of the way to apply (owner, 27 Dec 2026). */
export const closedWords = (role: CareerRole): string =>
  role.filled
    ? `${FILLED} The interviews are done and our new team members have joined.`
    : 'Applications for this role have closed.';

/** The interviews' line in a role's facts: when they begin, or that they are done. */
export const interviewsFact = (role: CareerRole): [string, string] =>
  role.filled
    ? ['Interviews', 'Done']
    : ['Interviews begin', longDate(role.interviewsBegin)];

export function openRoles(
  now: Date,
  roles: readonly CareerRole[] = careerRoles(),
): CareerRole[] {
  return roles.filter((role) => isOpen(role, now));
}

export function roleBySlug(
  slug: string,
  roles: readonly CareerRole[] = careerRoles(),
): CareerRole | undefined {
  return roles.find((role) => role.slug === slug);
}

/** The "Apply by email" link. The subject is encoded; the candidate adds their name after it. */
export function mailtoHref(role: CareerRole): string {
  return `mailto:${role.applyEmail}?subject=${encodeURIComponent(role.applySubject)}`;
}

/**
 * schema.org JobPosting, only from facts the content states. No baseSalary while it is unknown;
 * validThrough only when there is a closing date.
 */
export function jobPostingJsonLd(role: CareerRole, origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: role.title,
    // The role's whole text, without its Markdown.
    description: role.description,
    datePosted: role.datePosted,
    // The end of the closing day in Lagos (UTC+1, no DST): the moment the page itself closes.
    ...(role.closesOn
      ? { validThrough: `${role.closesOn}T23:59:59+01:00` }
      : {}),
    employmentType: 'CONTRACTOR',
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: { '@type': 'Country', name: 'Nigeria' },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Uyo',
        addressCountry: 'NG',
      },
    },
    hiringOrganization: {
      '@type': 'Organization',
      name: 'TipMe',
      url: new URL('/', origin).toString(),
    },
    directApply: false,
  };
}

/** The page description. A closed role must not invite applications. */
export function roleDescription(role: CareerRole, open: boolean): string {
  const facts = `${role.title}, ${role.team}. ${role.employmentType}. ${role.location}.`;
  return open
    ? `${facts} Apply by email.`
    : `${facts} ${role.filled ? FILLED : closedWords(role)}`;
}
