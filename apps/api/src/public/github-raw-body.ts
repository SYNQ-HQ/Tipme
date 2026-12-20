import type { NextFunction, Request, Response } from 'express';

/** The largest GitHub report read (GitHub batches up to 1,000 tokens). */
export const GITHUB_BODY_LIMIT = 1024 * 1024;

export type GithubRawRequest = Request & { githubTooLarge?: boolean };

/**
 * GitHub's signature covers the exact bytes it sent, so its route keeps the raw body: mounted before
 * the JSON parser, this reads it into `request.body` as a Buffer (the JSON parser then sees a read
 * body and skips it). Past the limit it keeps reading without keeping, so the controller can answer
 * 413 through the public error filter.
 */
export function githubRawBody(limit = GITHUB_BODY_LIMIT) {
  return (
    request: GithubRawRequest,
    _response: Response,
    next: NextFunction,
  ) => {
    if (request.method !== 'POST') {
      next();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) request.githubTooLarge = true;
      else chunks.push(chunk);
    });
    request.on('end', () => {
      request.body = request.githubTooLarge ? undefined : Buffer.concat(chunks);
      next();
    });
    request.on('error', next);
  };
}
