/** A key or a secret shown this once, and what is said beside it. */
export type Once = {
  title: string;
  what: 'key' | 'secret';
  value: string;
  after?: string;
  /** Where to read what it's for. */
  guide?: { label: string; href: string };
};
