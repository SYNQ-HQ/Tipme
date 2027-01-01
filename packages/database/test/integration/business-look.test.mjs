import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  businessCoverFor,
  businessLook,
  managedBusinessCover,
  managedPlacePhoto,
  movePhotosToStore,
  placePhotoFor,
  publicBusiness,
  publicLocation,
  removeBusinessCover,
  removePlacePhoto,
  setBusinessCover,
  setBusinessLook,
  setPlaceHours,
  setPlacePhoto,
} from '../../dist/index.js';
import { seedBusiness, seedManager } from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Business Pro's customers' page (ADR-0029): an owner's own cover, colour, welcome, place photos and
// hours. Customers see them only while the business is on Business Pro; what was chosen is kept.

const picture = (label) => ({
  webp: Buffer.from(`RIFF0000WEBPVP8 ${label}`),
  small: Buffer.from(`RIFF0000WEBPVP8 ${label} small`),
});
const HOURS = [...Array(6).fill({ open: '09:00', close: '22:00' }), null];
const ON = { extrasOn: true };
const versionOf = (path) => Number(/\/(\d+)\.webp$/.exec(path)[1]);

/** An in-memory stand-in for the R2 store. */
function memoryStore() {
  const objects = new Map();
  return {
    endpoint: 'memory://',
    objects,
    put: async (key, webp) => void objects.set(key, Buffer.from(webp)),
    get: async (key) => objects.get(key) ?? null,
    remove: async (key) => void objects.delete(key),
  };
}

async function fresh(t, { plan = 'pro', ...business } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const { rows: people } = await database.pool.query(
    'SELECT user_id AS id FROM profiles ORDER BY handle LIMIT 3',
  );
  const [owner, manager, stranger] = people.map(({ id }) => id);
  const seeded = await seedBusiness(database, {
    owner,
    locations: [{ slug: 'yaba' }, { slug: 'ikeja' }],
    ...business,
  });
  const setPlan = (next) =>
    database.pool.query('UPDATE businesses SET plan = $2 WHERE id = $1', [
      seeded.businessId,
      next,
    ]);
  await setPlan(plan);
  const [yaba, ikeja] = seeded.locations;
  return {
    ...database,
    ...seeded,
    setPlan,
    owner,
    manager,
    stranger,
    yaba,
    ikeja,
    place: () => publicLocation(database.db, seeded.slug, 'yaba', ON),
    home: () => publicBusiness(database.db, seeded.slug, ON),
  };
}

test('customers see the colour, welcome, cover, photo and hours an owner saved', async (t) => {
  const { db, owner, businessId, yaba, place, home } = await fresh(t);
  assert.deepEqual(await businessLook(db, owner, businessId), {
    colour: null,
    welcome: null,
    coverPath: null,
    places: [
      { locationId: yaba.id, name: 'YABA', photoPath: null, hours: null },
      {
        locationId: (await businessLook(db, owner, businessId)).places[1]
          .locationId,
        name: 'IKEJA',
        photoPath: null,
        hours: null,
      },
    ],
  });
  const plain = await place();
  assert.equal(plain.look, undefined);
  assert.equal(plain.location.hours, undefined);

  await setBusinessLook(db, owner, businessId, {
    colour: 'leaf',
    welcome: 'Eat well.',
  });
  await setBusinessCover(db, owner, businessId, picture('cover'));
  await setPlacePhoto(db, owner, businessId, yaba.id, picture('yaba'));
  const { slug, look } = await setPlaceHours(
    db,
    owner,
    businessId,
    yaba.id,
    HOURS,
  );
  assert.equal(slug, plain.business.slug);
  assert.deepEqual(look.places[0].hours, HOURS);

  const seen = await place();
  assert.deepEqual(seen.look, {
    colour: 'leaf',
    welcome: 'Eat well.',
    coverPath: `/v1/business-covers/${businessId}/1.webp`,
  });
  assert.deepEqual(seen.location.hours, HOURS);
  assert.equal(seen.location.photoPath, `/v1/place-photos/${yaba.id}/1.webp`);
  const all = await home();
  assert.deepEqual(all.look, seen.look);
  assert.deepEqual(
    all.locations.map(({ photoPath }) => photoPath),
    [seen.location.photoPath, undefined],
  );
  // The switch off: today's pages exactly.
  const off = await publicLocation(db, slug, 'yaba');
  assert.deepEqual(off, plain);
});

