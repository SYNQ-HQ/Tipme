import {
  GIVING_DOCUMENT_MAX_BYTES,
  GIVING_DOCUMENT_TYPES,
  type GivingDocumentKind,
  type GivingOrganisationDetail,
  type GivingVerificationDocument,
  type GivingVerificationInput,
  type GivingVerificationView,
  type OrganisationBankView,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';

// TipMe Giving, get-ready (spec 2026-12-10): the checklist an organisation's owner sees while it is
// pending, and the small rules the verification form shares with the server. Pure, so unit tests
// load it. The checklist is the owner's alone, and only until the organisation takes gifts: a
// suspended organisation, a verified one whose bank is checked, and HQ admins get none.

export type GetReadyStepId =
  'created' | 'categories' | 'send' | 'checking' | 'verified' | 'bank';
export type GetReadyStepState = 'done' | 'current' | 'waiting';

type Standing = Pick<
  GivingOrganisationDetail,
  'role' | 'status' | 'verification'
> & {
  /**
   * The organisation's bank as its owner reads it: null when there is none, undefined while it has
   * not been read (a verified owner is shown no checklist until it has, so no step flashes).
   */
  bank?: Pick<OrganisationBankView, 'nameCheck'> | null;
};

const STEP_IDS: GetReadyStepId[] = [
  'created',
  'categories',
  'send',
  'checking',
  'verified',
  'bank',
];

/** TipMe has checked the bank's name (itself, or staff did): the step is done. */
const bankDone = (bank: Standing['bank']): boolean =>
  bank?.nameCheck === 'matched' || bank?.nameCheck === 'approved';

/**
 * Null unless the viewer owns the organisation and it is not yet taking gifts: pending (the
 * verification steps, then the bank waiting), or verified with no checked bank (every step before
 * the bank done, the bank next). Creating one seeds its categories, so both are done.
 */
export function getReadySteps(
  o: Standing,
): { id: GetReadyStepId; state: GetReadyStepState }[] | null {
  if (o.role !== 'owner') return null;
  let current: GetReadyStepId;
  if (o.status === 'pending')
    current = o.verification === 'submitted' ? 'checking' : 'send';
  else if (o.status === 'verified' && o.bank !== undefined && !bankDone(o.bank))
    current = 'bank';
  else return null;
  const at = STEP_IDS.indexOf(current);
  return STEP_IDS.map((id, i) => ({
    id,
    state: i < at ? 'done' : i === at ? 'current' : 'waiting',
  }));
}

/** The line under the preview: where the owner stands, linked to the verification section. */
export function verificationWait(
  o: Standing,
): { href: '#verification'; label: string } | null {
  // The verification wait belongs to a pending organisation; a verified one's next step is its bank.
  if (o.status !== 'pending') return null;
  const steps = getReadySteps(o);
  if (!steps) return null;
  const next = steps.find((s) => s.state === 'current');
  return {
    href: '#verification',
    label: GIVING_COPY.setup.getReady.steps[next?.id ?? 'send'],
  };
}

/** Send to TipMe needs both names and every required document, and a form that is still open. */
export function canSend(
  view: Pick<GivingVerificationView, 'state' | 'missing'>,
  draft: { registeredName: string; contactPerson: string },
): boolean {
  return (
    (view.state === 'not_started' ||
      view.state === 'draft' ||
      view.state === 'more_needed') &&
    view.missing.length === 0 &&
    draft.registeredName.trim() !== '' &&
    draft.contactPerson.trim() !== ''
  );
}

/** What the owner has typed into the verification form, as typed. */
export type VerificationDraft = {
  registeredName: string;
  registrationNumber: string;
  contactPerson: string;
  authorityNote: string;
};

/**
 * The body Save and Send put: each field trimmed, and a blank one left out. The API refuses an empty
 * string, and its PUT replaces the details as a whole, so a field left out is a field cleared.
 */
export function verificationInput(
  draft: VerificationDraft,
): GivingVerificationInput {
  const body: GivingVerificationInput = {};
  for (const key of Object.keys(draft) as (keyof VerificationDraft)[]) {
    const value = draft[key].trim();
    if (value !== '') body[key] = value;
  }
  return body;
}

/** Why a chosen file can't be sent, checked before it leaves the browser (the server checks again). */
export function documentProblem(file: {
  type: string;
  size: number;
}): 'type' | 'size' | null {
  if (!(GIVING_DOCUMENT_TYPES as readonly string[]).includes(file.type))
    return 'type';
  if (file.size > GIVING_DOCUMENT_MAX_BYTES) return 'size';
  return null;
}

/** The most recent upload of a kind: a re-send replaces what staff look at. */
export function latestDocument(
  view: Pick<GivingVerificationView, 'documents'>,
  kind: GivingDocumentKind,
): GivingVerificationDocument | null {
  let latest: GivingVerificationDocument | null = null;
  for (const d of view.documents) {
    if (d.kind !== kind) continue;
    if (!latest || Date.parse(d.uploadedAt) > Date.parse(latest.uploadedAt))
      latest = d;
  }
  return latest;
}

/** A document's size as people read it: "240 KB", "1.2 MB". */
export function documentSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The element id a `#hash` names. A malformed escape (`#%E0%A4%A`) is read as typed, never thrown. */
export function hashTarget(hash: string): string {
  const raw = hash.replace(/^#/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
