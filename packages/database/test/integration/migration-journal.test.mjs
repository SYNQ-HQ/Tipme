import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// drizzle applies a migration only when its "when" is later than the newest one the database has
// seen, so a timestamp out of order is silently skipped on every database that is ahead of it.
const drizzle = new URL('../../drizzle/', import.meta.url);
const { entries } = JSON.parse(
  readFileSync(new URL('meta/_journal.json', drizzle), 'utf8'),
);

test('migration journal timestamps strictly increase', () => {
  for (let i = 1; i < entries.length; i++)
    assert.ok(
      entries[i].when > entries[i - 1].when,
      `${entries[i].tag} is not later than ${entries[i - 1].tag}`,
    );
});

test('the journal lists each migration once, in order, with its file', () => {
  entries.forEach((entry, i) => {
    assert.equal(entry.idx, i);
    assert.ok(
      entry.tag.startsWith(`${String(i).padStart(4, '0')}_`),
      entry.tag,
    );
    assert.ok(existsSync(new URL(`${entry.tag}.sql`, drizzle)), entry.tag);
  });
});

// Two branches that each add a migration on the same parent leave two snapshots pointing back at
// it; once renumbered, each snapshot must point at the one just before it, and the last must hold
// every change (drizzle-kit diffs the schema against the latest snapshot only).
test('each migration snapshot points back at the one before it', () => {
  let prevId;
  entries.forEach((entry, i) => {
    const file = new URL(
      `meta/${String(i).padStart(4, '0')}_snapshot.json`,
      drizzle,
    );
    if (!existsSync(file)) return;
    const snapshot = JSON.parse(readFileSync(file, 'utf8'));
    if (prevId !== undefined)
      assert.equal(snapshot.prevId, prevId, `${entry.tag} prevId`);
    prevId = snapshot.id;
  });
});
