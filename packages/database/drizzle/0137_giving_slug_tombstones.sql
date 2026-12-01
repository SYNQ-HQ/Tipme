-- A category's slug row in giving_slugs no longer points at the category by key: after an organisation
-- is verified, deleting a category keeps its slug taken (printed codes never break; ruling G-R31).
ALTER TABLE "giving_slugs" DROP CONSTRAINT "giving_slugs_category_org";
