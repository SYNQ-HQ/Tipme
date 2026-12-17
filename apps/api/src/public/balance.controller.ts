import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import {
  publicApiBalanceSchema,
  type PublicApiBalance,
  type PublicApiData,
} from '@tipme/contracts';
import { apiBalanceOf, testAvailableMinor } from '@tipme/database';
import { DatabaseProvider } from '../infra/database.js';
import { PublicAccess, PublicResponse, type PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';

/**
 * The key owner's balance, read only (spec "First public routes"; step 4). Live: the dashboard's own
 * balance of their page. Test: what their test tips would have given them; nothing waits or is held.
 */
@Controller('v1')
export class PublicBalanceController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get('balance')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['balance:read'], kinds: ['secret'] })
  @PublicResponse(publicApiBalanceSchema)
  async read(
    @Req() request: PublicRequest,
  ): Promise<PublicApiData<PublicApiBalance>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    if (key.mode === 'test') {
      const available = await testAvailableMinor(this.database.db, key.userId);
      return {
        data: {
          object: 'balance',
          mode: 'test',
          currency: 'NGN',
          available: available.toString(),
          waiting: '0',
          held: '0',
        },
      };
    }
    const balance = await apiBalanceOf(this.database.db, key.userId);
    return {
      data: {
        object: 'balance',
        mode: 'live',
        currency: 'NGN',
        available: balance.availableMinor.toString(),
        waiting: balance.waitingMinor.toString(),
        held: balance.heldMinor.toString(),
      },
    };
  }
}
