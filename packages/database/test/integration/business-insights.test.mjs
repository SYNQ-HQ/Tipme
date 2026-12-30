import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  businessNotes,
  businessWeek,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  locationInsights,
  markAttemptInitiated,
  recordProviderEvent,
  noteTipOf,
  setShareAmounts,
} from '../../dist/index.js';
import {
  leaveMember,
  seedBusiness,
  seedManager,
  seedMember,
} from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe for businesses, PR B7: what the business sees. The privacy core: every number below 3 is
// "fewer than 3", no naira unless the person shares them, no supporter, message, time or reference.

const [ADA, TOBI] = DEMO_PROFILES;
const lagos = (iso) => new Date(`${iso}+01:00`);
// ISO week 2026-W42: Monday 12 October to Sunday 18 October 2026, Lagos.
const WEEK = '2026-W42';

/** Every `Shown` in a response: either 0, or at least 3. 1 and 2 never leave as numbers. */
function shownNumbers(value, found = []) {
  if (Array.isArray(value)) value.forEach((item) => shownNumbers(item, found));
  else if (value && typeof value === 'object') {
    if (
      'fewerThan' in value ||
      ('n' in value && Object.keys(value).length === 1)
    )
      found.push(value);
    else Object.values(value).forEach((item) => shownNumbers(item, found));
  }
  return found;
}

/**
 * Works out what a business could by subtraction: every split of the location total that fits the
 * rows shown (a "fewer than 3" is 1 or 2; a hidden count is at least 3, at least the notes it shows,
 * and at most the smallest count still shown, since the smallest are hidden first). Fails when any
 * withheld person's count comes out as only one possible value.
 */
function assertNobodyWorkedOut(result) {
  const shownN = (shown) => ('n' in shown ? shown.n : null);
  const people = result.people;
  const withheld = people.filter((person) => shownN(person.tips) === null);
  if (withheld.length === 0) return;
  const visible = people.filter((person) => shownN(person.tips) !== null);
  const total = shownN(result.tips);
  const smallestShown = visible.length
    ? Math.min(...visible.map((person) => person.tips.n))
    : Infinity;
  // With the total under 3, it is 1 or 2.
  const totals = total === null ? [1, 2] : [total];
  const ranges = withheld.map((person) => {
    const notes = shownN(person.notes) ?? 0;
    return 'fewerThan' in person.tips
      ? [Math.max(1, notes), 2]
      : [Math.max(3, notes), smallestShown];
  });
  const possible = withheld.map(() => new Set());
  for (const t of totals) {
    const rest = t - visible.reduce((sum, person) => sum + person.tips.n, 0);
    const walk = (i, left, chosen) => {
      if (i === ranges.length) {
        if (left === 0) chosen.forEach((value, j) => possible[j].add(value));
        return;
      }
      const [low, high] = ranges[i];
      for (let v = low; v <= Math.min(high, left); v += 1)
        walk(i + 1, left - v, [...chosen, v]);
    };
    walk(0, rest, []);
  }
  withheld.forEach((person, i) =>
    assert.ok(
      possible[i].size >= 2,
      `${person.shownName}'s count can be worked out by subtraction: ${[...possible[i]]}`,
    ),
  );
}

