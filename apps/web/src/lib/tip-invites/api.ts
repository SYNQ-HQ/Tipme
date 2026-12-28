'use client';
import type {
  JoinedTipInvite,
  MyTipInvite,
  MyTipInvites,
  OpenedTipInvite,
  TipInviteCreateRequest,
} from '@tipme/contracts';
import { apiFetch } from '../session-client';

// The invite calls. The API's own cookies say who is asking, so they are made in the browser. A code
// goes in the body, never the address. After ten seconds a call is given up as not answered.
const PATH = '/v1/tip-invites';
const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(`${PATH}${path}`, { method: 'POST', body, timeoutMs: 10_000 });

export const readMyInvites = () =>
  apiFetch<MyTipInvites>(PATH, { timeoutMs: 10_000 });
export const makeInvite = (body: TipInviteCreateRequest) =>
  post<MyTipInvite>('', body);
export const leaveEmail = (id: string, email: string) =>
  post<{ ok: true }>(`/${id}/email`, { email });
export const cancelInvite = (id: string) => post<{ ok: true }>(`/${id}/cancel`);
export const openInvite = (code: string) =>
  post<OpenedTipInvite>('/open', { code });
export const joinInvite = (code: string) =>
  post<JoinedTipInvite>('/join', { code });
export const reportInvite = (code: string) =>
  post<{ ok: true }>('/report', { code });