test('without Business Pro customers see the plain page, and it all comes back', async (t) => {
  const { db, owner, businessId, yaba, setPlan, place, home } = await fresh(t);
  await setBusinessLook(db, owner, businessId, {
    colour: 'pepper',
    welcome: 'Welcome.',
  });
  const { look } = await setBusinessCover(db, owner, businessId, picture('c'));
  await setPlacePhoto(db, owner, businessId, yaba.id, picture('p'));
  await setPlaceHours(db, owner, businessId, yaba.id, HOURS);
  const before = await place();

  await setPlan('free');
  const plain = await place();
  assert.equal(plain.look, undefined);
  assert.equal(plain.location.hours, undefined);
  assert.equal(plain.location.photoPath, undefined);
  assert.equal((await home()).look, undefined);
  const version = versionOf(look.coverPath);
  assert.equal(await businessCoverFor(db, { businessId, version }), null);
  assert.equal(
    await placePhotoFor(db, { locationId: yaba.id, version: 1 }),
    null,
  );
  // The owner still has everything, and can't change it.
  assert.equal((await businessLook(db, owner, businessId)).colour, 'pepper');
  for (const change of [
    () =>
      setBusinessLook(db, owner, businessId, { colour: 'leaf', welcome: null }),
    () => setBusinessCover(db, owner, businessId, picture('x')),
    () => setPlacePhoto(db, owner, businessId, yaba.id, picture('x')),
    () => setPlaceHours(db, owner, businessId, yaba.id, null),
  ])
    await assert.rejects(change, { code: 'BUSINESS_PRO_REQUIRED' });

  await setPlan('pro');
  assert.deepEqual(await place(), before);
});

test('only an owner of that business can see or change it', async (t) => {
  const database = await fresh(t);
  const { db, owner, manager, stranger, businessId, yaba } = database;
  await seedManager(database, {
    businessId,
    userId: manager,
    locationId: yaba.id,
  });
  const other = await seedBusiness(database, { owner: stranger });
  await database.pool.query("UPDATE businesses SET plan = 'pro'");
  const every = (who, where = businessId, location = yaba.id) => [
    () => businessLook(db, who, where),
    () => setBusinessLook(db, who, where, { colour: 'leaf', welcome: null }),
    () => setBusinessCover(db, who, where, picture('x')),
    () => removeBusinessCover(db, who, where),
    () => managedBusinessCover(db, who, where),
    () => setPlacePhoto(db, who, where, location, picture('x')),
    () => removePlacePhoto(db, who, where, location),
    () => managedPlacePhoto(db, who, where, location),
    () => setPlaceHours(db, who, where, location, HOURS),
  ];
  for (const ask of every(manager))
    await assert.rejects(ask, { code: 'OWNER_REQUIRED' });
  for (const ask of every(stranger))
    await assert.rejects(ask, { code: 'NOT_A_MANAGER' });
  // An owner, naming a place of someone else's business.
  for (const ask of every(owner, businessId, other.locations[0].id).slice(5))
    await assert.rejects(ask, { code: 'NOT_A_MANAGER' });
});

