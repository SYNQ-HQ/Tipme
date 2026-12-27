'use client';
import type {
  GivingAdminRow,
  GivingBranchInput,
  GivingBranchRow,
  GivingBranchUpdate,
  GivingCategoryInput,
  GivingCategoryRow,
  GivingCategoryUpdate,
  GivingDocumentKind,
  GivingInvitationAccepted,
  GivingInvitationCreated,
  GivingInvitationRequest,
  GivingInvitationRow,
  GivingLapseKeep,
  GivingLapseKeepRequest,
  GivingLookUpdate,
  GivingOrganisationDetail,
  GivingOrganisationUpdate,
  GivingPro,
  GivingRegistration,
  GivingVerificationInput,
  GivingVerificationView,
  MyGivingRoles,
  ProPurchase,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce } from '@tipme/domain';
import { newUuid } from '@/lib/random-id';
import {
  apiFetch,
  apiFetchFile,
  type SessionResult,
} from '@/lib/session-client';
import { givingCodes, type GivingCode } from './codes';

// TipMe Giving, Task 10: the setup screens' calls (Tasks 3, 4, 6, 7 and the look). Every one is under
// `/v1/me/`, credentialed, so the API's existing cross-origin rule covers them. With the `giving`
// switch off they all answer 404.

const base = (id: string) =>
  `/v1/me/giving/organisations/${encodeURIComponent(id)}`;

/** The organisations this login helps run; null while Giving is off (or the read failed). */
export async function loadGivingRoles(): Promise<MyGivingRoles | null> {
  const result = await apiFetch<MyGivingRoles>('/v1/me/giving-roles');
  if (!result.ok) return null;
  const data = result.data as Partial<MyGivingRoles> | null;
  return data && Array.isArray(data.organisations)
    ? (data as MyGivingRoles)
    : null;
}

/** Tells the dashboard's navigation to read the giving roles again (registered or joined). */
export const GIVING_ROLES_CHANGED = 'tipme:giving-roles-changed';
export const announceGivingRolesChanged = () =>
  window.dispatchEvent(new Event(GIVING_ROLES_CHANGED));

export const registerGivingOrganisation = (body: GivingRegistration) =>
  apiFetch<GivingOrganisationDetail>('/v1/me/giving/organisations', {
    method: 'POST',
    body,
  });

export const loadGivingOrganisation = (id: string) =>
  apiFetch<GivingOrganisationDetail>(base(id));

/** The owner's own saved verification document, as a file (never cached; the bytes stay in memory). */
export const loadGivingDocument = (
  organisationId: string,
  documentId: string,
) =>
  apiFetchFile(
    `${base(organisationId)}/verification/documents/${encodeURIComponent(documentId)}`,
  );

export const updateGivingOrganisation = (
  id: string,
  body: GivingOrganisationUpdate,
) => apiFetch<GivingOrganisationDetail>(base(id), { method: 'PATCH', body });

export const updateGivingLook = (id: string, body: GivingLookUpdate) =>
  apiFetch<GivingOrganisationDetail>(`${base(id)}/look`, {
    method: 'PATCH',
    body,
  });

export const uploadGivingImage = (
  id: string,
  kind: 'logo' | 'cover',
  file: Blob,
) =>
  apiFetch<GivingOrganisationDetail>(`${base(id)}/${kind}`, {
    method: 'PUT',
    file,
  });

/** The admin's own read of the logo or cover, which works before verification (ruling G-R14). */
export const givingImagePreviewPath = (id: string, kind: 'logo' | 'cover') =>
  `${base(id)}/${kind}`;

// ---- Categories (Task 6) ----

export const listGivingCategories = (id: string) =>
  apiFetch<GivingCategoryRow[]>(`${base(id)}/categories`);

export const addGivingCategory = (id: string, body: GivingCategoryInput) =>
  apiFetch<GivingCategoryRow>(`${base(id)}/categories`, {
    method: 'POST',
    body,
  });

export const updateGivingCategory = (
  id: string,
  categoryId: string,
  body: GivingCategoryUpdate,
) =>
  apiFetch<GivingCategoryRow>(
    `${base(id)}/categories/${encodeURIComponent(categoryId)}`,
    { method: 'PATCH', body },
  );

