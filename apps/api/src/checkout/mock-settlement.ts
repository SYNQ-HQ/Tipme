import type { findCheckoutByReference } from '@tipme/database';
import type { Logger } from '@tipme/observability';
import {
  mockProviderFee,
  planScenario,
  runScenario,
  type MockProvider,
  type Scenario,
} from '@tipme/payments';
import type { Request } from 'express';

/** This API's webhook address, on its own listening socket and never the request's Host header. */
export function mockWebhookUrl(request: Request): string {
  const local = request.socket.localAddress ?? '127.0.0.1';
  const host = local.includes(':') ? `[${local}]` : local;
  return `http://${host}:${request.socket.localPort}/v1/webhooks/mock`;
}

type Checkout = NonNullable<
  Awaited<ReturnType<typeof findCheckoutByReference>>
>;

/**
 * Plays a pretend tip payment's outcome as signed webhooks to this API, as a real provider would.
 * Only the first outcome plays; a repeat (back button, double tap) does nothing.
 */
export async function settleMockTip(o: {
  provider: MockProvider;
  reference: string;
  checkout: Checkout;
  outcome: Scenario;
  webhookUrl: string;
  secret: string;
  logger: Logger;
}): Promise<void> {
  const { provider, reference, checkout, outcome, webhookUrl, secret } = o;
  if (!(await provider.chooseScenario(reference, outcome))) return;
  const plan = planScenario(outcome, {
    reference,
    attemptId: checkout.attemptId,
    amountMinor: checkout.chargeMinor,
    currency: checkout.currency,
    feeMinor: mockProviderFee(checkout.chargeMinor),
  });
  const deliver = (part: typeof plan) =>
    runScenario({ plan: part, webhookUrl, secret });
  const settle = () => provider.settle(reference);
  if (outcome === 'pending-then-succeed') {
    // Return after the first message so the supporter sees "waiting"; the rest follows.
    await deliver(plan.slice(0, 1));
    void deliver(plan.slice(1))
      .then(settle)
      .catch(() => o.logger.warn({ event: 'mock_checkout.delivery_failed' }));
    return;
  }
  await deliver(plan);
  await settle();
}
