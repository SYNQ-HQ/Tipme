import type { Response } from 'express';

/** One report, saved by the browser under `name` and never kept by anything between. */
export function sendReportFile(
  response: Response,
  type: string,
  name: string,
  bytes: Buffer,
): void {
  response
    .status(200)
    .setHeader('Content-Type', type)
    .setHeader('Cache-Control', 'private, no-store')
    .setHeader('Content-Disposition', `attachment; filename="${name}"`)
    .end(bytes);
}
