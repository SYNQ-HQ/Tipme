/** The site's host, in words, for "Back to <site>"; the whole URL never shows. */
export const returnHostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return 'the site';
  }
};

/**
 * Public API step 3: "Back to <site>" on a tip paid through a developer's hosted checkout, to the
 * return URL they registered (with `checkout_id`). The API sends it only once the tip is final.
 */
export function DeveloperReturnLink({
  href,
  className,
}: {
  href: string | null | undefined;
  className?: string;
}) {
  if (!href) return null;
  return (
    <p className={className}>
      <a href={href} rel="noreferrer">
        Back to {returnHostOf(href)}
      </a>
    </p>
  );
}
