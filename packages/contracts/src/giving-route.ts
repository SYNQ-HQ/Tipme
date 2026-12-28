// Slice 2's DTOs and schemas (Giving phase 2, the direct route and route switching).
import { z } from 'zod';

export type GivingDirectAccountState =
  'none' | 'setting_up' | 'needs_action' | 'ready' | 'unavailable';

export interface GivingRouteView {
  route: 'direct' | 'collect';
  takingGifts: boolean;
  notTakingReason:
    | 'not_verified'
    | 'collect_off'
    | 'route_unavailable'
    | 'owner_closed'
    | 'account_not_ready'
    | null;
  /** Null on You collect with no merchant account. */
  directAccount: {
    state: GivingDirectAccountState;
    requirementsDue: number;
  } | null;
  /** The viewer is the owner and the copy can set one up. */
  canSetUp: boolean;
}

export interface GivingDirectAccountStart {
  state: GivingDirectAccountState;
  onboardingUrl?: string;
}

const routeSchema = z.enum(['direct', 'collect']);
const reasonSchema = z.string().trim().min(1).max(500);

export const opsGivingRouteSwitchSchema = z
  .object({ to: routeSchema, reason: reasonSchema })
  .strict();
export type OpsGivingRouteSwitchInput = z.infer<
  typeof opsGivingRouteSwitchSchema
>;

export const opsGivingDefaultRouteSchema = z
  .object({ route: routeSchema, reason: reasonSchema })
  .strict();
export type OpsGivingDefaultRouteInput = z.infer<
  typeof opsGivingDefaultRouteSchema
>;

export interface OpsOrgAccount {
  status: string;
  chargesEnabled: boolean;
  manualPayouts: boolean;
  requirementsDue: number;
}

/** Staff ids are shown masked as `…<last 6>`, as the settings page does. */
export interface OpsGivingRoutePanel {
  route: 'direct' | 'collect';
  takingGifts: boolean;
  notTakingReason: GivingRouteView['notTakingReason'];
  collectOn: boolean;
  ready: { direct: boolean; collect: boolean };
  /** Shown apart. */
  accounts: {
    merchant: OpsOrgAccount | null;
    receiveOnly: OpsOrgAccount | null;
  };
  pending: {
    requestId: string;
    to: 'direct' | 'collect';
    createdAt: string;
  } | null;
  switches: {
    id: string;
    from: 'direct' | 'collect';
    to: 'direct' | 'collect';
    reason: string;
    requestedBy: string;
    approvedBy: string | null;
    at: string;
  }[];
}

export interface OpsGivingDefaultRoute {
  route: 'direct' | 'collect';
  collectOn: boolean;
  history: { route: 'direct' | 'collect'; at: string; reason: string }[];
}
