import { Module } from '@nestjs/common';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * TipMe Giving (plan 2026-11-26-tipme-giving-phase1). Behind the `giving` switch. Later tasks add
 * their controllers here; each puts `GivingEnabledGuard` first.
 */
@Module({
  providers: [GivingEnabledGuard],
  exports: [GivingEnabledGuard],
})
export class GivingModule {}
