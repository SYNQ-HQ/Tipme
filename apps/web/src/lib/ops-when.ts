// No imports, so word builders that use it can be tested alone.
const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Africa/Lagos',
});
/** Lagos time, as staff read it. */
export const when = (iso: string) => dateTime.format(new Date(iso));
