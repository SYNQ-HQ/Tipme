import { ActionLink } from '@tipme/ui';
import { Arrow } from '@/components/marketing/v2-icons';

/**
 * With TipMe for businesses on (owner's answer, 6 Nov 2026): anyone signed in creates a business.
 * TipMe staff check it before its codes go live, so this never promises a date or approval.
 * The one "Create your business" link on the page (marketing.spec.ts).
 */
export function CreateBusiness({ signup = false }: { signup?: boolean }) {
  return (
    <div className="biz-create" data-testid="create-business">
      <p className="biz-create__lead">
        Add your business and its first location with your own TipMe account.
        Then invite the people who work there.
      </p>
      {/* Business sign-up: the business path of sign-up; signed in with a page, it opens the
          dashboard's form. */}
      <ActionLink
        variant="continue"
        size="lg"
        href={signup ? '/sign-up?for=business' : '/dashboard/business/apply'}
      >
        Create your business
        <Arrow />
      </ActionLink>
      <p className="biz-create__note">
        TipMe staff check your business’s name, address and contact before its
        codes go live.
      </p>
    </div>
  );
}
