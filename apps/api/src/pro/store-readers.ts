import type { Provider } from '@nestjs/common';
import { isProductionCopy } from '@tipme/observability';
import { storeReaders, type StoreReaders } from '@tipme/payments';
import { API_CONFIG, type ApiConfig } from '../config.js';

export const STORE_READERS_TOKEN = Symbol('STORE_READERS');

/** Apple and Google, each null where this copy has no key for it. A broken key stops the start. */
export const storeReadersProvider: Provider<StoreReaders> = {
  provide: STORE_READERS_TOKEN,
  inject: [API_CONFIG],
  useFactory: (config: ApiConfig) => storeReaders(config),
};

/** Whether a tester's purchase counts for this page: everywhere but production, and there by name. */
export const testPurchasesCountFor = (
  config: Pick<
    ApiConfig,
    'DEPLOYMENT_MODE' | 'NODE_ENV' | 'STORE_TEST_HANDLES'
  >,
  handleLower: string | null,
): boolean =>
  !isProductionCopy(config) ||
  (handleLower !== null && config.STORE_TEST_HANDLES.includes(handleLower));
