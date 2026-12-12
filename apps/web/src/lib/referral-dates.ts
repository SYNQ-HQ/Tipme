/** The Lagos date of a stage, as 2 Nov 2026; "Not yet" until it is reached. */
export const stageDay = (iso: string | null): string =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Africa/Lagos',
      })
    : 'Not yet';

/** 1 Dec 2026, a calendar day (2026-12-01) as staff read it. */
export const plainDay = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