test('what the business sees', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** A live page of its own for a person who isn't one of the demo pages. */
  const seedPage = async (handle, displayName) => {
    const userId = randomUUID();
    const profileId = randomUUID();
    await q(`INSERT INTO users (id, phone_e164) VALUES ($1, $2)`, [
      userId,
      `+23480${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    ]);
    await q(
      `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, visibility, status, page_state)
       VALUES ($1, $2, $3, $3, $4, 'public', 'active', 'live')`,
      [profileId, userId, handle, displayName],
    );
    return { userId, profileId, handle };
  };

  /** A tip paid at `at`, made at a business through `memberId`. */
  const paid = async (
    handle,
    memberId,
    at,
    { label, message, tipMinor = 200000n } = {},
  ) => {
    const before = new Date(at.getTime() - 60_000);
    const quote = await createQuote(db, {
      handle,
      tipMinor,
      currency: 'NGN',
      now: before,
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      payerDisplayLabel: label,
      message,
      businessMemberId: memberId,
      now: before,
    });
    const reference = `mock_pay_${randomUUID()}`;
    await markAttemptInitiated(db, {
      attemptId: intent.attemptId,
      provider: 'mock',
      providerReference: reference,
    });
    await recordProviderEvent(db, {
      provider: 'mock',
      providerEventId: `evt_${randomUUID()}`,
      eventType: 'payment.succeeded',
      attemptId: intent.attemptId,
      providerReference: reference,
      amountMinor: tipMinor,
      currency: 'NGN',
      providerFeeMinor: quote.breakdown.providerFeeMinor,
      signatureVerified: true,
      payload: {},
      now: at,
    });
    return {
      tipId: intent.tipId,
      reference,
      net: quote.breakdown.recipientNetMinor,
    };
  };
  const note = async (tip, memberId, { tags = ['friendly'], body } = {}) =>
    q(
      `INSERT INTO business_notes (tip_id, member_id, tags, body) VALUES ($1, $2, $3, $4)`,
      [tip.tipId, memberId, tags, body ?? null],
    );
  const report = (tip, outcome) =>
    q(
      `INSERT INTO business_note_flags (tip_id, reported_at, reported_by, reason, reviewed_at, outcome)
       VALUES ($1, now(), 'member', 'abusive', $2, $3)`,
      [tip.tipId, outcome ? new Date() : null, outcome ?? null],
    );

  /** A verified business with VI and Ikoyi, owned by Ada; Tobi and two more pages work at VI. */
  const setUp = async () => {
    await database.fresh();
    const business = await seedBusiness(database, {
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'ikoyi', name: 'Ikoyi' },
      ],
    });
    const [vi, ikoyi] = business.locations;
    const chioma = await seedPage('chioma', 'Chioma Eze');
    const emeka = await seedPage('emeka', 'Emeka Obi');
    const member = async (profileId, shownName, locationId = vi.id) =>
      (await seedMember(database, { locationId, profileId, shownName }))
        .memberId;
    return {
      businessId: business.businessId,
      vi: vi.id,
      ikoyi: ikoyi.id,
      chioma,
      emeka,
      tobiMember: await member(TOBI.id, 'Tobi'),
      adaMember: await member(ADA.id, 'Ada'),
      chiomaMember: await member(chioma.profileId, 'Chioma'),
      emekaMember: await member(emeka.profileId, 'Emeka'),
    };
  };
  const insights = (s, week = WEEK, locationId = s.vi, user = ADA.userId) =>
    locationInsights(db, user, s.businessId, { locationId, week });
  const notes = (s, week = WEEK, locationId = s.vi, user = ADA.userId) =>
    businessNotes(db, user, s.businessId, { locationId, week });
  const row = (result, shownName) =>
    result.people.find((person) => person.shownName === shownName);

  await t.test(
    'counts per person; 1 and 2 read as fewer than 3, 0 as 0',
    async () => {
      const s = await setUp();
      const tobiTips = [];
      for (const day of ['12', '13', '14'])
        tobiTips.push(
          await paid('tobi', s.tobiMember, lagos(`2026-10-${day}T12:00:00`)),
        );
      await paid('ada', s.adaMember, lagos('2026-10-13T12:00:00'));
      await paid('ada', s.adaMember, lagos('2026-10-14T12:00:00'));
      const chiomaTip = await paid(
        'chioma',
        s.chiomaMember,
        lagos('2026-10-14T13:00:00'),
      );
      await note(tobiTips[0], s.tobiMember, { tags: ['friendly', 'fast'] });
      await note(tobiTips[1], s.tobiMember);
      await note(tobiTips[2], s.tobiMember);
      await note(chiomaTip, s.chiomaMember, { tags: ['made_my_day'] });

      const result = await insights(s);
      assert.equal(result.week, WEEK);
      assert.equal(result.locationId, s.vi);
      assert.deepEqual(result.tips, { n: 6 });
      assert.deepEqual(
        result.people.map((person) => person.shownName),
        // Three or more first; then everyone under 3 together, by name, so the order never ranks
        // two people whose counts the business may not see.
        ['Tobi', 'Ada', 'Chioma'],
      );
      assert.deepEqual(row(result, 'Tobi'), {
        memberId: s.tobiMember,
        shownName: 'Tobi',
        left: false,
        tips: { n: 3 },
        notes: { n: 3 },
        tags: {
          friendly: { n: 3 },
          fast: { fewerThan: 3 },
          extra_mile: { n: 0 },
          great_advice: { n: 0 },
          made_my_day: { n: 0 },
        },
      });
      assert.deepEqual(row(result, 'Ada').tips, { fewerThan: 3 });
      assert.deepEqual(row(result, 'Ada').notes, { n: 0 });
      assert.deepEqual(row(result, 'Chioma').tips, { fewerThan: 3 });
      assert.deepEqual(row(result, 'Chioma').notes, { fewerThan: 3 });
      assert.deepEqual(row(result, 'Chioma').tags.made_my_day, {
        fewerThan: 3,
      });
      // Ada and Chioma: 3 left over, as 1 + 2 or 2 + 1, so neither can be worked out.
      assertNobodyWorkedOut(result);
      // Emeka works there but had no tips this week: no row.
      assert.equal(row(result, 'Emeka'), undefined);
      for (const shown of shownNumbers(result))
        assert.ok(
          'fewerThan' in shown || shown.n === 0 || shown.n >= 3,
          `a group under 3 left as a number: ${JSON.stringify(shown)}`,
        );

      // A location with no tips this week: 0, no people.
      const empty = await insights(s, WEEK, s.ikoyi);
      assert.deepEqual(empty.tips, { n: 0 });
      assert.deepEqual(empty.people, []);
      assert.equal(empty.busiest, undefined);
      assert.equal(empty.topTag, undefined);
    },
  );

  await t.test(
    'one person under 3 can never be worked out by subtraction: smaller rows are hidden too, or only the total shows',
    async () => {
      const at = (n, hour) =>
        Array.from({ length: n }, (_, i) =>
          lagos(
            `2026-10-${String(12 + (i % 6)).padStart(2, '0')}T${hour}:0${i % 6}:00`,
          ),
        );
      const tipsFor = async (handle, memberId, n, hour) => {
        for (const when of at(n, hour)) await paid(handle, memberId, when);
      };

      // Ada 5, Tobi 4, Chioma 1: 10 in all. Showing Ada and Tobi would leave 10 - 9 = 1 for
      // Chioma. Tobi (the next smallest) is hidden too; Tobi shares, and the amount goes with it.
      let s = await setUp();
      await tipsFor('ada', s.adaMember, 5, '10');
      await tipsFor('tobi', s.tobiMember, 4, '11');
      await tipsFor('chioma', s.chiomaMember, 1, '12');
      await setShareAmounts(db, TOBI.userId, s.tobiMember, true);
      let result = await insights(s);
      assert.deepEqual(result.tips, { n: 10 });
      assert.deepEqual(row(result, 'Ada').tips, { n: 5 });
      assert.deepEqual(row(result, 'Tobi').tips, { hidden: true });
      assert.equal(row(result, 'Tobi').amountMinor, undefined);
      assert.deepEqual(row(result, 'Chioma').tips, { fewerThan: 3 });
      assert.equal(result.peopleHidden, undefined);
      assertNobodyWorkedOut(result);

      // Ada 5, Tobi 3, Chioma 1: hiding Tobi still gives it away (9 - 5 = 4 = 3 + 1), and so
      // would hiding everyone, so only the location total shows.
      s = await setUp();
      await tipsFor('ada', s.adaMember, 5, '10');
      await tipsFor('tobi', s.tobiMember, 3, '11');
      await tipsFor('chioma', s.chiomaMember, 1, '12');
      result = await insights(s);
      assert.deepEqual(result.tips, { n: 9 });
      assert.deepEqual(result.people, []);
      assert.equal(result.peopleHidden, true);
      assert.doesNotMatch(JSON.stringify(result), /Chioma|Tobi|Ada/);

      // Two people under 3 with 1 each and Tobi on 3: 5 - 3 = 2 can only be 1 + 1.
      s = await setUp();
      await tipsFor('tobi', s.tobiMember, 3, '11');
      await tipsFor('ada', s.adaMember, 1, '10');
      await tipsFor('chioma', s.chiomaMember, 1, '12');
      result = await insights(s);
      assert.deepEqual(result.people, []);
      assert.equal(result.peopleHidden, true);

      // A total under 3 shared by two people: it can only be 1 each.
      s = await setUp();
      await tipsFor('ada', s.adaMember, 1, '10');
      await tipsFor('chioma', s.chiomaMember, 1, '12');
      result = await insights(s);
      assert.deepEqual(result.tips, { fewerThan: 3 });
      assert.deepEqual(result.people, []);
      assert.equal(result.peopleHidden, true);
    },
  );

  await t.test(
    'amounts appear only for a person who shares them and has at least 3 tips',
    async () => {
      const s = await setUp();
      const nets = [];
      for (const day of ['12', '13', '14', '15', '16'])
        nets.push(
          (
            await paid('tobi', s.tobiMember, lagos(`2026-10-${day}T12:00:00`), {
              tipMinor: 300000n,
            })
          ).net,
        );
      for (const day of ['12', '13', '14', '15'])
        await paid('chioma', s.chiomaMember, lagos(`2026-10-${day}T15:00:00`));
      await paid('ada', s.adaMember, lagos('2026-10-13T12:00:00'));
      await paid('ada', s.adaMember, lagos('2026-10-14T12:00:00'));

      // By default nobody shares: no amount anywhere in the response.
      const before = await insights(s);
      for (const person of before.people)
        assert.equal(person.amountMinor, undefined, person.shownName);
      assert.doesNotMatch(JSON.stringify(before), /amount/i);

      // Tobi (5 tips) and Ada (2 tips) turn sharing on; Chioma (4 tips) doesn't.
      const shared = await setShareAmounts(db, TOBI.userId, s.tobiMember, true);
      assert.equal(shared.shareAmounts, true);
      assert.equal(shared.memberId, s.tobiMember);
      assert.equal(
        shared.staffCodePath,
        `/b/${(await q(`SELECT slug FROM businesses`))[0].slug}/vi/tobi`,
      );
      await setShareAmounts(db, ADA.userId, s.adaMember, true);
      const after = await insights(s);
      assertNobodyWorkedOut(after);
      // Ada's 2 needs Chioma's 4 hidden too (otherwise 11 - 5 - 4 = 2).
      assert.deepEqual(row(after, 'Chioma').tips, { hidden: true });
      const total = nets.reduce((sum, net) => sum + net, 0n);
      // The net of each tip: the same figure the person's own Tips list shows.
      assert.equal(row(after, 'Tobi').amountMinor, total.toString());
      assert.equal(row(after, 'Ada').amountMinor, undefined);
      assert.equal(row(after, 'Chioma').amountMinor, undefined);

      // Off again: gone at once.
      const off = await setShareAmounts(db, TOBI.userId, s.tobiMember, false);
      assert.equal(off.shareAmounts, false);
      assert.equal(row(await insights(s), 'Tobi').amountMinor, undefined);

      // Only the person themselves can choose: someone else's membership is not found.
      await assert.rejects(
        setShareAmounts(db, ADA.userId, s.tobiMember, true),
        (error) => error.code === 'NO_MEMBERSHIP',
      );
      // A membership that ended can't be changed either.
      await leaveMember(database, s.chiomaMember);
      await assert.rejects(
        setShareAmounts(db, s.chioma.userId, s.chiomaMember, true),
        (error) => error.code === 'NO_MEMBERSHIP',
      );
    },
  );

  await t.test(
    'busiest hours and top tag only from groups of 3 or more',
    async () => {
      const s = await setUp();
      // Two tips on Friday 16 Oct around 8 pm, one on Wednesday: no window has 3.
      const friday = [
        await paid('tobi', s.tobiMember, lagos('2026-10-16T20:10:00')),
        await paid('ada', s.adaMember, lagos('2026-10-16T20:50:00')),
      ];
      const wednesday = await paid(
        'chioma',
        s.chiomaMember,
        lagos('2026-10-14T09:00:00'),
      );
      await note(friday[0], s.tobiMember, { tags: ['friendly'] });
      await note(friday[1], s.adaMember, { tags: ['friendly'] });
      let result = await insights(s);
      assert.equal(result.busiest, undefined);
      // Two visible notes: no top tag.
      assert.equal(result.topTag, undefined);

      // A third on Friday at 9:40 pm: the 8–10 pm window has 3.
      friday.push(
        await paid('chioma', s.chiomaMember, lagos('2026-10-16T21:40:00')),
      );
      await note(friday[2], s.chiomaMember, { tags: ['fast'] });
      await note(wednesday, s.chiomaMember, { tags: ['fast', 'friendly'] });
      result = await insights(s);
      // Day 5 is Friday (0 is Sunday, as JavaScript's getDay); hours are Lagos time.
      assert.deepEqual(result.busiest, { day: 5, fromHour: 20, toHour: 22 });
      // Four visible notes, three of them say Friendly.
      assert.deepEqual(result.topTag, { tag: 'friendly', percent: 75 });

      // Three notes, but the most-used tag is on only 1 of them: a share of under 3 isn't shown.
      const t2 = await setUp();
      const spread = [
        await paid('tobi', t2.tobiMember, lagos('2026-10-12T10:00:00')),
        await paid('ada', t2.adaMember, lagos('2026-10-13T10:00:00')),
        await paid('chioma', t2.chiomaMember, lagos('2026-10-14T10:00:00')),
      ];
      await note(spread[0], t2.tobiMember, { tags: ['friendly'] });
      await note(spread[1], t2.adaMember, { tags: ['fast'] });
      await note(spread[2], t2.chiomaMember, { tags: ['made_my_day'] });
      assert.equal((await insights(t2)).topTag, undefined);
    },
  );

  await t.test(
    'a person who left: their tips count in the location total; no row, no name, no notes',
    async () => {
      const s = await setUp();
      const chiomaTips = [];
      for (const day of ['12', '13', '14'])
        chiomaTips.push(
          await paid(
            'chioma',
            s.chiomaMember,
            lagos(`2026-10-${day}T12:00:00`),
          ),
        );
      for (const tip of chiomaTips)
        await note(tip, s.chiomaMember, { body: 'Chioma was lovely' });
      for (const day of ['12', '13', '14'])
        await paid('tobi', s.tobiMember, lagos(`2026-10-${day}T18:00:00`));
      await setShareAmounts(db, s.chioma.userId, s.chiomaMember, true);
      await leaveMember(database, s.chiomaMember);

      const result = await insights(s);
      assert.deepEqual(result.tips, { n: 6 });
      assert.deepEqual(
        result.people.map((person) => person.shownName),
        ['Tobi'],
      );
      const json = JSON.stringify([result, await notes(s)]);
      assert.doesNotMatch(json, /Chioma/);
      assert.doesNotMatch(json, new RegExp(s.chiomaMember));
      assert.deepEqual(await notes(s), []);
      // Their notes no longer feed the top tag either.
      assert.equal(result.topTag, undefined);
    },
  );

  await t.test(
    'reported and removed notes are not shown; restored are',
    async () => {
      const s = await setUp();
      const tips = [];
      for (const [day, hour] of [
        ['12', '10'],
        ['13', '11'],
        ['14', '12'],
        ['15', '13'],
      ])
        tips.push(
          await paid(
            'tobi',
            s.tobiMember,
            lagos(`2026-10-${day}T${hour}:00:00`),
          ),
        );
      await note(tips[0], s.tobiMember, { body: 'Shown as written' });
      await note(tips[1], s.tobiMember, { body: 'Reported, waiting' });
      await note(tips[2], s.tobiMember, { body: 'Reported, removed' });
      await note(tips[3], s.tobiMember, { body: 'Reported, restored' });
      await report(tips[1]);
      await report(tips[2], 'removed');
      await report(tips[3], 'restored');

      const list = await notes(s);
      assert.deepEqual(
        list.map((entry) => entry.body),
        // Newest date first.
        ['Reported, restored', 'Shown as written'],
      );
      assert.deepEqual(list[1], {
        tipId: list[1].tipId,
        shownName: 'Tobi',
        date: '2026-10-12',
        tags: ['friendly'],
        body: 'Shown as written',
        reported: false,
      });
      // Hidden notes don't count anywhere either.
      assert.deepEqual(row(await insights(s), 'Tobi').notes, { fewerThan: 3 });
    },
  );

  await t.test(
    'no response field ever carries payer_display_label, a tip message, a time, an amount of a single tip or a reference',
    async () => {
      const s = await setUp();
      const tips = [];
      for (const day of ['12', '13', '14'])
        tips.push(
          await paid('tobi', s.tobiMember, lagos(`2026-10-${day}T20:14:00`), {
            label: 'Chioma Secretname',
            message: 'secret private words',
            tipMinor: 345600n,
          }),
        );
      for (const tip of tips)
        await note(tip, s.tobiMember, { body: 'Kind and quick' });
      const json = JSON.stringify([await insights(s), await notes(s)]);
      assert.doesNotMatch(json, /Secretname/);
      assert.doesNotMatch(json, /secret private words/);
      // No times: no "T20:14", no "20:14", no ISO instant.
      assert.doesNotMatch(json, /\d{2}:\d{2}/);
      assert.doesNotMatch(json, /\d{4}-\d{2}-\d{2}T/);
      // No single tip's amount, gross or net, and no total either (nobody shares).
      assert.doesNotMatch(json, /345600/);
      for (const tip of tips) {
        assert.doesNotMatch(json, new RegExp(tip.net.toString()));
        assert.doesNotMatch(json, new RegExp(tip.reference));
        // A tip's id is a time-ordered UUID (v7): its first 48 bits are the moment the tip was
        // started, so it would give away the time. The business gets an unrelated reference.
        assert.doesNotMatch(json, new RegExp(tip.tipId));
        assert.doesNotMatch(json, new RegExp(tip.tipId.slice(0, 13)));
      }
      const list = await notes(s);
      assert.equal(list.length, 3);
      assert.equal(new Set(list.map((entry) => entry.tipId)).size, 3);
      for (const entry of list)
        assert.deepEqual(Object.keys(entry).sort(), [
          'body',
          'date',
          'reported',
          'shownName',
          'tags',
          'tipId',
        ]);
    },
  );

  await t.test(
    'a note reference leads back to its tip only within its own business',
    async () => {
      const s = await setUp();
      const tip = await paid(
        'tobi',
        s.tobiMember,
        lagos('2026-10-14T12:00:00'),
      );
      await note(tip, s.tobiMember);
      const [shown] = await notes(s);
      assert.equal(await noteTipOf(db, s.businessId, shown.tipId), tip.tipId);
      const other = await seedBusiness(database, { owner: s.chioma.userId });
      assert.equal(await noteTipOf(db, other.businessId, shown.tipId), null);
      assert.equal(await noteTipOf(db, s.businessId, tip.tipId), null);
      assert.equal(await noteTipOf(db, s.businessId, 'not-a-ref'), null);
    },
  );

  await t.test('the week boundary is Monday 00:00 Lagos', async () => {
    const s = await setUp();
    // Sunday 18 Oct 23:59 Lagos is 22:59 UTC: still W42.
    const sunday = await paid(
      'tobi',
      s.tobiMember,
      lagos('2026-10-18T23:59:00'),
    );
    // Monday 19 Oct 00:30 Lagos is Sunday 23:30 UTC: W43, dated the 19th.
    const monday = await paid(
      'tobi',
      s.tobiMember,
      lagos('2026-10-19T00:30:00'),
    );
    await note(sunday, s.tobiMember);
    await note(monday, s.tobiMember);
    assert.deepEqual((await insights(s, '2026-W42')).tips, { fewerThan: 3 });
    assert.deepEqual(
      (await notes(s, '2026-W42')).map((entry) => entry.date),
      ['2026-10-18'],
    );
    assert.deepEqual(
      (await notes(s, '2026-W43')).map((entry) => entry.date),
      ['2026-10-19'],
    );
    // A week that doesn't exist is bad input.
    await assert.rejects(
      insights(s, '2026-W54'),
      (error) => error.code === 'INVALID_INPUT',
    );
    await assert.rejects(
      notes(s, '2026-W00'),
      (error) => error.code === 'INVALID_INPUT',
    );
  });

  await t.test(
    'rehearsal pages are left out, as on every dashboard',
    async () => {
      const s = await setUp();
      for (const day of ['12', '13', '14'])
        await paid('emeka', s.emekaMember, lagos(`2026-10-${day}T12:00:00`));
      await q(`UPDATE profiles SET rehearsal_run_id = $2 WHERE id = $1`, [
        s.emeka.profileId,
        randomUUID(),
      ]);
      const result = await insights(s);
      assert.deepEqual(result.tips, { n: 0 });
      assert.deepEqual(result.people, []);
    },
  );

  await t.test(
    "the business's naira total: 3 tips across the business, never one person's amount by subtraction",
    async () => {
      const s = await setUp();
      const week = (user = ADA.userId) =>
        businessWeek(db, user, s.businessId, { week: WEEK });
      const sum = (tips) => tips.reduce((all, tip) => all + tip.net, 0n);
      const all = [];
      const pay = async (handle, memberId, at, options) => {
        const tip = await paid(handle, memberId, lagos(at), options);
        all.push(tip);
        return tip;
      };
      const tobi = [
        await pay('tobi', s.tobiMember, '2026-10-12T12:00:00'),
        await pay('tobi', s.tobiMember, '2026-10-12T13:00:00'),
      ];
      // 2 tips across the business: "fewer than 3", never naira.
      assert.deepEqual((await week()).total, { fewerThan: 3 });
      // No place carries naira of its own (owner, 13 Dec): nothing to subtract the total from.
      assert.equal('total' in (await insights(s)), false);

      // 3 tips, all Tobi's: the total would be Tobi's amount, and Tobi doesn't share.
      tobi.push(await pay('tobi', s.tobiMember, '2026-10-12T14:00:00'));
      assert.deepEqual((await week()).total, { hidden: true });
      assert.doesNotMatch(
        JSON.stringify(await week()),
        new RegExp(sum(tobi).toString()),
      );

      // Chioma's 3 too, nobody sharing: two people's amounts in one total, which shows. Ikoyi,
      // with no tips, doesn't hold it back.
      const chioma = [];
      for (const hour of ['15', '16', '17'])
        chioma.push(
          await pay('chioma', s.chiomaMember, `2026-10-12T${hour}:00:00`, {
            tipMinor: 350000n,
          }),
        );
      assert.deepEqual((await week()).total, {
        totalMinor: sum(all).toString(),
      });

      // Tobi shares: the total minus Tobi's amount would be Chioma's, so it is withheld.
      await setShareAmounts(db, TOBI.userId, s.tobiMember, true);
      assert.equal(
        row(await insights(s), 'Tobi').amountMinor,
        sum(tobi).toString(),
      );
      assert.deepEqual((await week()).total, { hidden: true });

      // Chioma shares as well: the total is only the sum of what shows.
      await setShareAmounts(db, s.chioma.userId, s.chiomaMember, true);
      assert.deepEqual((await week()).total, {
        totalMinor: sum(all).toString(),
      });

      // Emeka's one tip, then Emeka leaves: the rest of the total would be Emeka's, so withheld.
      const emeka = await pay('emeka', s.emekaMember, '2026-10-12T18:00:00');
      await leaveMember(database, s.emekaMember);
      assert.deepEqual((await week()).total, { hidden: true });
      assert.doesNotMatch(
        JSON.stringify(await week()),
        new RegExp(`"${emeka.net}"`),
      );

      // One tip at Ikoyi from someone else: two people unshown across the business, so it shows,
      // though Ikoyi alone has fewer than 3.
      const femi = await seedPage('femi', 'Femi Ade');
      const femiMember = (
        await seedMember(database, {
          locationId: s.ikoyi,
          profileId: femi.profileId,
          shownName: 'Femi',
        })
      ).memberId;
      await pay('femi', femiMember, '2026-10-12T19:00:00');
      assert.deepEqual((await insights(s, WEEK, s.ikoyi)).tips, {
        fewerThan: 3,
      });
      assert.deepEqual((await week()).total, {
        totalMinor: sum(all).toString(),
      });

      // A location manager of VI: their place only. Tobi and Chioma share, Emeka left: hidden.
      await seedManager(database, {
        businessId: s.businessId,
        userId: s.emeka.userId,
        locationId: s.vi,
      });
      assert.deepEqual((await week(s.emeka.userId)).total, { hidden: true });
    },
  );

  await t.test(
    "place money: a place's naira only where neither a person nor a hidden place is given away",
    async () => {
      const s = await setUp();
      const sum = (tips) => tips.reduce((all, tip) => all + tip.net, 0n);
      const vi = [];
      for (const hour of ['10', '11', '12']) {
        vi.push(
          await paid('tobi', s.tobiMember, lagos(`2026-10-12T${hour}:00:00`)),
        );
        vi.push(
          await paid(
            'chioma',
            s.chiomaMember,
            lagos(`2026-10-12T${hour}:30:00`),
          ),
        );
      }
      const read = () =>
        businessWeek(db, ADA.userId, s.businessId, { week: WEEK });
      const at = (week, locationId) =>
        week.places.find((place) => place.locationId === locationId);
      // Ikoyi is quiet: Victoria Island's naira would be the business total, so both are private.
      let week = await read();
      assert.deepEqual(week.total, { totalMinor: sum(vi).toString() });
      assert.deepEqual(at(week, s.vi), {
        locationId: s.vi,
        tips: { n: 6 },
        amount: { hidden: true },
      });
      assert.deepEqual(at(week, s.ikoyi), {
        locationId: s.ikoyi,
        tips: { n: 0 },
        amount: { hidden: true },
      });

      // Two people tip at Ikoyi too: each place stands alone, and both show.
      const ikoyi = [];
      for (const [handle, name] of [
        ['femi', 'Femi'],
        ['gbenga', 'Gbenga'],
      ]) {
        const page = await seedPage(handle, `${name} Ade`);
        const memberId = (
          await seedMember(database, {
            locationId: s.ikoyi,
            profileId: page.profileId,
            shownName: name,
          })
        ).memberId;
        for (const hour of ['18', '19', '20'])
          ikoyi.push(
            await paid(handle, memberId, lagos(`2026-10-12T${hour}:00:00`)),
          );
      }
      week = await read();
      assert.deepEqual(at(week, s.vi).amount, {
        totalMinor: sum(vi).toString(),
      });
      assert.deepEqual(at(week, s.ikoyi), {
        locationId: s.ikoyi,
        tips: { n: 6 },
        amount: { totalMinor: sum(ikoyi).toString() },
      });
      // A location manager of Victoria Island sees their place alone, and its naira.
      await seedManager(database, {
        businessId: s.businessId,
        userId: s.emeka.userId,
        locationId: s.vi,
      });
      const theirs = await businessWeek(db, s.emeka.userId, s.businessId, {
        week: WEEK,
      });
      assert.deepEqual(
        theirs.places.map((place) => place.locationId),
        [s.vi],
      );
      assert.deepEqual(theirs.total, { totalMinor: sum(vi).toString() });
    },
  );

  await t.test(
    'one person at two places, neither amount shown, counts once: the total is withheld',
    async () => {
      const s = await setUp();
      await setShareAmounts(db, TOBI.userId, s.tobiMember, true);
      for (const hour of ['10', '11', '12'])
        await paid('tobi', s.tobiMember, lagos(`2026-10-12T${hour}:00:00`));
      for (const hour of ['13', '14', '15'])
        await paid('chioma', s.chiomaMember, lagos(`2026-10-12T${hour}:00:00`));
      const chiomaIkoyi = (
        await seedMember(database, {
          locationId: s.ikoyi,
          profileId: s.chioma.profileId,
          shownName: 'Chioma',
        })
      ).memberId;
      await paid('chioma', chiomaIkoyi, lagos('2026-10-12T16:00:00'));
      // Two memberships unshown, one person: the total minus Tobi's is Chioma's whole week.
      assert.deepEqual(
        (await businessWeek(db, ADA.userId, s.businessId, { week: WEEK }))
          .total,
        { hidden: true },
      );
    },
  );

  await t.test(
    'the naira moves once a day, never with a tip, and only by tips that give nobody away',
    async () => {
      const s = await setUp();
      const read = (now) =>
        businessWeek(
          db,
          ADA.userId,
          s.businessId,
          { week: WEEK },
          lagos(`2026-10-${now}`),
        );
      const pay = (who, day, hour, tipMinor) =>
        paid(
          who,
          s[`${who}Member`],
          lagos(`2026-10-${day}T${hour}:00:00`),
          tipMinor ? { tipMinor } : {},
        );
      const sum = (tips) => tips.reduce((all, tip) => all + tip.net, 0n);
      const money = ({ total, countedTo }) => ({ total, countedTo });
      const midnight = (day) => lagos(`2026-10-${day}T00:00:00`).toISOString();
      const day = (date, tips, from = date) => ({
        from: `2026-10-${from}`,
        date: `2026-10-${date}`,
        totalMinor: sum(tips).toString(),
      });

      const monday = [
        await pay('tobi', '12', '10'),
        await pay('tobi', '12', '11'),
        await pay('chioma', '12', '12'),
        await pay('chioma', '12', '13'),
      ];
      // The count is live; the naira isn't there until the day is over.
      const same = await read('12T20:00:00');
      assert.deepEqual(money(same), {
        total: { hidden: true },
        countedTo: null,
      });
      assert.deepEqual(same.places.find((p) => p.locationId === s.vi).tips, {
        n: 4,
      });
      const first = {
        total: { totalMinor: sum(monday).toString() },
        countedTo: midnight('13'),
      };
      assert.deepEqual(same.days, []);
      assert.deepEqual(money(await read('13T00:00:00')), first);
      assert.deepEqual((await read('13T00:00:00')).days, [day('12', monday)]);

      // One tip on Tuesday: not as it lands, and not at midnight either, since it is alone.
      const waiting = [await pay('tobi', '13', '10', 777700n)];
      assert.deepEqual(money(await read('13T10:00:01')), first);
      assert.deepEqual(money(await read('14T09:00:00')), first);
      // The day that waits isn't among them, and nothing says how much of it there is.
      assert.deepEqual((await read('14T09:00:00')).days, [day('12', monday)]);
      assert.doesNotMatch(
        JSON.stringify(await read('14T09:00:00')),
        new RegExp((sum(monday) + sum(waiting)).toString()),
      );

      // Two more from someone else on Wednesday: the three are added together.
      waiting.push(await pay('chioma', '14', '10'));
      waiting.push(await pay('chioma', '14', '11'));
      const second = {
        total: { totalMinor: sum([...monday, ...waiting]).toString() },
        countedTo: midnight('15'),
      };
      assert.deepEqual(money(await read('15T08:00:00')), second);
      const days = [day('12', monday), day('14', waiting, '13')];
      assert.deepEqual((await read('15T08:00:00')).days, days);

      // Three on Friday, all Tobi's: that day would be Tobi's own amount, so it never is added,
      // and the finished week still says what it is counted up to.
      for (const hour of ['10', '11', '12']) await pay('tobi', '16', hour);
      assert.deepEqual(money(await read('16T08:00:00')), {
        ...second,
        countedTo: midnight('16'),
      });
      // A day nobody was tipped is nothing, and Friday is never among them.
      days.push(day('15', []));
      for (const now of ['17T00:00:00', '19T00:00:00', '25T12:00:00']) {
        const week = await read(now);
        assert.deepEqual(money(week), {
          ...second,
          countedTo: midnight('16'),
        });
        assert.deepEqual(week.days, days);
      }
    },
  );

  await t.test("the business's week: managers only, a real week", async () => {
    const s = await setUp();
    await assert.rejects(
      businessWeek(db, s.emeka.userId, s.businessId, { week: WEEK }),
      (error) => error.code === 'NOT_A_MANAGER',
    );
    await assert.rejects(
      businessWeek(db, ADA.userId, s.businessId, { week: '2026-W54' }),
      (error) => error.code === 'INVALID_INPUT',
    );
  });

  await t.test('a location manager of VI gets 404 for Ikoyi', async () => {
    const s = await setUp();
    await seedManager(database, {
      businessId: s.businessId,
      userId: TOBI.userId,
      locationId: s.vi,
    });
    // Their own location: fine.
    assert.deepEqual((await insights(s, WEEK, s.vi, TOBI.userId)).tips, {
      n: 0,
    });
    for (const read of [insights, notes]) {
      await assert.rejects(
        read(s, WEEK, s.ikoyi, TOBI.userId),
        (error) => error.code === 'NOT_A_MANAGER',
      );
      // Someone who doesn't manage the business at all, and another business's location.
      await assert.rejects(
        read(s, WEEK, s.vi, s.emeka.userId),
        (error) => error.code === 'NOT_A_MANAGER',
      );
      const other = await seedBusiness(database, { owner: s.chioma.userId });
      await assert.rejects(
        read(s, WEEK, other.locations[0].id),
        (error) => error.code === 'NOT_A_MANAGER',
      );
    }
  });
});
