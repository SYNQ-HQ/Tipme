import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';

/** The permission every referral staff action is audited under. */
export const PERMISSION = 'referrals.manage';

export type Executor = Database | Tx;

export const iso = (value: unknown): string =>
  new Date(value as Date).toISOString();
export const isoOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : iso(value);

/** The handle, else the owned business's name, else null (alias `a` is the attribution). */
export const NAME_SQL = sql`COALESCE(
  (SELECT p.handle FROM profiles p WHERE p.user_id = a.user_id LIMIT 1),
  (SELECT b.name FROM business_managers m JOIN businesses b ON b.id = m.business_id
    WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL
    ORDER BY b.created_at LIMIT 1))`;
export const KIND_SQL = sql`CASE
  WHEN EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = a.user_id) THEN 'person'
  WHEN EXISTS (SELECT 1 FROM business_managers m
                WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL)
    THEN 'business'
  ELSE 'person' END`;
