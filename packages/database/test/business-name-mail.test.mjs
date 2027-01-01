import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUSINESS_NAME_NOTICES,
  BUSINESS_NAME_REFUSAL_IDS,
} from '@tipme/contracts';
import { MAIL_TYPES, renderMail } from '@tipme/mail';

// The email package keeps its own words, so this holds them to the bell's (ADR-0030).
test('a new name’s email says what the bell says', () => {
  const said = (refusal, bankAgain) =>
    renderMail(
      'business_name_decided',
      {
        ...MAIL_TYPES.business_name_decided.sample,
        newName: 'Mama Put',
        refusal,
        bankAgain,
      },
      { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null },
    ).text;
  for (const bankAgain of [true, false]) {
    const { title, body } = BUSINESS_NAME_NOTICES.approved(
      'Mama Put',
      bankAgain,
    );
    assert.ok(said(null, bankAgain).startsWith(`${title}\n\n${body}\n`));
  }
  for (const refusal of BUSINESS_NAME_REFUSAL_IDS) {
    const { title, body } = BUSINESS_NAME_NOTICES.refused('Mama Put', refusal);
    assert.ok(said(refusal, false).startsWith(`${title}\n\n${body}\n`));
  }
});