test('a picture’s address works only while it is the one shown', async (t) => {
  const { db, pool, owner, businessId, yaba } = await fresh(t);
  const cover = (version, small) =>
    businessCoverFor(db, { businessId, version, small });
  const photo = (version, small) =>
    placePhotoFor(db, { locationId: yaba.id, version, small });
  await setBusinessCover(db, owner, businessId, picture('one'));
  assert.deepEqual(await cover(1), picture('one').webp);
  assert.deepEqual(await cover(1, true), picture('one').small);
  await setBusinessCover(db, owner, businessId, picture('two'));
  assert.equal(await cover(1), null);
  assert.deepEqual(await cover(2), picture('two').webp);
  const { look } = await removeBusinessCover(db, owner, businessId);
  assert.equal(look.coverPath, null);
  assert.equal(await cover(2), null);
  // An address is never used twice.
  const again = await setBusinessCover(db, owner, businessId, picture('three'));
  assert.equal(versionOf(again.look.coverPath), 3);

  await setPlacePhoto(db, owner, businessId, yaba.id, picture('yaba'));
  assert.deepEqual(await photo(1, true), picture('yaba').small);
  await pool.query(
    'UPDATE business_locations SET closed_at = now() WHERE id = $1',
    [yaba.id],
  );
  assert.equal(await photo(1), null);
  await pool.query(
    "UPDATE businesses SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test'",
  );
  assert.equal(await cover(3), null);
  // Its owner still sees them.
  assert.deepEqual(
    await managedBusinessCover(db, owner, businessId),
    picture('three').webp,
  );
  assert.deepEqual(
    await managedPlacePhoto(db, owner, businessId, yaba.id),
    picture('yaba').webp,
  );
});

test('with a store, the picture goes there and leaves with the one that replaces it', async (t) => {
  const { db, pool, owner, businessId, yaba } = await fresh(t);
  const store = memoryStore();
  await setBusinessCover(db, owner, businessId, picture('one'), store);
  await setBusinessCover(db, owner, businessId, picture('two'), store);
  await setPlacePhoto(db, owner, businessId, yaba.id, picture('p'), store);
  assert.deepEqual(
    [...store.objects.keys()].map((key) => key.split('/')[0]).sort(),
    ['business-covers', 'place-photos'],
  );
  assert.deepEqual(
    await businessCoverFor(db, { businessId, version: 2 }, store),
    picture('two').webp,
  );
  await removeBusinessCover(db, owner, businessId, store);
  await removePlacePhoto(db, owner, businessId, yaba.id, store);
  assert.equal(store.objects.size, 0);

  // Kept in Postgres until a store is switched on, then moved with the other pictures.
  await setBusinessCover(db, owner, businessId, picture('kept'));
  await setPlacePhoto(db, owner, businessId, yaba.id, picture('kept too'));
  assert.equal(await movePhotosToStore(db, store), 2);
  assert.equal(store.objects.size, 2);
  const { rows } = await pool.query(
    'SELECT bytes FROM business_covers UNION ALL SELECT bytes FROM business_place_photos',
  );
  assert.deepEqual(rows, [{ bytes: null }, { bytes: null }]);
});

test('every change is in the audit log, and removing nothing isn’t', async (t) => {
  const { db, pool, owner, businessId, yaba } = await fresh(t);
  await removeBusinessCover(db, owner, businessId);
  await removePlacePhoto(db, owner, businessId, yaba.id);
  await setBusinessLook(db, owner, businessId, {
    colour: 'black',
    welcome: null,
  });
  await setBusinessCover(db, owner, businessId, picture('c'));
  await removeBusinessCover(db, owner, businessId);
  await setPlacePhoto(db, owner, businessId, yaba.id, picture('p'));
  await removePlacePhoto(db, owner, businessId, yaba.id);
  await setPlaceHours(db, owner, businessId, yaba.id, HOURS);
  const { rows } = await pool.query(
    "SELECT action FROM audit_events WHERE action LIKE 'business.%' ORDER BY created_at, action",
  );
  assert.deepEqual(rows.map(({ action }) => action).sort(), [
    'business.cover_removed',
    'business.cover_set',
    'business.hours_set',
    'business.look_set',
    'business.place_photo_removed',
    'business.place_photo_set',
  ]);
});
