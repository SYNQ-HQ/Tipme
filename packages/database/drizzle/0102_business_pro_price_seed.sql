-- Business Pro (plan Task A1): the launch price, ₦5,000 a month (500,000 kobo), plan 'business'.
-- (Was ₦7,000 until the owner's decision of 22 Dec 2026. Edited for NEW databases only: a database
-- that already ran this file keeps its own row, and staff change its price in Ops.)
-- Set by the owner, not by a staff member here. The personal price is not touched.
INSERT INTO pro_prices (id, amount_minor, currency, effective_from, set_by, approved_by, plan, reason, created_at)
VALUES ('00000000-0000-4000-8000-000000700000', 500000, 'NGN', now(), NULL, NULL, 'business',
  'Launch price (owner’s decision, 22 Dec 2026)', now());
