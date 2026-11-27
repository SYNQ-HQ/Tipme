import type { GivingIcon, PublicGivingCategory } from '@tipme/contracts';

/**
 * The category icons (spec §10 left the set to the builder): authored 24px line drawings, one
 * stroke weight, decoration only (the category's name always sits beside its icon).
 */
const ICON_PATHS: Record<GivingIcon, string[]> = {
  coins: [
    'M4 7.5c0-1.4 2.7-2.5 6-2.5s6 1.1 6 2.5S13.3 10 10 10 4 8.9 4 7.5z',
    'M4 7.5v4c0 1.4 2.7 2.5 6 2.5',
    'M10 14c0 1.4 2.7 2.5 6 2.5s4-1.1 4-2.5',
    'M10 14v3c0 1.4 2.7 2.5 6 2.5s4-1.1 4-2.5V11c0-1.4-1.8-2.5-4-2.5',
  ],
  gift: [
    'M4 10h16v10H4z',
    'M3 7h18v3H3z',
    'M12 7v13',
    'M12 7C10 3.5 6.5 4 7 6.2 7.3 7 9 7 12 7c3 0 4.7 0 5-.8C17.5 4 14 3.5 12 7z',
  ],
  sparkles: [
    'M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z',
    'M17.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  ],
  building: [
    'M4 20h16',
    'M6 20V9l6-4 6 4v11',
    'M10 20v-5h4v5',
    'M9 11h1M14 11h1',
  ],
  heart: [
    'M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z',
  ],
  dots: ['M6 12h.01M12 12h.01M18 12h.01'],
  book: [
    'M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5z',
    'M12 6v13.5',
  ],
  users: [
    'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5',
    'M15.5 5.3a3 3 0 0 1 0 5.4',
    'M17 14.2c1.8.6 3.1 2.3 3.5 4.8',
  ],
  home: ['M4 11l8-6.5 8 6.5', 'M6 9.5V20h12V9.5', 'M10 20v-5h4v5'],
  sun: [
    'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  ],
  star: [
    'M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z',
  ],
  leaf: ['M5 19c0-8 5-13 14-14 0 9-5 14-13 14z', 'M5 19c3-4 6-6.5 9.5-8.5'],
};

export function CategoryIcon({ icon }: { icon: GivingIcon }) {
  return (
    <svg
      className="give-icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[icon].map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={icon === 'dots' ? 3 : 1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

/**
 * The categories as cards in a grid, with icons (spec §6.1 step 2). Each is a button: choosing one
 * goes straight on to the amount, so there is nothing to confirm.
 */
export function CategoryGrid({
  categories,
  label,
  chosen,
  onChoose,
}: {
  categories: PublicGivingCategory[];
  label: string;
  chosen: string | null;
  onChoose(slug: string): void;
}) {
  return (
    // `role` kept: Safari drops a styled list's semantics.
    <ul className="give-categories" role="list" aria-label={label}>
      {categories.map((category) => (
        <li key={category.slug}>
          <button
            type="button"
            className="give-category"
            aria-current={chosen === category.slug ? 'true' : undefined}
            onClick={() => onChoose(category.slug)}
          >
            <span className="give-category__icon">
              <CategoryIcon icon={category.icon} />
            </span>
            <span className="give-category__name">{category.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
