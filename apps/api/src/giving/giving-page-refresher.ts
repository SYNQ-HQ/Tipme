import { Inject, Injectable } from '@nestjs/common';
import { givingSlugOf } from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { DatabaseProvider } from '../infra/database.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { LOGGER } from '../tokens.js';

/**
 * After a Giving write commits, tells the web its cached `/give/<slug>/...` pages changed (Task 8,
 * ruling G-R17). Best effort and never awaited by the caller's answer: a lookup or send that fails
 * is logged, and the page is at worst stale until its cache expires.
 */
@Injectable()
export class GivingPageRefresher {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** For a write that knows only the organisation's id. */
  refresh(organisationId: string): void {
    void givingSlugOf(this.database.db, organisationId)
      .then((slug) => {
        if (slug) this.revalidator.revalidateGiving(slug);
      })
      .catch(() =>
        this.logger.warn({ event: 'giving.revalidate_lookup_failed' }),
      );
  }

  /** For a write whose answer already carries the slug. */
  refreshSlug(slug: string): void {
    this.revalidator.revalidateGiving(slug);
  }
}
