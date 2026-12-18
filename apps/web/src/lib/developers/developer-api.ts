'use client';
import type {
  ApiKeyCreateRequest,
  ApiKeyMode,
  ApiKeyRolled,
  ApiKeyRollRequest,
  ApiKeyView,
  ApiKeyWithSecret,
  DeveloperOverview,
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
  rollSecret: (id: string) =>
    apiFetch<WebhookEndpointWithSecret>(`${ep(id)}/roll-secret`, {
      method: 'POST',
      body: {},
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
