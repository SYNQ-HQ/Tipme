// Slice 2's fixtures for ops-serious-gating.test.mjs: one entry per serious action the slice adds.
// ctx is { q, db: () => database.db, person }; each fixture returns { payload, happened }.
// SEAM(slice 2): add the route and fee actions' fixtures here.
export function givingRouteWired(ctx) {
  void ctx;
  return {};
}
