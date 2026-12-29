'use client';
import type {
  ApiKeyCreateRequest,
  AppEarningsView,
  AppEarningsWithdrawal,
  AppFeeLinePage,
  ApiKeyMode,
  ApiKeyRolled,
  ApiKeyRollRequest,
  ApiKeyView,
  ApiKeyWithSecret,
  ConnectedAppView,
  DeveloperOverview,
  OAuthAppCreate,
  OAuthAppList,
  OAuthAppSaved,
  OAuthAppUpdate,
  OAuthAppView,
  DeveloperUsage,
  RequestLogPage,
  RequestLogSummary,
  WebhookDeliveryView,
  WebhookEndpointCreateRequest,
  WebhookEndpointUpdateRequest,
  WebhookEndpointView,
  WebhookEndpointWithSecret,
} from '@tipme/contracts';
import { apiFetch } from '../session-client.ts';

// The developer dashboard's calls (public API step 6b): the step 6a routes and step 5's webhook
// routes, signed in, CSRF on writes (apiFetch sends the header). Nothing here keeps a key or a
// secret: the answer that made one goes straight to its reveal sheet.

const BASE = '/v1/me/developer';
const ep = (id: string) =>
  `${BASE}/webhook-endpoints/${encodeURIComponent(id)}`;

export const developerApi = {
  overview: () => apiFetch<DeveloperOverview>(`${BASE}/overview`),
  keys: (mode: ApiKeyMode) =>
    apiFetch<ApiKeyView[]>(`${BASE}/keys?mode=${mode}`),
  keyCode: () =>
    apiFetch<{ sent: true }>(`${BASE}/keys/code`, { method: 'POST', body: {} }),
  makeKey: (body: ApiKeyCreateRequest) =>
    apiFetch<ApiKeyWithSecret>(`${BASE}/keys`, { method: 'POST', body }),
  rollKey: (id: string, body: ApiKeyRollRequest) =>
    apiFetch<ApiKeyRolled>(`${BASE}/keys/${encodeURIComponent(id)}/roll`, {
      method: 'POST',
      body,
    }),
  revokeKey: (id: string) =>
    apiFetch<void>(`${BASE}/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  endpoints: (mode: ApiKeyMode) =>
    apiFetch<WebhookEndpointView[]>(`${BASE}/webhook-endpoints?mode=${mode}`),
  addEndpoint: (body: WebhookEndpointCreateRequest) =>
    apiFetch<WebhookEndpointWithSecret>(`${BASE}/webhook-endpoints`, {
      method: 'POST',
      body,
    }),
  updateEndpoint: (id: string, body: WebhookEndpointUpdateRequest) =>
    apiFetch<WebhookEndpointView>(ep(id), { method: 'PATCH', body }),
  deleteEndpoint: (id: string) => apiFetch<void>(ep(id), { method: 'DELETE' }),
  /** `emailCode` for a live one. */
  rollSecret: (id: string, emailCode?: string) =>
    apiFetch<WebhookEndpointWithSecret>(`${ep(id)}/roll-secret`, {
      method: 'POST',
      body: emailCode ? { emailCode } : {},
    }),
  deliveries: (id: string) =>
    apiFetch<WebhookDeliveryView[]>(`${ep(id)}/deliveries`),
  resend: (id: string, deliveryId: string) =>
    apiFetch<WebhookDeliveryView>(
      `${ep(id)}/deliveries/${encodeURIComponent(deliveryId)}/resend`,
      { method: 'POST', body: {} },
    ),
  testEvent: (id: string) =>
    apiFetch<WebhookDeliveryView>(`${ep(id)}/test-event`, {
      method: 'POST',
      body: {},
    }),
  /** A path from requestLogPath (developer-words.ts). */
  requests: (path: string) => apiFetch<RequestLogPage>(path),
  summary: (mode: ApiKeyMode) =>
    apiFetch<RequestLogSummary>(`${BASE}/requests/summary?mode=${mode}`),
  usage: (mode: ApiKeyMode) =>
    apiFetch<DeveloperUsage>(`${BASE}/usage?mode=${mode}`),
};

// Connect with TipMe (public API step 8): the owner's apps (boards A1–A4) and everyone's connected
// apps (A5). A secret comes only in the answer that made it, straight to its reveal sheet.
const APPS = `${BASE}/apps`;
const app = (clientId: string) => `${APPS}/${encodeURIComponent(clientId)}`;

export const developerAppsApi = {
  list: () => apiFetch<OAuthAppList>(APPS),
  read: (clientId: string) => apiFetch<OAuthAppView>(app(clientId)),
  make: (body: OAuthAppCreate) =>
    apiFetch<OAuthAppSaved>(APPS, { method: 'POST', body }),
  update: (clientId: string, body: OAuthAppUpdate) =>
    apiFetch<OAuthAppSaved>(app(clientId), { method: 'PATCH', body }),
  rollSecret: (
    clientId: string,
    body: { keepOld: boolean; emailCode?: string },
  ) =>
    apiFetch<OAuthAppSaved>(`${app(clientId)}/roll-secret`, {
      method: 'POST',
      body,
    }),
  sendForReview: (clientId: string, body: { note: string }) =>
    apiFetch<OAuthAppView>(`${app(clientId)}/review`, { method: 'POST', body }),
  remove: (clientId: string, name: string) =>
    apiFetch<void>(app(clientId), { method: 'DELETE', body: { name } }),
  /** App earnings (step 9, F2). */
  earnings: (clientId: string) =>
    apiFetch<AppEarningsView>(`${app(clientId)}/earnings`),
  /** Fees, tip by tip (F4), a page at a time. */
  earningsFees: (clientId: string, cursor: string | null) =>
    apiFetch<AppFeeLinePage>(
      `${app(clientId)}/earnings/fees${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    ),
  /** Withdraw App earnings (F3; owner, 21 Dec 2026). One key per hold, so a retry can't send twice. */
  withdrawEarnings: (
    clientId: string,
    amountMinor: string,
    key: string,
    /** The withdrawal PIN, while it is asked for. */
    pin?: string,
  ) =>
    apiFetch<AppEarningsWithdrawal>(`${app(clientId)}/earnings/withdrawals`, {
      method: 'POST',
      body: { amountMinor, ...(pin ? { pin } : {}) },
      headers: { 'Idempotency-Key': key },
    }),
  /** A logo (fix round 1): the picture's bytes; the answer's id goes in the form's logoUploadId. */
  uploadLogo: (file: Blob) =>
    apiFetch<{ id: string }>(`${APPS}/logo`, { method: 'PUT', file }),
};

const CONNECTED = '/v1/me/connected-apps';

export const connectedAppsApi = {
  list: () => apiFetch<ConnectedAppView[]>(CONNECTED),
  revoke: (grant: string) =>
    apiFetch<{ revoked: true }>(
      `${CONNECTED}/${encodeURIComponent(grant)}/revoke`,
      { method: 'POST', body: {} },
    ),
  remove: (grant: string) =>
    apiFetch<{ removed: true }>(
      `${CONNECTED}/${encodeURIComponent(grant)}/remove`,
      { method: 'POST', body: {} },
    ),
};
