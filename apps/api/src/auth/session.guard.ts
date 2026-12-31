import {
  createParamDecorator,
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { resolveSessionOrLocked } from '@tipme/database';
import type { Request } from 'express';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { readCookie, SESSION_COOKIE } from './cookies.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
  /** When the session ends; a live stream never outlives it. */
  expiresAt?: Date;
}
type AuthedRequest = Request & { auth?: AuthContext };

const WHEN_LOCKED = 'auth:when-locked';
/**
 * A route a locked browser may still use (ADR-0026): signing out, and what opens it. Every other
 * route behind the session guard answers 423 BROWSER_LOCKED.
 */
export const AllowWhenLocked = () => SetMetadata(WHEN_LOCKED, true);

/** Requires a live session cookie that isn't locked; attaches `request.auth`. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = readCookie(request, SESSION_COOKIE);
    const session = token
      ? await resolveSessionOrLocked(this.database.db, token, new Date())
      : null;
    if (!session) throw new CodedHttpException(401, 'UNAUTHENTICATED');
    const { locked, ...auth } = session;
    if (
      locked &&
      this.reflector.getAllAndOverride<boolean | undefined>(WHEN_LOCKED, [
        context.getHandler(),
        context.getClass(),
      ]) !== true
    )
      throw new CodedHttpException(423, 'BROWSER_LOCKED');
    request.auth = auth;
    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const auth = context.switchToHttp().getRequest<AuthedRequest>().auth;
    if (!auth) throw new CodedHttpException(401, 'UNAUTHENTICATED');
    return auth;
  },
);
