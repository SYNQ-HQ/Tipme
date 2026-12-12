import { seedOrganisation } from '../../packages/database/test/integration/giving-fixtures.mjs';

// Slice 2's fixtures for ops-serious-gating.test.mjs: one entry per serious action the slice adds.
// ctx is { q, db: () => database.db, person }; each fixture returns { payload, happened }.
export function givingRouteWired(ctx) {
  const { q } = ctx;
  const pool = { query: (text, values) => q(text, values) };
  return {
    // A verified organisation on You collect, with a ready merchant account on the pretend provider.
    'giving_route.switch': async () => {
      const { organisationId } = await seedOrganisation(pool, {
        route: 'collect',
      });
      return {
        payload: { organisationId, to: 'direct', provider: 'mock' },
        happened: async () =>
          (
            await q(
              `SELECT giving_route FROM giving_organisations WHERE id = $1`,
              [organisationId],
            )
          )[0].giving_route === 'direct',
      };
    },
  };
}
