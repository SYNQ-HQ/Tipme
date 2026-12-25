/** When an account moves, in Lagos time: "26 December, 15:10". */
export const recoverMoment = (at: string): string => {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      ...options,
    }).format(new Date(at));
  return `${part({ day: 'numeric', month: 'long' })}, ${part({ hour: '2-digit', minute: '2-digit' })}`;
};

/** The reset email's own words as a line on the page: a capital first, curly apostrophes. */
export const asLine = (words: string): string =>
  words.charAt(0).toUpperCase() + words.slice(1).replaceAll("'", '’');

/** The same as a heading, which takes no full stop. */
export const asTitle = (words: string): string =>
  asLine(words).replace(/\.$/, '');
