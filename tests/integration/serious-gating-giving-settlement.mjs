// Slice 3's fixtures for ops-serious-gating.test.mjs: one entry per serious action the slice adds.
// ctx is { q, db: () => database.db, person }; each fixture returns { payload, happened }.
// SEAM(slice 3): add the settlement and fee actions' fixtures here.
export function givingSettlementWired(ctx) {
  void ctx;
  return {};
}