/** The categories named swap among the places they hold. */
export const reorderGivingCategories = (id: string, ids: string[]) =>
  apiFetch<void>(`${base(id)}/categories/order`, {
    method: 'PUT',
    body: { ids },
  });

export const archiveGivingCategory = (id: string, categoryId: string) =>
  apiFetch<void>(
    `${base(id)}/categories/${encodeURIComponent(categoryId)}/archive`,
    { method: 'POST', body: {} },
  );

export const deleteGivingCategory = (id: string, categoryId: string) =>
  apiFetch<void>(`${base(id)}/categories/${encodeURIComponent(categoryId)}`, {
    method: 'DELETE',
  });

// ---- Branches (Task 7) ----

export const listGivingBranches = (id: string) =>
  apiFetch<GivingBranchRow[]>(`${base(id)}/branches`);

export const setGivingBranchesOn = (id: string, on: boolean) =>
  apiFetch<GivingOrganisationDetail>(`${base(id)}/branches-on`, {
    method: 'PUT',
    body: { on },
  });

export const addGivingBranch = (id: string, body: GivingBranchInput) =>
  apiFetch<GivingBranchRow>(`${base(id)}/branches`, { method: 'POST', body });

export const updateGivingBranch = (
  id: string,
  branchId: string,
  body: GivingBranchUpdate,
) =>
  apiFetch<GivingBranchRow>(
    `${base(id)}/branches/${encodeURIComponent(branchId)}`,
    { method: 'PATCH', body },
  );

export const closeGivingBranch = (id: string, branchId: string) =>
  apiFetch<void>(`${base(id)}/branches/${encodeURIComponent(branchId)}/close`, {
    method: 'POST',
    body: {},
  });

// ---- Admins and invitations (Task 4) ----

export const listGivingAdmins = (id: string) =>
  apiFetch<GivingAdminRow[]>(`${base(id)}/admins`);

export const listGivingInvitations = (id: string) =>
  apiFetch<GivingInvitationRow[]>(`${base(id)}/invitations`);

export const inviteGivingAdmin = (id: string, body: GivingInvitationRequest) =>
  apiFetch<GivingInvitationCreated>(`${base(id)}/invitations`, {
    method: 'POST',
    body,
  });

