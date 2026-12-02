/**
 * The cache tag for everything public about one organisation (`/give/<slug>/…`, Task 9). The API's
 * `revalidateGiving` names the organisation after anything a giver sees changes (ruling G-R17).
 * Lower-cased, as slugs are, so a page reached by a mixed-case address shares the tag the API names.
 */
export const givingTag = (slug: string) => `giving:${slug.toLowerCase()}`;
