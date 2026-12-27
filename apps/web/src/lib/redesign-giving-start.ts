import type {
  GivingDocumentKind,
  GivingOrganisationDetail,
  GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  documentSize,
  verificationInput,
  type VerificationDraft,
} from './giving/get-ready.ts';

// Words and rules for adding an organisation and sending its details to TipMe, redesigned (batch 10,
// approved 27 Dec 2026). Pure, so unit tested. What is required is the API's.

/** The register page's own path: Next keeps a page you left hidden in the document. */
export const isGivingRegisterPath = (pathname: string | null): boolean =>
  /^\/dashboard\/giving\/register\/?$/.test(pathname ?? '');

type Standing = Pick<
  GivingOrganisationDetail,
  'status' | 'verification' | 'role'
>;

/** The first line of Details: where TipMe's check stands, and whether it waits for this person. */
export function detailsLine({ status, verification, role }: Standing): {
  title: string;
  now: string;
  /** It opens the page the details are sent from. */
  opens: boolean;
  needsYou: boolean;
} {
  if (status !== 'pending')
    return {
      title: status === 'verified' ? 'Verified by TipMe' : 'Paused by TipMe',
      now:
        status === 'verified'
          ? 'Your page shows the Verified badge'
          : 'Your page doesn’t take gifts for now',
      opens: false,
      needsYou: false,
    };
  if (verification === 'submitted')
    return {
      title: 'What you sent to TipMe',
      now: 'We’re checking',
      opens: true,
      needsYou: false,
    };
  const owner = role === 'owner';
  const more = owner && verification === 'more_needed';
  return {
    title: 'Send your details to TipMe',
    now: !owner
      ? 'The owner sends them'
      : more
        ? 'TipMe needs one more thing'
        : 'So you can take gifts',
    opens: true,
    needsYou: more,
  };
}

/** The name of the page inside Details. */
export const checkTitle = ({
  status,
  verification,
}: Pick<Standing, 'status' | 'verification'>): string =>
  status !== 'pending'
    ? 'TipMe’s check'
    : verification === 'submitted'
      ? 'What you sent to TipMe'
      : 'Send your details';

export const PAPERS: Record<GivingDocumentKind, string> = {
  registration_certificate: 'Registration certificate (CAC)',
  proof_of_authority: 'Proof you may receive money for it',
  other: 'Another paper',
};

/** What stops it being sent, each said beside its own field or paper. */
export function whatIsMissing(
  { missing }: Pick<GivingVerificationView, 'missing'>,
  draft: VerificationDraft,
): Partial<
  Record<'registeredName' | 'contactPerson' | GivingDocumentKind, string>
> {
  const typed = verificationInput(draft);
  return {
    ...(typed.registeredName
      ? {}
      : { registeredName: 'Enter the registered name.' }),
    ...(typed.contactPerson ? {} : { contactPerson: 'Enter a name.' }),
    ...Object.fromEntries(missing.map((kind) => [kind, 'Add this one.'])),
  };
}

/** "24 December", in Lagos. */
export const dayAndMonth = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Lagos',
  });
/** Under a paper's name. TipMe keeps no file names: one is known only on the device that added it. */
export const paperLine = ({
  name,
  size,
  uploadedAt,
}: {
  name?: string;
  size: number;
  uploadedAt: string;
}): string =>
  name
    ? `${name}, ${documentSize(size)}`
    : `${documentSize(size)}, added ${dayAndMonth(uploadedAt)}`;

const { fields: SAID, didNotSave } = GIVING_COPY.setup;

/** Today's words for a refused field, as the approved screen says them. */
const REGISTER_WORDS: Record<string, ReadonlyMap<string, string>> = {
  name: new Map([[SAID.name, 'Enter its name, up to 80 characters.']]),
  slug: new Map([
    [SAID.slug, 'Use 3 to 40 small letters, numbers and hyphens.'],
    [
      GIVING_COPY.errors.slugTaken,
      'Another organisation uses that. Try another.',
    ],
  ]),
  contactName: new Map([[SAID.contactName, 'Enter a name.']]),
  contactEmail: new Map([
    [SAID.contactEmail, 'Enter an email, like name@example.com.'],
  ]),
  contactPhone: new Map([
    [SAID.contactPhone, 'Enter at least 7 digits, or leave it empty.'],
  ]),
};
export const registerWords = (
  field: string,
  said: string | undefined,
): string | undefined => said && (REGISTER_WORDS[field]?.get(said) ?? said);

/** Why something didn't go through, after a line that already says it didn't. */
export const whyNot = (said: string): string =>
  said === didNotSave ? 'Try again in a moment.' : said;
