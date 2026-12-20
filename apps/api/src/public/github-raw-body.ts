import type { NextFunction, Request, Response } from 'express';

/** The largest GitHub report read (GitHub batches up to 1,000 tokens). */
export const GITHUB_BODY_LIMIT = 1024 * 1024;

export type GithubRawRequest = Request & { githubTooLarge?: boolean };

/**
 * GitHub's signature covers the exact bytes it sent, so its route keeps the raw body: mounted before
 * the JSON parser, this reads it into `request.body` as a Buffer (the JSON parser then sees a read
 * body and skips it). Past the limit it stops reading at once and hands on with `githubTooLarge`, so
 * the controller answers 413 through the public error filter; the connection closes after that
 * answer, so the rest of the body is never read (review m1).
 */
export function githubRawBody(limit = GITHUB_BODY_LIMIT) {
  return (
    request: GithubRawRequest,
    response: Response,
    next: NextFunction,
  ) => {
    if (request.method !== 'POST') {
      next();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      request.off('data', onData);
      request.off('end', onEnd);
      next();
    };
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) {
        chunks.push(chunk);
        return;
      }
      request.githubTooLarge = true;
      request.body = undefined;
      request.pause();
      // The JSON parser after this reads any unfinished JSON request; a type it doesn't parse
      // makes it pass this one on untouched.
      request.headers['content-type'] = 'application/x-tipme-too-large';
      response.setHeader('Connection', 'close');
      response.once('finish', () => request.destroy());
      finish();
    };
    const onEnd = () => {
      request.body = Buffer.concat(chunks);
      finish();
    };
    request.on('data', onData);
    request.on('end', onEnd);
    request.once('error', (error) => {
      if (!done) {
        done = true;
        next(error);
      }
    });
  };
}
