import { OperationError } from '@tipme/database';
import { CodedHttpException } from '../http/coded.exception.js';

/**
 * The live payments hold refused a new Pro purchase (spec 2026-12-14): it reads as Pro's own "buying
 * isn't open", the answer the page shows while billing is off. Anything else passes through.
 */
export function heldAsBillingOff(error: unknown): never {
  if (error instanceof OperationError && error.code === 'LIVE_PAYMENTS_HELD')
    throw new CodedHttpException(404, 'PRO_BILLING_OFF');
  throw error;
}