export const revokeGivingInvitation = (id: string, invitationId: string) =>
  apiFetch<void>(
    `${base(id)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: 'POST', body: {} },
  );

export const removeGivingAdmin = (id: string, adminId: string) =>
  apiFetch<void>(`${base(id)}/admins/${encodeURIComponent(adminId)}/remove`, {
    method: 'POST',
    body: {},
  });

export const acceptGivingInvitation = (code: string) =>
  apiFetch<GivingInvitationAccepted>('/v1/me/giving/invitations/accept', {
    method: 'POST',
    body: { code },
  });

export const declineGivingInvitation = (code: string) =>
  apiFetch<void>('/v1/me/giving/invitations/decline', {
    method: 'POST',
    body: { code },
  });

// ---- Codes (Task 10) ----

/**
 * The codes this admin may print, worked out from what is in force now: open branches (Pro with
 * branches on), and categories neither hidden nor archived. A branch admin gets only their own
 * branch's code and its categories (spec §3). Only a verified organisation prints (as Business,
 * M12): the caller asks only then.
 */
export async function loadGivingCodes(
  organisation: GivingOrganisationDetail,
  origin: string,
): Promise<GivingCode[] | null> {
  const [categories, branches] = await Promise.all([
    listGivingCategories(organisation.id),
    listGivingBranches(organisation.id),
  ]);
  if (!categories.ok || !branches.ok) return null;
  const open = branchesInForce(organisation)
    ? branches.data.filter((branch) => !branch.closed)
    : null;
  const slugOf = new Map(branches.data.map((b) => [b.id, b.slug]));
  const codes = givingCodes(
    origin,
    organisation,
    open,
    categories.data
      .filter((category) => !category.hidden && !category.archived)
      // A branch-only category whose branch isn't listed prints nothing.
      .flatMap((category) => {
        const branchSlug = category.branchId
          ? slugOf.get(category.branchId)
          : null;
        return branchSlug === undefined
          ? []
          : [
              {
                slug: category.slug,
                name: category.name,
                icon: category.icon,
                branchSlug,
              },
            ];
      }),
  );
  if (organisation.role !== 'branch_admin') return codes;
  const own = open?.[0];
  if (!own) return [];
  const prefix = `/give/${encodeURIComponent(organisation.slug)}/${encodeURIComponent(own.slug)}`;
  return codes.filter(
    (code) => code.path === prefix || code.path.startsWith(`${prefix}/`),
  );
}

// ---- Verification (the owner's alone; anyone else gets the unknown organisation's 404) ----

export const loadGivingVerification = (id: string) =>
  apiFetch<GivingVerificationView>(`${base(id)}/verification`);

/** The details, replaced as a whole. */
export const saveGivingVerification = (
  id: string,
  body: GivingVerificationInput,
) =>
  apiFetch<GivingVerificationView>(`${base(id)}/verification`, {
    method: 'PUT',
    body,
  });

export const uploadGivingDocument = (
  id: string,
  kind: GivingDocumentKind,
  file: Blob,
) =>
  apiFetch<{ documentId: string }>(
    `${base(id)}/verification/documents?kind=${kind}`,
    { method: 'POST', file },
  );

export const submitGivingVerification = (id: string) =>
  apiFetch<GivingVerificationView>(`${base(id)}/verification/submit`, {
    method: 'POST',
    body: {},
  });

// ---- What a refusal says ----

const COPY = GIVING_COPY.setup;

/**
 * The words for a refused write: the API's own fixed message for a Giving code (it comes from
 * GIVING_COPY), the field words for a validation failure, and the shared ones otherwise. `fields`
 * maps the API's field names to this form's words.
 */
export function refusalOf(
  result: Extract<SessionResult<unknown>, { ok: false }>,
  fields: Record<string, string> = {},
): { fields: Record<string, string>; form: string } {
  if (result.code === 'VALIDATION_FAILED' && result.fields?.length) {
    const told: Record<string, string> = {};
    for (const field of result.fields)
      if (fields[field]) told[field] = fields[field];
    if (Object.keys(told).length)
      return { fields: told, form: COPY.checkFields };
  }
  if (
    result.code === 'GIVING_SLUG_TAKEN' ||
    result.code === 'GIVING_SLUG_RESERVED'
  )
    if (fields['slug'] !== undefined)
      return {
        fields: { slug: result.message ?? GIVING_COPY.errors.slugTaken },
        form: '',
      };
  if (result.code === 'EMAIL_VERIFICATION_REQUIRED')
    return { fields: {}, form: COPY.register.needsEmail };
  if (result.code === 'RATE_LIMITED') return { fields: {}, form: COPY.tooMany };
  if (result.code === 'NETWORK') return { fields: {}, form: COPY.offline };
  if (result.code.startsWith('GIVING_') && result.message)
    return { fields: {}, form: result.message };
  return { fields: {}, form: COPY.didNotSave };
}

// ---- Task 13: Giving Pro, for the owner (anyone else gets the unknown organisation's 404). ----

export const loadGivingPro = (id: string) =>
  apiFetch<GivingPro>(`${base(id)}/pro`);

/** What stays when Giving Pro ends (Task 14), owner only. */
export const loadGivingKeep = (id: string) =>
  apiFetch<GivingLapseKeep>(`${base(id)}/pro/keep`);

/** Saves the owner's choice; the answer is what would stay now. */
export const saveGivingKeep = (id: string, body: GivingLapseKeepRequest) =>
  apiFetch<GivingLapseKeep>(`${base(id)}/pro/keep`, { method: 'POST', body });

/** Opens a purchase at the price the owner saw; the answer carries our payment partner's checkout. */
export const startGivingPro = (id: string, expectedAmountMinor: string) =>
  apiFetch<ProPurchase>(`${base(id)}/pro/purchases`, {
    method: 'POST',
    body: { expectedAmountMinor, method: 'card' },
    headers: { 'idempotency-key': newUuid() },
  });
