'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ActionLink } from '@tipme/ui';
import { QuietScreen } from '@/components/quiet-screen';
import { missingHandle } from '@/lib/missing-handle';

/**
 * The site's "not found" screen. The root not-found shows it as a page; the dashboard's not-found
 * shows the same content inside its own main region (`inline`) while the poster is off.
 */
export function SiteNotFound({ inline = false }: { inline?: boolean }) {
  const handle = missingHandle(usePathname());
  return (
    <QuietScreen
      inline={inline}
      title={handle ? `We can’t find @${handle}.` : 'We can’t find that page.'}
      action={
        <ActionLink variant="continue" href="/">
          Go to TipMe
        </ActionLink>
      }
      foot={
        <Link className="text-link" href="/sign-up">
          Get your own page
        </Link>
      }
    >
      <p>
        {handle
          ? 'Check the link, or ask them for their TipMe link.'
          : 'Check the link, or ask the person for their TipMe link or QR code.'}
      </p>
    </QuietScreen>
  );
}
