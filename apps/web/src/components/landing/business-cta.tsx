import { businessHref } from '@/lib/landing/copy';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { Pill } from './pill';

/**
 * A business button: business sign-up on goes to the sign-up fork, off (or until the flags are
 * known) to the info page. Only the link streams in, so the sections around it stay prerendered
 * and the page driver sees them at once.
 */
export function BusinessCtaLink({ label }: { label: string }) {
  return (
    <ReleaseFlagsSlot
      fallback={
        <Pill href={businessHref(false)} variant="black">
          {label}
        </Pill>
      }
    >
      {(flags) => (
        <Pill href={businessHref(flags.businessSignup)} variant="black">
          {label}
        </Pill>
      )}
    </ReleaseFlagsSlot>
  );
}
