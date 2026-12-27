import type { ApiErrorCode } from '@tipme/contracts';

// Staging asks for its own password first (PR-010). In a browser that is a page; in the app the shell
// shows the same page in a sheet when it hears this (session/preview.tsx).
export const PREVIEW_REQUIRED = 'PREVIEW_REQUIRED' satisfies ApiErrorCode;
export const PREVIEW_ASKED = 'tipme:preview-required';

export function isPreviewRequired(status: number, body: unknown): boolean {
  const error = (body as { error?: { code?: unknown } } | null)?.error;
  return status === 401 && error?.code === PREVIEW_REQUIRED;
}
export function previewRefused(status: number, body: unknown): boolean {
  const refused = isPreviewRequired(status, body);
  if (refused) window.dispatchEvent(new Event(PREVIEW_ASKED));
  return refused;
}
export async function leaveIfPreviewRefused(response: {
  status: number;
  json: () => Promise<unknown>;
}): Promise<boolean> {
  if (response.status !== 401) return false;
  return previewRefused(401, await response.json().catch(() => null));
}
