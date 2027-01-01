import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MAIL_TYPES,
  mailLink,
  renderMail,
  MAIL_SENDERS,
  senderAddress,
} from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';
import { PREVIOUS_SAMPLES } from './fixtures/previous-samples.mjs';

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };

test('every registered type renders subject, text and html from sample data', () => {
  const ids = Object.keys(MAIL_TYPES);
  assert.ok(ids.length >= 6);
  for (const id of ids) {
    const out = renderMail(id, MAIL_TYPES[id].sample, ctx);
    assert.ok(out.subject.length > 0, `${id} subject`);
    assert.ok(out.text.length > 0, `${id} text`);
    assert.match(out.html, /<html/i, `${id} html`);
  }
});

test('user text is escaped in HTML and intact in text', () => {
  const label = '<script>x</script> "Ada" 🎉 مرحبا';
  const out = renderMail(
    'tip_received',
    { ...MAIL_TYPES.tip_received.sample, supporterLabel: label },
    ctx,
  );
  assert.doesNotMatch(out.html, /<script/i);
  assert.match(out.html, /&quot;Ada&quot;/);
  assert.match(out.html, /🎉 مرحبا/);
  assert.ok(out.text.includes(label));
});

test('a tip with no name says it came from Anonymous, never a guest', () => {
  // The owner, 6 Nov 2026: "change the tip from guest to anonymous".
  const out = renderMail(
    'tip_received',
    { ...MAIL_TYPES.tip_received.sample, supporterLabel: null },
    ctx,
  );
  assert.ok(out.text.includes('From Anonymous.'), out.text);
  assert.doesNotMatch(out.text + out.html + out.subject, /guest/i);
});

test('links carry their link key', () => {
  const url = mailLink(ctx, '/dashboard', 'open_dashboard');
  assert.equal(new URL(url).searchParams.get('ml'), 'open_dashboard');
  assert.equal(new URL(url).origin, 'https://usetipme.xyz');
  // A fragment stays a fragment, after the query.
  const withHash = mailLink(ctx, '/recover#r=abc', 'recover', true);
  assert.equal(new URL(withHash).hash, '#r=abc');
  assert.equal(new URL(withHash).searchParams.get('ml'), 'recover');
});

test('security mail has no snapshot', () => {
  const out = renderMail(
    'email_verification_link',
    MAIL_TYPES.email_verification_link.sample,
    ctx,
  );
  assert.equal(out.snapshot, null);
});

test('personal links are redacted in the snapshot', () => {
  const data = {
    ...MAIL_TYPES.provider_test.sample,
    token: 'secret-token-123',
  };
  const out = renderMail('provider_test', data, ctx);
  assert.ok(out.html.includes('secret-token-123'));
  assert.ok(out.snapshot);
  assert.ok(out.snapshot.html.includes('[personal link]'));
  assert.ok(!out.snapshot.html.includes('secret-token-123'));
  assert.ok(!out.snapshot.text.includes('secret-token-123'));
});

test('a type rejects data that fails its schema', () => {
  assert.throws(() => renderMail('tip_received', {}, ctx), {
    name: 'ZodError',
  });
});

test('security mail is never tracked; other mail is, unless the type says not', () => {
  assert.equal(MAIL_TYPES.email_verification_link.tracking, false);
  assert.equal(MAIL_TYPES.tip_received.tracking, true);
  assert.equal(MAIL_TYPES.provider_test.tracking, false);
});

test('every email type names a sender, and security mail always comes from security@', () => {
  for (const type of Object.values(MAIL_TYPES)) {
    assert.ok(MAIL_SENDERS[type.sender], `${type.id} has a known sender`);
    if (type.category === 'security')
      assert.equal(type.sender, 'security', type.id);
  }
  const at = (id) => MAIL_TYPES[id].sender;
  assert.equal(at('tip_received'), 'notifications');
  assert.equal(at('milestone'), 'notifications');
  assert.equal(at('withdrawal_paid'), 'payments');
  assert.equal(at('payment_account_ready'), 'payments');
  assert.equal(at('weekly_report'), 'reports');
  assert.equal(at('welcome'), 'hello');
  assert.equal(at('provider_test'), 'system');
});

test('a sender is an address on the mail domain with a branded name', () => {
  const brand = { domain: 'staging-mail.usetipme.xyz', name: 'TipMe Staging' };
  assert.deepEqual(senderAddress('security', brand), {
    address: 'security@staging-mail.usetipme.xyz',
    name: 'TipMe Staging Security',
  });
  assert.deepEqual(senderAddress('hello', brand), {
    address: 'hello@staging-mail.usetipme.xyz',
    name: 'TipMe Staging',
  });
  assert.deepEqual(
    senderAddress('notifications', {
      domain: 'mail.usetipme.xyz',
      name: 'TipMe',
    }),
    { address: 'notifications@mail.usetipme.xyz', name: 'TipMe Notifications' },
  );
});

test('one address can stand in for every sender, keeping each sender’s name', () => {
  const brand = {
    domain: 'staging-mail.usetipme.xyz',
    name: 'TipMe Staging',
    address: 'staging@usetipme.xyz',
  };
  assert.deepEqual(senderAddress('security', brand), {
    address: 'staging@usetipme.xyz',
    name: 'TipMe Staging Security',
  });
  assert.equal(
    senderAddress('notifications', brand).address,
    'staging@usetipme.xyz',
  );
});

test('a takeover release tells owners whether withdrawals really resumed', () => {
  const released = renderMail(
    'staff_freeze_released',
    { personHint: 'a•••@example.com', stillHeld: false },
    ctx,
  );
  assert.match(released.text, /can withdraw again/);
  const held = renderMail(
    'staff_freeze_released',
    { personHint: 'a•••@example.com', stillHeld: true },
    ctx,
  );
  assert.match(held.text, /still holds/);
  assert.doesNotMatch(held.text, /can withdraw again/);
});

const TAKE_BACK_TYPES = [
  'username_take_back_notice',
  'username_take_back_reminder',
  'username_take_back_done',
  'username_take_back_cancelled',
];
const WHY = 'The username infringes a trademark.';
const doneData = (variant, extra = {}) => ({
  variant,
  old: 'kemi',
  new:
    variant === 'user_chose' ||
    variant === 'assigned' ||
    variant === 'without_notice' ||
    variant === 'unreached'
      ? 'kemi_new'
      : null,
  current: 'kemi_now',
  why: WHY,
  noticeDate: variant === 'assigned' ? '3 November 2026' : null,
  freeChangeDate:
    variant === 'assigned' ||
    variant === 'without_notice' ||
    variant === 'unreached'
      ? '10 December 2026'
      : null,
  ...extra,
});

test('each take-back type renders its sample and every variant', () => {
  for (const id of TAKE_BACK_TYPES) {
    const out = renderMail(id, MAIL_TYPES[id].sample, ctx);
    assert.ok(out.subject && out.text, id);
  }
  const current = renderMail(
    'username_take_back_notice',
    {
      kind: 'current',
      old: 'kemi',
      current: 'kemi',
      why: WHY,
      dueDate: '10 November 2026',
    },
    ctx,
  );
  assert.equal(current.subject, 'We need your TipMe username back');
  for (const words of [
    `TipMe needs the username @kemi back. ${WHY}`,
    'Please choose a new username by the end of 10 November 2026. You can do it in Settings, and it won’t use up any of your username changes.',
    'Your page, your tips and your balance stay yours under the new username. Links and QR codes that use @kemi will stop working, so update them once you have chosen.',
    'If you haven’t chosen by then, we will give your page a new username and email it to you.',
    'Reply to this email if you have a question.',
    'Choose a new username: https://usetipme.xyz/dashboard/settings?ml=choose_username#handle',
  ])
    assert.ok(current.text.includes(words), words);
  const old = renderMail(
    'username_take_back_notice',
    {
      kind: 'old',
      old: 'kemi_old',
      current: 'kemi',
      why: WHY,
      dueDate: '10 November 2026',
    },
    ctx,
  );
  assert.equal(old.subject, 'A link to your TipMe page will stop working');
  assert.ok(
    old.text.includes(
      `Your page keeps its username @kemi. Links and QR codes that still use your old username @kemi_old will stop working after 10 November 2026. ${WHY} Share your current link and print a new QR code if you need one.`,
    ),
  );
  const reminder = renderMail(
    'username_take_back_reminder',
    { old: 'kemi', dueDate: '10 November 2026' },
    ctx,
  );
  assert.equal(reminder.subject, '2 days left to choose a new TipMe username');
  assert.ok(
    reminder.text.includes(
      'This is a reminder that TipMe needs the username @kemi back. Please choose a new username in Settings by the end of 10 November 2026. If you don’t, we will give your page one and email it to you. Your page, tips and balance stay yours.',
    ),
  );
  const done = (variant) =>
    renderMail('username_take_back_done', doneData(variant), ctx);
  assert.equal(done('assigned').subject, 'Your TipMe page has a new username');
  assert.ok(
    done('assigned').text.includes(
      'As we said on 3 November 2026, TipMe has taken back @kemi. Your page is now at https://usetipme.xyz/@kemi_new. Your tips and balance haven’t changed. Links and QR codes with @kemi no longer work, so share your new link and print a new QR code. You can change your new username once, for free, in Settings until 10 December 2026.',
    ),
  );
  assert.equal(done('user_chose').subject, 'Your new TipMe username is ready');
  assert.ok(
    done('user_chose').text.includes(
      'Your page is now at https://usetipme.xyz/@kemi_new. The username @kemi is no longer yours, and links with it no longer work.',
    ),
  );
  assert.equal(
    done('old').subject,
    'An old link to your TipMe page has stopped working',
  );
  assert.ok(
    done('old').text.includes(
      'Links and QR codes with @kemi no longer lead to your page. Your page is still at https://usetipme.xyz/@kemi_now.',
    ),
  );
  assert.equal(
    done('without_notice').subject,
    'We changed your TipMe username',
  );
  assert.ok(
    done('without_notice').text.includes(
      `We have changed your page’s username from @kemi to @kemi_new, without notice, as our terms allow in this case. ${WHY} Your page, your tips and your balance are unchanged. Links and QR codes with @kemi no longer work. You can change your new username once, for free, in Settings until 10 December 2026. Reply to this email if you think this is a mistake.`,
    ),
  );
  assert.equal(done('unreached').subject, 'Your TipMe page has a new username');
  assert.ok(
    done('unreached').text.includes(
      `We couldn’t reach you about the username @kemi, so, as our terms say, TipMe has taken it back. ${WHY} Your page is now at https://usetipme.xyz/@kemi_new. Your tips and balance haven’t changed. Links and QR codes with @kemi no longer work, so share your new link and print a new QR code. You can change your new username once, for free, in Settings until 10 December 2026.`,
    ),
  );
  const cancelled = renderMail(
    'username_take_back_cancelled',
    { old: 'kemi' },
    ctx,
  );
  assert.equal(cancelled.subject, 'You can keep your TipMe username');
  assert.ok(
    cancelled.text.includes(
      'We no longer need the username @kemi. It stays yours, and your links and QR codes keep working. You don’t need to do anything.',
    ),
  );
  // A variant missing what it says is refused rather than rendered with a gap.
  assert.throws(() =>
    renderMail(
      'username_take_back_done',
      doneData('assigned', { new: null }),
      ctx,
    ),
  );
});

test('no take-back subject or body has an em dash, and subjects are sentence case', () => {
  const samples = [
    ...TAKE_BACK_TYPES.map((id) => [id, MAIL_TYPES[id].sample]),
    ...['assigned', 'user_chose', 'old', 'without_notice', 'unreached'].map(
      (v) => ['username_take_back_done', doneData(v)],
    ),
  ];
  for (const [id, data] of samples) {
    const out = renderMail(id, data, ctx);
    // The shared layout's plain-text footer rule is a lone dash line; the copy itself has none.
    const copy = out.text
      .split('\n')
      .filter((line) => line.trim() !== '\u2014')
      .join('\n');
    assert.equal(/[\u2013\u2014]/.test(out.subject + copy), false, id);
    const rest = out.subject.slice(1).replace(/TipMe/g, '');
    assert.equal(
      rest,
      rest.toLowerCase().replace(/tipme/g, ''),
      `${id}: ${out.subject}`,
    );
    assert.ok(
      out.text.includes(
        'You get this email when TipMe needs a username back. It can’t be turned off.',
      ),
      id,
    );
  }
});

test('the notice carries the fixed why only', () => {
  const schema = MAIL_TYPES.username_take_back_notice.schema;
  const data = {
    kind: 'current',
    old: 'kemi',
    current: 'kemi',
    why: WHY,
    dueDate: '10 November 2026',
  };
  assert.ok(schema.safeParse(data).success);
  // No field for staff words, and the why is one of the fixed sentences.
  assert.equal(
    schema.safeParse({ ...data, message: 'Hello from staff' }).success,
    false,
  );
  assert.equal(
    schema.safeParse({ ...data, why: 'Because a staff member said so.' })
      .success,
    false,
  );
  assert.equal(
    MAIL_TYPES.username_take_back_done.schema.safeParse({
      ...doneData('assigned'),
      why: 'Staff text.',
    }).success,
    false,
  );
});

test('take-back emails cannot be turned off', () => {
  for (const id of TAKE_BACK_TYPES) {
    assert.equal(MAIL_TYPES[id].preference, null, id);
    assert.equal(MAIL_TYPES[id].category, 'account', id);
    assert.equal(MAIL_TYPES[id].sender, 'notifications', id);
  }
});

test('a share proposal names the business, the split and the start date, never an amount or the payment provider', () => {
  const type = MAIL_TYPES.share_proposed;
  assert.equal(type.category, 'account');
  assert.equal(type.sender, 'notifications');
  assert.equal(type.preference, null);
  const out = renderMail(
    'share_proposed',
    {
      businessName: 'The Yellow Chilli',
      businessPercent: 10,
      startsOn: '2026-12-01',
    },
    ctx,
  );
  assert.equal(
    out.subject,
    'The Yellow Chilli asks to keep 10% of the tips you get there',
  );
  assert.match(out.text, /You keep 90%/);
  assert.match(out.text, /from 1 December 2026/);
  assert.match(out.text, /Nothing changes unless you accept/);
  assert.match(out.text, /never shared/);
  assert.match(out.text, /The business isn’t told how you answered/);
  for (const part of [out, out.snapshot])
    assert.doesNotMatch(
      `${part.subject} ${part.text} ${part.html}`,
      /₦|NGN|kobo|bachs|paystack|flutterwave|provider/i,
    );
  assert.throws(() =>
    renderMail(
      'share_proposed',
      { businessName: 'X', businessPercent: 60, startsOn: '2026-12-01' },
      ctx,
    ),
  );
});

/** Every string in a sample, at any depth, long enough to mean something. */
function sampleStrings(value, key = '') {
  if (typeof value === 'string')
    return value.length > 2 ? [{ key, value }] : [];
  if (Array.isArray(value)) return value.flatMap((v) => sampleStrings(v, key));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([k, v]) => sampleStrings(v, k));
  return [];
}

test('a business invitation carries its code only in the fragment, untracked, naming no payment provider', () => {
  const type = MAIL_TYPES.business_invitation;
  assert.equal(type.category, 'account');
  assert.equal(type.sender, 'notifications');
  assert.equal(type.preference, null);
  // A rewritten (tracked) link would carry the code through a redirect.
  assert.equal(type.tracking, false);
  const code = 'ABCDEFGHJKMNPQ23';
  const staff = renderMail(
    'business_invitation',
    {
      code,
      businessName: 'The Yellow Chilli',
      locationName: 'Victoria Island',
      kind: 'staff',
    },
    ctx,
  );
  assert.equal(
    staff.subject,
    'The Yellow Chilli invites you to receive tips there',
  );
  assert.match(
    staff.text,
    /Your tips go to your own TipMe balance, as always\./,
  );
  assert.match(staff.text, /This link works once, for 7 days\./);
  const href = /href="([^"]+)"/.exec(
    staff.html.slice(staff.html.indexOf('See the invitation') - 400),
  )?.[1];
  assert.ok(href, 'the button has a link');
  const url = new URL(href.replaceAll('&amp;', '&'));
  assert.equal(url.pathname, '/dashboard/work');
  assert.equal(url.hash, `#join=${code}`);
  assert.equal(url.search.includes(code), false, 'never in the query');
  for (const out of [staff, staff.snapshot])
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /bachs|paystack|flutterwave|provider/i,
    );
  assert.ok(!staff.snapshot.text.includes(code), 'the snapshot hides the code');
  assert.ok(!staff.snapshot.html.includes(code));
  const manager = renderMail(
    'business_invitation',
    { code, businessName: 'The Yellow Chilli', kind: 'manager', role: 'owner' },
    ctx,
  );
  assert.equal(
    manager.subject,
    'The Yellow Chilli invites you to help manage it on TipMe',
  );
  assert.throws(() =>
    renderMail(
      'business_invitation',
      { code: 'short', businessName: 'X', kind: 'staff' },
      ctx,
    ),
  );
});

test('no sample value reaches a subject or preheader', () => {
  // The tip amount and the staff-only provider name are already in today's subjects.
  const allowed = {
    tip_received: ['netMinor'],
    provider_test: ['providerLabel'],
    // The inviting business's public name (shown on its own TipMe pages), so the invitee knows who asks.
    business_invitation: ['businessName'],
    // The business's public name, so its accountant knows whose report came (ADR-0028).
    accountant_report_ready: ['businessName'],
    // TipMe Giving: the inviting organisation's public name, so the invitee knows who asks.
    giving_admin_invitation: ['organisationName'],
    // TipMe Giving (Task 5): the organisation's own name, so its owner knows which one.
    giving_verification_outcome: ['organisationName'],
    // TipMe Giving (Task 12): the first-gift mail goes to the organisation's own owner, who needs to know which one.
    giving_first_gift: ['organisationName'],
    // TipMe Giving (Task 13): Giving Pro's notices go to the organisation's owner, who needs to know which one.
    giving_pro_reminder: ['organisationName'],
    giving_pro_grace_started: ['organisationName'],
    giving_pro_ended: ['organisationName'],
    giving_pro_receipt: ['organisationName'],
    // TipMe Giving (Task 15): the weekly summary goes to the organisation's owner, who needs to know which one.
    giving_weekly_summary: ['organisationName'],
    // Giving phase 2 (slice 2): the route switch goes to the organisation's own owner, who needs to know which one.
    giving_route_switched: ['organisationName'],
    // Giving slice 3b: a withdrawal's outcome goes to the organisation's owner and the admin who asked.
    giving_withdrawal_paid: ['organisationName'],
    giving_withdrawal_failed: ['organisationName'],
    // The business's public name (shown on its own TipMe pages), so the person knows who asks.
    share_proposed: ['businessName'],
    // Staff write an announcement's subject and preview line for everyone; they hold nobody's data.
    announcement: ['subject', 'preheader'],
    service_notice: ['subject', 'preheader'],
    member_update: ['subject', 'preheader'],
    // The username offered to them (owner-approved, 26 Dec 2026): nobody's yet, and public once taken.
    start_finish_page: ['username'],
    // The name the supporter typed on their own invite, so they know whose page is ready (28 Dec 2026).
    tip_invite_ready: ['name'],
    // Public API step 8: the developer's own app's name, so they know which app staff decided on.
    developer_app_review: ['appName'],
  };
  for (const [id, type] of Object.entries(MAIL_TYPES)) {
    const out = renderMail(id, type.sample, ctx);
    const pre = preheaderOf(out.html);
    // An enum's value is one of the template's own words ("cover"), not someone's data.
    const fixed = (key) =>
      ['enum', 'literal'].includes(type.schema.shape?.[key]?._zod?.def?.type);
    for (const { key, value } of sampleStrings(type.sample)) {
      if (allowed[id]?.includes(key) || fixed(key)) continue;
      assert.ok(!out.subject.includes(value), `${id} subject has ${key}`);
      assert.ok(!pre.includes(value), `${id} preheader has ${key}: ${pre}`);
    }
  }
});

/** Text a reader would see or copy: tags gone, entities read. */
const visible = (html) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<div data-preheader[\s\S]*?<\/div>/, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The visible text of every element whose opening tag matches `marker` (a class or style). */
const inside = (html, marker) =>
  [
    ...html.matchAll(
      new RegExp(`<(p|td)[^>]*${marker}[^>]*>([\\s\\S]*?)</\\1>`, 'g'),
    ),
  ].map((m) => visible(m[2]).trim());

const CODE_TYPES = [
  'sign_in_code',
  'email_change_code',
  'email_change_approval_code',
  'payout_destination_code',
  'giving_withdrawal_code',
  'developer_live_key_code',
  'withdrawal_pin_code',
  'browser_unlock_code',
  'business_accountant_code',
  'account_close_code',
  'business_owner_invite_code',
  'recovery_email_code',
  'recovery_change_code',
  'recovery_code',
  'recovery_new_email_code',
];
const CODE_WARNING =
  'It works for 10 minutes. Never share it. TipMe staff will never ask for it.';

test('the sign-in code email reads as the board', () => {
  const out = renderMail('sign_in_code', { code: '482913' }, ctx);
  assert.equal(out.subject, 'Your TipMe sign-in code');
  assert.ok(
    out.text.startsWith(
      'Your sign-in code\n\nType it on TipMe to sign in.\n\n482913\n\n' +
        CODE_WARNING,
    ),
    out.text,
  );
  const code = /<!--code-->([\s\S]*?)<!--\/code-->/.exec(out.html);
  assert.equal(visible(code[1]), '482913', 'the code is in cells');
  assert.deepEqual(inside(out.html, 'tm-warn'), [CODE_WARNING]);
  for (const id of CODE_TYPES) {
    const mail = renderMail(
      id,
      { ...MAIL_TYPES[id].sample, code: '482913' },
      ctx,
    );
    assert.ok(!mail.subject.includes('482913'), `${id} subject`);
    assert.equal(
      preheaderOf(mail.html),
      'Your code is inside. It works for 10 minutes.',
      `${id} preheader`,
    );
    assert.deepEqual(inside(mail.html, 'tm-warn'), [CODE_WARNING], id);
  }
  // The other six keep their own intro.
  assert.ok(
    renderMail('recovery_code', { code: '482913' }, ctx).text.includes(
      'Enter this code to move your TipMe account to a new sign-in email.',
    ),
  );
});

test('the code for changing the sign-in email names the new address, partly hidden', () => {
  const out = renderMail(
    'email_change_approval_code',
    { code: '482913', newEmailHint: 'n•••@example.com' },
    ctx,
  );
  assert.ok(
    out.text.includes(
      'Enter this code to change your TipMe sign-in email to n•••@example.com.',
    ),
  );
  assert.ok(!out.subject.includes('example.com'));
});

test('the notice about a recovery staff started says who to write to, and has no cancel button', () => {
  const notice = (byStaff) =>
    renderMail(
      'recovery_started_notice',
      { newEmailHint: 'n•••@example.com', ...(byStaff ? { byStaff } : {}) },
      ctx,
    );
  assert.ok(notice(false).text.includes('cancel it in Settings'));
  assert.ok(!notice(true).text.includes('cancel'));
  assert.ok(notice(true).text.includes('contact support@usetipme.xyz'));
});

test('the code for inviting an owner names the business and who is invited', () => {
  const render = (invitee) =>
    renderMail(
      'business_owner_invite_code',
      {
        code: '482913',
        businessName: 'The Yellow Chilli',
        ...(invitee ? { invitee } : {}),
      },
      ctx,
    );
  for (const invitee of ['@kemi', 'k•••@example.com'])
    assert.ok(
      render(invitee).text.includes(
        `Enter this code to invite ${invitee} to be an owner of The Yellow Chilli. An owner can change its bank and withdraw its money.`,
      ),
      render(invitee).text,
    );
  const link = render();
  assert.ok(
    link.text.includes(
      'Enter this code to make a link that invites an owner to The Yellow Chilli. Anyone with the link can open it, and the first person to accept becomes an owner.',
    ),
    link.text,
  );
  // Never in the subject, which shows on lock screens.
  for (const mail of [link, render('@kemi')]) {
    assert.ok(!/kemi|Chilli|482913/.test(mail.subject), mail.subject);
    assert.ok(
      mail.text.includes('asked to invite an owner to The Yellow Chilli.'),
    );
  }
});

test('the welcome email lists the three steps in order, in html and text', () => {
  const out = renderMail('welcome', {}, ctx);
  const steps = [
    'Claim your username and add your face.',
    'Add the bank account your money goes to.',
    'Share your link or your QR code.',
  ];
  assert.ok(
    out.text.includes(
      'One link people can use to tip you. Three steps and you are ready:\n\n' +
        steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
    ),
    out.text,
  );
  const seen = visible(out.html);
  const at = steps.map((s) => seen.indexOf(s));
  assert.ok(at.every((i) => i > 0));
  assert.deepEqual(
    [...at].sort((a, b) => a - b),
    at,
    'in order',
  );
  assert.ok(seen.indexOf(steps[2]) < seen.indexOf('Create your page'));
  assert.match(
    out.text,
    /Create your page: https:\/\/usetipme\.xyz\/sign-up\?/,
  );
});

test('confirm and recovery links say how long they work, in a quiet line', () => {
  const confirm = renderMail(
    'email_verification_link',
    MAIL_TYPES.email_verification_link.sample,
    ctx,
  );
  assert.ok(
    confirm.text.startsWith(
      'Confirm your email\n\nConfirm this address for your TipMe account, so we can reach you about your tips and your money.\n\nConfirm my email: https://usetipme.xyz/verify-email?ml=verify#v=',
    ),
    confirm.text,
  );
  assert.deepEqual(
    inside(confirm.html, 'tm-muted" style="margin:0;font-size:14px'),
    [
      'The link works for 24 hours. If you didn’t ask for this, ignore this email.',
    ],
  );
  assert.ok(
    confirm.text.includes(
      'You get this email because this address was added to a TipMe account.',
    ),
  );
  const recover = renderMail(
    'recovery_link',
    MAIL_TYPES.recovery_link.sample,
    ctx,
  );
  assert.ok(
    recover.text.startsWith(
      'Get back into TipMe\n\nLost your phone number? Attach a new one with this link. You will need a code sent to the new number.\n\nAttach a new number: ',
    ),
    recover.text,
  );
  assert.deepEqual(
    inside(recover.html, 'tm-muted" style="margin:0;font-size:14px'),
    [
      'The link works for 30 minutes. If you didn’t ask for this, ignore this email: nothing changes.',
    ],
  );
  assert.ok(
    recover.text.includes(
      'You get this email because someone asked to recover the TipMe account at this address.',
    ),
  );
});

test('a finished recovery says what it switched off and what that breaks, only when it did', () => {
  const none = {
    keys: 0,
    webhooks: 0,
    connections: 0,
    appSecrets: 0,
    appWebhooks: 0,
  };
  const notice = (off) =>
    renderMail(
      'recovery_completed_notice',
      {
        newEmailHint: 'n•••@example.com',
        ...(off && { switchedOff: { ...none, ...off } }),
      },
      ctx,
    ).text;
  assert.doesNotMatch(notice(), /switched off|72 hours/);
  const keys = notice({ keys: 2 });
  assert.match(
    keys,
    /- 2 live keys\. A website or shop that uses one won’t work with TipMe until you put a new key in it\./,
  );
  assert.match(
    keys,
    /For your safety, new live keys wait until 72 hours after the move\./,
  );
  assert.doesNotMatch(keys, /webhook/);
  const back = notice({ webhooks: 1, connections: 2 });
  assert.match(back, /- 1 live webhook\. Check the address is yours/);
  assert.match(back, /- 2 connected apps\. Connect again only what you know/);
  assert.doesNotMatch(back, /72 hours|live key/);
  const built = notice({ appSecrets: 1, appWebhooks: 1 });
  assert.match(built, /- The secret of 1 app you built\. The app won’t work/);
  assert.match(
    built,
    /- The live webhook of 1 app you built\. Add its address/,
  );
  assert.match(
    built,
    /new app secrets and app webhooks wait until 72 hours after the move/,
  );
  assert.match(
    notice({ keys: 1, appSecrets: 1, appWebhooks: 1 }),
    /new live keys, app secrets and app webhooks wait until 72 hours/,
  );
});

const settingsCtx = {
  ...ctx,
  unsubscribeUrl: 'https://usetipme.xyz/email-settings?u=abc&s=def',
};

test('last release’s samples still render', () => {
  assert.deepEqual(
    Object.keys(PREVIOUS_SAMPLES).sort(),
    Object.keys(MAIL_TYPES).sort(),
    'one previous sample per type',
  );
  for (const [id, data] of Object.entries(PREVIOUS_SAMPLES)) {
    const out = renderMail(id, data, settingsCtx);
    for (const part of [out.subject, out.text, visible(out.html)]) {
      assert.doesNotMatch(part, /undefined|null|NaN|\[object/, id);
    }
    // No label left without its value, and no empty panel.
    // (A heading that introduces a bulleted list is not an empty row.)
    assert.doesNotMatch(
      out.text,
      /^[A-Z][a-z ]+:[ \t]*$(?!\n\n- )/m,
      `${id} empty row`,
    );
    assert.doesNotMatch(
      out.html,
      /class="tm-well"[^>]*>\s*<\/td>/,
      `${id} well`,
    );
    assert.doesNotMatch(out.html, /border="0"><\/table>/, `${id} empty facts`);
    for (const [, href] of out.html.matchAll(/href="([^"]*)"/g))
      assert.match(
        href,
        /^(https:\/\/usetipme\.xyz\/|mailto:)/,
        `${id} ${href}`,
      );
  }
});

const tip = (extra = {}) =>
  renderMail(
    'tip_received',
    {
      firstName: 'Ada',
      netMinor: '405050',
      supporterLabel: 'Chidi',
      pretendPayment: false,
      ...extra,
    },
    settingsCtx,
  );

test('the tip email puts the amount on the slab, exact to the kobo', () => {
  const out = tip();
  assert.equal(out.subject, 'You got a ₦4,050.50 tip on TipMe');
  assert.match(out.html, /class="tm-slab"/);
  assert.match(out.html, /class="tm-amount"[^>]*>₦4,050\.50</);
  assert.ok(
    out.text.startsWith(
      'Ada, you got a tip.\n\n₦4,050.50\nFrom Chidi. Confirmed by our payment partner.\n\nSee your tips: https://usetipme.xyz/dashboard/tips?ml=see_tips\n\nIt is in your balance now.\n',
    ),
    out.text,
  );
  assert.doesNotMatch(out.text, /left you a note|payment provider/);
  const guest = tip({ supporterLabel: null });
  assert.ok(
    guest.text.includes('From Anonymous. Confirmed by our payment partner.'),
  );
  // The preview line names nobody.
  for (const out of [tip(), guest, tip({ hasNote: true })]) {
    assert.equal(
      preheaderOf(out.html),
      'Confirmed by our payment partner. It is in your balance now.',
    );
  }
  assert.ok(
    tip({ pretendPayment: true }).text.includes(
      'Pretend payment: no real money moved.',
    ),
  );
});

test('a tip with a note says so, and never carries its words', () => {
  const out = tip({ hasNote: true });
  assert.ok(out.text.includes('Chidi left you a note.'), out.text);
  assert.ok(
    out.text.includes(
      'Read it on TipMe: https://usetipme.xyz/dashboard/tips?ml=see_tips',
    ),
  );
  assert.doesNotMatch(out.text, /See your tips/);
  assert.ok(
    tip({ hasNote: true, supporterLabel: null }).text.includes(
      'Your supporter left you a note.',
    ),
  );
  assert.ok(visible(out.html).includes('Chidi left you a note.'));
});

test('no mail schema accepts a note', () => {
  for (const [id, type] of Object.entries(MAIL_TYPES)) {
    for (const key of ['message', 'note', 'body', 'noteText'])
      assert.equal(
        type.schema.safeParse({ ...type.sample, [key]: 'x' }).success,
        false,
        `${id} takes ${key}`,
      );
    for (const key of Object.keys(type.schema.shape ?? {}))
      if (key !== 'hasNote')
        assert.doesNotMatch(key, /message|note|body/i, `${id}.${key}`);
  }
});

test('the withdraw line uses the amount it is given', () => {
  const out = tip({ minWithdrawalMinor: '300000' });
  assert.ok(
    out.text.includes(
      'It is in your balance now. You can withdraw from ₦3,000.',
    ),
    out.text,
  );
  assert.doesNotMatch(tip().text, /withdraw from/);
});

test('the new sign-in email shows the device and the Lagos time', () => {
  const out = renderMail(
    'new_sign_in_notice',
    {
      deviceLabel: 'Chrome on an Android phone',
      at: '2026-11-05T13:32:00.000Z',
    },
    ctx,
  );
  assert.ok(
    out.text.startsWith(
      'Your account’s safety\n\nA new device signed in\n\nYour TipMe account was just signed in to from a device we haven’t seen before.\n\nDevice: Chrome on an Android phone\nWhen: 5 Nov 2026, 14:32\n\nIf this was you, there’s nothing to do.\n\nWasn’t you? Sign in and end that session in Settings.\n\nCheck your sign-ins: https://usetipme.xyz/dashboard/settings?ml=sessions#security',
    ),
    out.text,
  );
  assert.equal(
    preheaderOf(out.html),
    'If this was you, there’s nothing to do.',
  );
  // September is "Sep", whatever the runtime's locale data says; midnight is 00.
  assert.ok(
    renderMail(
      'new_sign_in_notice',
      { deviceLabel: '', at: '2026-09-05T23:05:00.000Z' },
      ctx,
    ).text.includes('\n\nWhen: 6 Sep 2026, 00:05\n\n'),
  );
  // Neither row known: no empty panel.
  const bare = renderMail('new_sign_in_notice', { deviceLabel: '' }, ctx);
  assert.doesNotMatch(bare.text, /Device:|When:/);
  assert.doesNotMatch(bare.html, /class="tm-well"/);
});

test('the ready email shows the page link when it has the handle, and still reads without it', () => {
  const out = renderMail('payment_account_ready', { handle: 'ada' }, ctx);
  assert.ok(
    out.text.startsWith(
      'You can receive tips now\n\nYour payment account is ready, so people can tip you. Share your link to get your first one.\n\nusetipme.xyz/@ada\nPut it in your bio, or print your QR code.\nhttps://usetipme.xyz/@ada\n\nGo to your dashboard: ',
    ),
    out.text,
  );
  assert.match(
    out.html,
    /<a href="https:\/\/usetipme\.xyz\/@ada"[^>]*>usetipme\.xyz\/@ada</,
  );
  assert.ok(
    out.text.includes(
      'You get this email when your TipMe page is ready to take tips.',
    ),
  );
  assert.doesNotMatch(out.text, /bank account/);
  const without = renderMail('payment_account_ready', {}, ctx);
  assert.doesNotMatch(without.text, /xyz\/@|Put it in your bio/);
  assert.ok(without.text.includes('Go to your dashboard: '));
});

test('the bank change email strikes through the old account', () => {
  const out = renderMail(
    'payout_destination_changed',
    MAIL_TYPES.payout_destination_changed.sample,
    ctx,
  );
  assert.equal(out.subject, 'Your TipMe bank account changed');
  assert.ok(
    out.text.startsWith(
      'Your account’s safety\n\nYour bank account changed\n\nYour next withdrawal goes to the new account. One already under way still goes to the account it started with.\n\nNow: Guaranty Trust Bank ••1234\nBefore: Providus Bank ••6789\n\nWasn’t you? Contact support@usetipme.xyz straight away. We can stop withdrawals while we look.\n\n—\nYou get this email whenever the bank account on your TipMe page changes.',
    ),
    out.text,
  );
  assert.match(out.html, /line-through[^>]*>Providus Bank ••6789</);
  assert.doesNotMatch(out.html, /line-through[^>]*>Guaranty/);
  assert.doesNotMatch(preheaderOf(out.html), /Bank|\d{4}/);
});

test('the bank change email tells a business’s owners about the 24 hour wait', () => {
  const out = renderMail(
    'payout_destination_changed',
    {
      ...MAIL_TYPES.payout_destination_changed.sample,
      businessName: 'The Yellow Chilli',
    },
    ctx,
  );
  assert.equal(out.subject, 'Your business’s TipMe bank account changed');
  assert.match(out.text, /Business: The Yellow Chilli\n/);
  assert.match(out.text, /24 hour wait/);
});

test('the bank change email names the organisation when it is an organisation’s bank', () => {
  const out = renderMail(
    'payout_destination_changed',
    {
      ...MAIL_TYPES.payout_destination_changed.sample,
      organisationName: 'Grace Assembly',
    },
    ctx,
  );
  assert.equal(out.subject, 'Your organisation’s TipMe bank account changed');
  assert.match(out.text, /Organisation: Grace Assembly\n/);
  assert.match(out.text, /24 hour wait/);
  assert.doesNotMatch(out.text, /business/i);
});

test('the number change and deleted account emails read as the board', () => {
  const phone = renderMail(
    'phone_change_warning',
    { newPhoneHint: '•••47' },
    ctx,
  );
  assert.ok(
    phone.text.startsWith(
      'Your account’s safety\n\nYour number changes in 24 hours\n\nSomeone asked to move your TipMe account to a new number ending •••47.\n\nWasn’t you? Sign in and cancel it in Settings before it happens.\n\nSign in to cancel: https://usetipme.xyz/dashboard/settings?ml=',
    ),
    phone.text,
  );
  assert.ok(
    phone.text.includes(
      'You get this email because a number change was requested on your TipMe account.',
    ),
  );
  const gone = renderMail('account_deleted_notice', {}, ctx);
  assert.ok(
    gone.text.startsWith(
      'Your account was deleted\n\nYour TipMe account and page are gone. This is the last email we’ll send you.\n\nDidn’t do this? Reply to this email straight away.\n\n—',
    ),
    gone.text,
  );
});

const week = (isoWeek, totalNetMinor = '1250000', tipCount = 4) =>
  renderMail(
    'weekly_report',
    { isoWeek, totalNetMinor, tipCount },
    settingsCtx,
  );

test('the weekly report names the week’s days, across a year end too', () => {
  // Checked against isoWeekOf in packages/database/src/operations/reports.ts: Lagos
  // 2025-10-27 is 2025-W44; 2026-10-19 is 2026-W43; 2026-12-28 and 2027-01-03 are 2026-W53;
  // 2027-01-04 is 2027-W01.
  for (const [isoWeek, days] of [
    ['2025-W44', '27 October to 2 November.'],
    ['2026-W43', '19 October to 25 October.'],
    ['2026-W53', '28 December to 3 January.'],
    ['2027-W01', '4 January to 10 January.'],
  ]) {
    const out = week(isoWeek);
    assert.ok(
      out.text.startsWith(`Your week on TipMe\n\n${days}\n\n`),
      `${isoWeek}: ${out.text}`,
    );
  }
  const out = week('2026-W43');
  assert.ok(
    out.text.includes(
      '₦12,500 you received\n4 tips\n\nSee the whole week: https://usetipme.xyz/dashboard/reports/2026-W43?ml=open_report',
    ),
    out.text,
  );
  assert.ok(
    out.text.includes(
      'You get this email every Monday when you were tipped last week.\nEmail settings: ',
    ),
  );
  assert.match(out.html, /class="tm-well tm-stat"/);
  assert.equal(preheaderOf(out.html), 'See the whole week.');
});

test('the weekly report counts one tip in the singular', () => {
  assert.ok(
    week('2026-W43', '180000', 1).text.includes('₦1,800 you received\n1 tip\n'),
  );
});

test('the invitation never prints its code', () => {
  const out = renderMail(
    'staff_invitation',
    MAIL_TYPES.staff_invitation.sample,
    ctx,
  );
  assert.equal(out.subject, 'You’re invited to TipMe’s admin area');
  const code = MAIL_TYPES.staff_invitation.sample.code;
  assert.ok(!visible(out.html).includes(code), 'not shown');
  assert.ok(!preheaderOf(out.html).includes(code));
  // Only inside the one-time link.
  assert.equal(out.html.split(code).length - 1, 1);
  assert.equal(out.text.split(code).length - 1, 1);
  assert.match(
    out.text,
    new RegExp(
      `Set up your authenticator: https://usetipme.xyz/ops\\?ml=staff_enrol#enrol=${code}`,
    ),
  );
  assert.ok(
    out.text.startsWith(
      'You’re invited to TipMe’s admin area\n\nSign in with this email address, then set up an authenticator app to finish. The link works once, for 30 minutes.\n\nSet up your authenticator: ',
    ),
    out.text,
  );
  assert.deepEqual(
    inside(out.html, 'tm-muted" style="margin:0;font-size:14px'),
    [
      'Don’t want this? Open the link, sign in, and choose Decline. If you weren’t expecting it at all, tell the person who runs your TipMe admin area.',
    ],
  );
  // The reset keeps its words.
  const reset = renderMail('staff_invitation', { code, kind: 'reset' }, ctx);
  assert.equal(reset.subject, 'Set up your TipMe admin authenticator again');
  assert.ok(
    reset.text.includes(
      'Your authenticator was reset, so your admin access is paused until you set up a new one. This link works once, for 30 minutes.',
    ),
  );
  assert.ok(!visible(reset.html).includes(code));
});

test('every security email from the boards carries the safety line', () => {
  for (const id of [
    'payout_destination_changed',
    'new_sign_in_notice',
    'phone_change_warning',
  ]) {
    const out = renderMail(id, MAIL_TYPES[id].sample, ctx);
    assert.ok(out.text.startsWith('Your account’s safety\n\n'), id);
    assert.match(out.html, /class="tm-tag"/, id);
  }
  // Mail about money and pages is not a safety notice.
  for (const id of ['tip_received', 'weekly_report', 'payment_account_ready'])
    assert.doesNotMatch(
      renderMail(id, MAIL_TYPES[id].sample, ctx).html,
      /class="tm-tag"/,
      id,
    );
});

const BEFORE_M2 = JSON.parse(
  readFileSync(
    new URL('./fixtures/text-before-m2.json', import.meta.url),
    'utf8',
  ),
);
const sentences = (text) =>
  text
    .split(/\n+|(?<=[.?!])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s && s !== '—');

test('every type’s words survive the move into blocks', () => {
  // The emails no board draws keep every sentence they had (the fixture is the text before M2).
  for (const { id, data, text } of BEFORE_M2) {
    const now = renderMail(id, data, ctx).text.replace(/\s+/g, ' ');
    for (const sentence of sentences(text))
      assert.ok(now.includes(sentence), `${id} lost: ${sentence}`);
  }
});

/** The words in each black panel of an email. */
const alarms = (html) => inside(html, 'bgcolor="#141210"');

test('the security notices put “if this wasn’t you” in the black panel', () => {
  const cases = [
    [
      'email_changed_notice',
      {},
      'Wasn’t you?',
      'If this wasn’t you, contact support@usetipme.xyz straight away.',
      true,
    ],
    [
      'recovery_started_notice',
      {},
      'Wasn’t you?',
      'If this wasn’t you, sign in now and cancel it in Settings.',
      true,
    ],
    [
      'recovery_completed_notice',
      {},
      'Wasn’t you?',
      'If this wasn’t you, contact support@usetipme.xyz straight away.',
      true,
    ],
    [
      'staff_invitation_declined',
      { own: true },
      'Wasn’t you?',
      'If this wasn’t you, someone else may be signed in to your account: tell whoever invited you.',
      false,
    ],
    [
      'staff_acted_alone',
      {},
      'Didn’t expect this?',
      'If you didn’t expect this, check it now.',
      false,
    ],
    [
      'staff_freeze_released',
      {},
      'Didn’t expect this?',
      'If you didn’t expect this, check it now.',
      false,
    ],
    [
      'staff_last_approver_removed',
      {},
      'Didn’t expect this?',
      'If you didn’t expect this, check it now.',
      false,
    ],
    [
      'staff_access_notice',
      {},
      'Didn’t expect this?',
      'If you weren’t expecting this, reply to this email straight away.',
      false,
    ],
    [
      'staff_access_notice',
      { change: 'removed' },
      'Didn’t expect this?',
      'If you weren’t expecting this, reply to this email.',
      false,
    ],
  ];
  for (const [id, extra, title, sentence, safety] of cases) {
    const out = renderMail(id, { ...MAIL_TYPES[id].sample, ...extra }, ctx);
    assert.deepEqual(alarms(out.html), [`${title} ${sentence}`], id);
    assert.ok(out.text.includes(`${title} ${sentence}`), id);
    // Said once, in the panel, not also in the text above it.
    assert.equal(out.text.split(sentence).length - 1, 1, `${id} once`);
    assert.equal(/class="tm-tag"/.test(out.html), safety, `${id} safety line`);
  }
  // Someone else's declined invitation, and a cancelled recovery (which can reach an address
  // that isn't the account's), have nothing to raise the alarm about.
  for (const id of ['staff_invitation_declined', 'recovery_cancelled_notice']) {
    const out = renderMail(id, MAIL_TYPES[id].sample, ctx);
    assert.deepEqual(alarms(out.html), [], id);
    assert.doesNotMatch(out.html, /class="tm-tag"/, id);
  }
  // Money and page emails keep their blocks.
  for (const id of [
    'withdrawal_paid',
    'withdrawal_failed',
    'tip_reversed',
    'milestone',
    'page_paused',
    'page_image_removed',
    'page_restored',
    'payment_account_action_needed',
    'provider_test',
  ])
    assert.deepEqual(
      alarms(renderMail(id, MAIL_TYPES[id].sample, ctx).html),
      [],
      id,
    );
});

test("a business's withdrawal names the business in the body only, and links to its page (R2-B)", () => {
  for (const id of ['withdrawal_paid', 'withdrawal_failed']) {
    const out = renderMail(
      id,
      { amountMinor: '250000', businessName: 'The Yellow Chilli' },
      ctx,
    );
    assert.match(out.text, /The Yellow Chilli/, id);
    assert.match(out.subject, /business/, id);
    assert.doesNotMatch(out.subject, /Yellow Chilli/, id);
    assert.doesNotMatch(preheaderOf(out.html), /Yellow Chilli/, id);
    assert.doesNotMatch(out.text, /your balance/, id);
    // A person's own withdrawal reads as it always has.
    const own = renderMail(id, { amountMinor: '250000' }, ctx);
    assert.doesNotMatch(own.subject, /business/, id);
  }
  const failed = renderMail(
    'withdrawal_failed',
    { amountMinor: '250000', businessName: 'The Yellow Chilli' },
    ctx,
  );
  assert.match(failed.text, /\/dashboard\/business/);
});

test("a business's bank change tells its owners which business, in the body only (R2-B)", () => {
  const data = {
    bankName: 'Guaranty Trust Bank',
    last4: '1234',
    previousBankName: 'Providus Bank',
    previousLast4: '6789',
  };
  const out = renderMail(
    'payout_destination_changed',
    { ...data, businessName: 'The Yellow Chilli' },
    ctx,
  );
  // Merge train 2: M2 redrew this email (facts rows, no sentence naming both banks), so the
  // business's name is a facts row and the opening line (the preview) names no one.
  assert.match(
    out.text,
    /The business’s next withdrawal goes to the new account/,
  );
  assert.match(out.text, /The Yellow Chilli/);
  assert.doesNotMatch(out.subject, /Yellow Chilli/);
  assert.doesNotMatch(preheaderOf(out.html), /Yellow Chilli/);
  assert.match(out.subject, /business/);
  const own = renderMail('payout_destination_changed', data, ctx);
  assert.match(own.text, /Your next withdrawal goes to the new account/);
  assert.doesNotMatch(own.text, /Business/);
  assert.equal(own.subject, 'Your TipMe bank account changed');
});

test('the monthly recap email names no amount in its subject, preview or body', () => {
  const out = renderMail(
    'monthly_recap',
    { month: '2026-10', tipCount: 41 },
    settingsCtx,
  );
  assert.equal(out.subject, 'Your monthly recap is ready');
  assert.match(out.text, /October 2026: 41 tips\./);
  assert.doesNotMatch(`${out.subject} ${out.text}`, /₦|NGN|\d,\d{3}/);
  assert.match(out.html, /\/dashboard\/reports\/month\/2026-10/);
});

test('a removed Page Studio photo is named plainly, and nothing else about it is said', () => {
  const mail = renderMail('page_image_removed', { image: 'studio_photo' }, ctx);
  assert.equal(mail.subject, 'We removed your page’s Page Studio photo');
  assert.match(
    mail.text,
    /TipMe staff removed the Page Studio photo from your page\./,
  );
  assert.throws(() =>
    renderMail('page_image_removed', { image: 'gallery' }, ctx),
  );
});

test('the owner-change email tells every owner what happened, in plain words, from security@', () => {
  const type = MAIL_TYPES.business_owner_change;
  assert.ok(type, 'business_owner_change is registered');
  assert.equal(type.category, 'security');
  assert.equal(type.sender, 'security');
  assert.equal(type.preference, null);
  assert.equal(type.tracking, false);
  const render = (data) => {
    const out = renderMail('business_owner_change', data, ctx);
    return {
      ...out,
      words: `${out.subject}\n${out.text}\n${visible(out.html)}`,
    };
  };
  const base = { businessName: 'The Yellow Chilli', ownerName: 'Tobi Adeyemi' };

  const blocked = render({
    ...base,
    change: 'removal_blocked',
    actorName: 'Ada Okafor',
    you: 'other',
  });
  assert.ok(
    blocked.text.includes(
      'Ada Okafor asked to remove Tobi Adeyemi as an owner of The Yellow Chilli. Nothing changed. TipMe checks any owner removal with both owners first.',
    ),
    blocked.text,
  );
  assert.equal(
    render({
      ...base,
      change: 'removal_blocked',
      actorName: 'Ada Okafor',
      you: 'owner',
    }).text.includes(
      'Ada Okafor asked to remove you as an owner of The Yellow Chilli.',
    ),
    true,
  );
  assert.equal(
    render({
      ...base,
      change: 'removal_blocked',
      actorName: 'Ada Okafor',
      you: 'actor',
    }).text.includes(
      'You asked to remove Tobi Adeyemi as an owner of The Yellow Chilli.',
    ),
    true,
  );

  const removed = render({ ...base, change: 'removed_by_tipme', you: 'other' });
  assert.ok(
    removed.text.includes(
      'TipMe removed Tobi Adeyemi as an owner of The Yellow Chilli.',
    ),
    removed.text,
  );
  const removedYou = render({
    ...base,
    change: 'removed_by_tipme',
    you: 'owner',
  });
  assert.ok(
    removedYou.text.includes(
      'TipMe removed you as an owner of The Yellow Chilli.',
    ),
    removedYou.text,
  );

  const stepped = render({ ...base, change: 'stepped_down', you: 'other' });
  assert.ok(
    stepped.text.includes(
      'Tobi Adeyemi stepped down as an owner of The Yellow Chilli.',
    ),
    stepped.text,
  );
  assert.ok(
    render({ ...base, change: 'stepped_down', you: 'owner' }).text.includes(
      'You stepped down as an owner of The Yellow Chilli.',
    ),
  );

  const invited = render({
    ...base,
    change: 'invited',
    ownerName: '@kemi',
    actorName: 'Ada Okafor',
    you: 'other',
  });
  assert.ok(
    invited.text.includes(
      'Ada Okafor invited @kemi to be an owner of The Yellow Chilli. An owner can change its bank and withdraw its money. Until they accept, you can cancel the invitation on your Business page.',
    ),
    invited.text,
  );
  // A link: nobody to name, and it reads right to the owner who made it too.
  const link = (you) =>
    render({
      businessName: base.businessName,
      change: 'invited',
      actorName: 'Ada Okafor',
      you,
    });
  const linkWords =
    ' made a link that invites an owner to The Yellow Chilli. Anyone with the link can open it, and the first person to accept becomes an owner. An owner can change its bank and withdraw its money. Until someone accepts, you can cancel the invitation on your Business page.';
  for (const [you, who] of [
    ['actor', 'You'],
    ['other', 'Ada Okafor'],
  ])
    assert.ok(link(you).text.includes(`${who}${linkWords}`), link(you).text);
  // Any other change names the owner.
  assert.throws(() =>
    renderMail(
      'business_owner_change',
      { businessName: base.businessName, change: 'joined', you: 'other' },
      ctx,
    ),
  );
  const joined = render({ ...base, change: 'joined', you: 'other' });
  assert.ok(
    joined.text.includes('Tobi Adeyemi is now an owner of The Yellow Chilli.'),
    joined.text,
  );
  assert.ok(
    render({ ...base, change: 'joined', you: 'owner' }).text.includes(
      'You are now an owner of The Yellow Chilli.',
    ),
  );
  // An invitation needs no word from support, so neither says to ask them to change owners.
  for (const out of [invited, joined])
    assert.ok(!out.text.includes('To change who owns a business'), out.text);

  for (const out of [blocked, removed, removedYou, stepped, invited, joined]) {
    // A support contact, the safety line, and never a name or the business in the subject.
    assert.match(out.text, /support@usetipme\.xyz/);
    assert.ok(out.text.startsWith('Your account’s safety\n\n'), out.text);
    for (const name of ['Ada', 'Tobi', 'Yellow Chilli'])
      assert.ok(!out.subject.includes(name), out.subject);
    // Neutral: nothing hints at a dispute, and no payment partner.
    assert.doesNotMatch(
      out.words,
      /dispute|takeover|conflict|paystack|flutterwave/i,
    );
  }
  // A blocked attempt needs who asked.
  assert.throws(() =>
    renderMail(
      'business_owner_change',
      { ...base, change: 'removal_blocked', you: 'other' },
      ctx,
    ),
  );
  assert.throws(() =>
    renderMail(
      'business_owner_change',
      { ...base, change: 'invited', you: 'other' },
      ctx,
    ),
  );
});

test('a username given by TipMe says so in fixed words, with no reason field', () => {
  const changed = renderMail(
    'username_assigned',
    { new: 'mtn', old: 'kemi' },
    ctx,
  );
  assert.equal(changed.subject, 'Your TipMe username has changed');
  assert.ok(
    changed.text.includes(
      'TipMe changed your username to @mtn. Your old link @kemi still leads to your page.',
    ),
  );
  const made = renderMail('username_assigned', { new: 'mtn', old: null }, ctx);
  assert.ok(made.text.includes('TipMe gave your account the username @mtn.'));
  // Its own words (the shared footer is checked elsewhere).
  for (const text of [changed.subject, changed.text, made.text]) {
    const own = text
      .split('\n')
      .filter((line) => /username/i.test(line))
      .join(' ');
    assert.equal(/[\u2013\u2014]/.test(own), false, own);
    assert.equal(/bachs|regulat|licen[cs]e/i.test(own), false, own);
  }
  assert.throws(() =>
    renderMail(
      'username_assigned',
      { new: 'mtn', old: 'kemi', reason: 'x' },
      ctx,
    ),
  );
});

test('the dispute hold email says the spec’s words with the amount, and nothing in the preview names it (You collect, Task 9)', () => {
  const out = renderMail('dispute_hold', { heldMinor: '950000' }, ctx);
  assert.ok(
    out.text.includes(
      'A payment to you is being questioned. We’ve held ₦9,500 until it’s settled.',
    ),
  );
  assert.doesNotMatch(out.subject, /₦|9,500/);
  assert.doesNotMatch(
    `${out.subject} ${out.text} ${out.html}`,
    /bachs|wallet|insured|protected/i,
  );
  assert.throws(() => renderMail('dispute_hold', { heldMinor: '0' }, ctx));
});

test('the rejected-bank email says the notice’s words, links to Get paid and names no partner (partner event gaps)', () => {
  assert.deepEqual(MAIL_TYPES.payout_bank_rejected.sample, {
    firstName: 'Ada',
  });
  assert.equal(MAIL_TYPES.payout_bank_rejected.category, 'account');
  assert.equal(MAIL_TYPES.payout_bank_rejected.preference, null);
  const out = renderMail('payout_bank_rejected', { firstName: 'Ada' }, ctx);
  assert.equal(out.subject, 'Your bank account wasn’t accepted');
  assert.ok(
    out.text.includes(
      'Our payment partner can’t pay to this account. Please add another.',
    ),
    out.text,
  );
  assert.ok(out.text.includes('Add another account'), out.text);
  assert.match(
    out.text,
    /https:\/\/usetipme\.xyz\/dashboard\/settings\?ml=payout_bank_rejected#get-paid/,
  );
  assert.ok(out.snapshot, 'kept as a snapshot: no secret in it');
  assert.doesNotMatch(`${out.subject} ${out.text} ${out.html}`, /bachs/i);
  assert.equal(/[\u2013\u2014]/.test(out.subject), false);
  assert.throws(() =>
    renderMail(
      'payout_bank_rejected',
      { firstName: 'Ada', bankName: 'Guaranty Trust Bank' },
      ctx,
    ),
  );
});

test('the bank-name emails say the notices’ words and name no provider, bank, number or name (bank-name check, Task 7)', () => {
  const review = renderMail('collect_bank_review', { firstName: 'Ada' }, ctx);
  assert.equal(review.subject, 'We’re checking your bank account');
  assert.ok(
    review.text.includes(
      'We’re checking your bank account by hand. Withdrawals wait until we’re done. We’ll tell you when it’s done.',
    ),
    review.text,
  );
  const refused = renderMail('collect_bank_refused', { firstName: 'Ada' }, ctx);
  assert.equal(refused.subject, 'Add a bank account in your name');
  assert.ok(
    refused.text.includes(
      'We couldn’t match this bank account to your name, so we removed it. Add an account in your name to withdraw.',
    ),
    refused.text,
  );
  assert.match(
    refused.text,
    /https:\/\/usetipme\.xyz\/dashboard\/withdraw\?ml=collect_bank_refused/,
  );
  for (const out of [review, refused]) {
    assert.ok(out.snapshot, 'kept as a snapshot: no secret in it');
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /bachs|kyc|verified identity|licen[cs]e|regulat|wallet/i,
    );
    assert.equal(/[\u2013\u2014]/.test(out.subject), false);
  }
  for (const id of ['collect_bank_review', 'collect_bank_refused'])
    assert.throws(() =>
      renderMail(id, { firstName: 'Ada', bankAccountName: 'ADA OKAFOR' }, ctx),
    );
});

// S4 gap 3 (owner, 18 Dec 2026): a You collect page paused for want of a bank, told once and weekly.
test('the paused-page email says the to-do’s words, links to Withdraw and names no partner', () => {
  assert.deepEqual(MAIL_TYPES.collect_page_paused.sample, {
    firstName: 'Ada',
    kind: 'paused',
  });
  assert.equal(MAIL_TYPES.collect_page_paused.category, 'account');
  assert.equal(MAIL_TYPES.collect_page_paused.preference, null);
  const first = renderMail(
    'collect_page_paused',
    { firstName: 'Ada', kind: 'paused' },
    ctx,
  );
  const weekly = renderMail(
    'collect_page_paused',
    { firstName: 'Ada', kind: 'still_paused' },
    ctx,
  );
  assert.equal(first.subject, 'Your page has paused tips');
  assert.equal(weekly.subject, 'Your page still has paused tips');
  for (const out of [first, weekly]) {
    assert.ok(
      out.text.includes(
        'Your page has paused tips. Add your bank account to start taking tips again.',
      ),
      out.text,
    );
    assert.ok(out.text.includes('Add bank account'), out.text);
    assert.match(
      out.text,
      /https:\/\/usetipme\.xyz\/dashboard\/withdraw\?ml=collect_page_paused/,
    );
    assert.ok(out.snapshot, 'kept as a snapshot: no secret in it');
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /bachs|licen[cs]ed|regulat|approved|insured|protected|wallet/i,
    );
    assert.equal(/[\u2013\u2014]/.test(out.subject), false);
  }
  assert.throws(() =>
    renderMail('collect_page_paused', { firstName: 'Ada', kind: 'x' }, ctx),
  );
});

test('a bank code names the bank it saves, and whose', () => {
  const about = { code: '482913', bankName: 'Access Bank', last4: '6789' };
  const own = renderMail('payout_destination_code', about, ctx);
  assert.match(
    own.text,
    /to have your TipMe withdrawals paid to Access Bank, account ending 6789\./,
  );
  const business = renderMail(
    'payout_destination_code',
    { ...about, whose: 'The Yellow Chilli' },
    ctx,
  );
  assert.match(
    business.text,
    /to have The Yellow Chilli’s TipMe withdrawals paid to Access Bank/,
  );
  for (const out of [own, business])
    assert.doesNotMatch(out.subject, /482913|6789|Access/);
});

test('a withdrawal code names the amount and the organisation', () => {
  const out = renderMail(
    'giving_withdrawal_code',
    { code: '482913', amountMinor: '5000050', organisation: 'Grace Assembly' },
    ctx,
  );
  assert.match(
    out.text,
    /a withdrawal of ₦50,000\.50 from Grace Assembly’s TipMe balance\./,
  );
  assert.doesNotMatch(out.subject, /482913|50,000/);
});

test('the closing code says what it does and that it can’t be undone', () => {
  const out = renderMail('account_close_code', { code: '482913' }, ctx);
  assert.match(out.text, /can’t be undone/);
  assert.match(out.text, /contact support@usetipme\.xyz straight away/);
  assert.doesNotMatch(out.subject, /482913/);
});

test('the organisation withdrawal code mail names no partner and implies no approval', () => {
  const out = renderMail('giving_withdrawal_code', { code: '482913' }, ctx);
  assert.equal(out.subject, 'Confirm your organisation’s withdrawal');
  assert.ok(out.text.includes('482913'), out.text);
  assert.doesNotMatch(
    `${out.subject} ${out.text} ${out.html}`,
    /bachs|licen[cs]ed|regulated|approved|insured|protected/i,
  );
  assert.ok(
    !out.subject.includes('482913'),
    'the code is never in the subject',
  );
  assert.equal(out.snapshot, null, 'a security mail keeps no snapshot');
});

test('the organisation withdrawal outcome mails: one wording, no invented digits, link to the organisation', () => {
  const organisationId = '01a18300-0000-7000-8000-00000000c0f1';
  const base = {
    organisationName: 'Grace Assembly',
    amountMinor: '10000000',
    organisationId,
  };
  const known = renderMail(
    'giving_withdrawal_paid',
    { ...base, last4: '1234' },
    ctx,
  );
  assert.match(known.subject, /is on its way/);
  assert.doesNotMatch(known.subject, /was paid/);
  assert.match(known.text, /is on its way to your bank ending 1234\./);
  // The bank row can't be read: no digits at all, never a placeholder.
  const unknown = renderMail('giving_withdrawal_paid', base, ctx);
  assert.match(unknown.text, /is on its way to your bank\./);
  assert.doesNotMatch(unknown.text, /ending|•|your bank[^.]*\d/);
  assert.equal(
    renderMail('giving_withdrawal_paid', { ...base, last4: undefined }, ctx)
      .subject,
    unknown.subject,
  );
  for (const [id, out] of [
    ['giving_withdrawal_paid', unknown],
    [
      'giving_withdrawal_failed',
      renderMail('giving_withdrawal_failed', base, ctx),
    ],
  ])
    assert.ok(
      out.html.includes(`/dashboard/giving/settlement?org=${organisationId}`),
      id,
    );
});

// Live payments hold (review item 4): one person closing live payments tells every owner who, when
// and why, through the lone-admin alert; the wording says closing needs no second person.
test('the acted-alone email for a switch closed by one person says who, when and why', () => {
  const out = renderMail(
    'staff_acted_alone',
    {
      personHint: 'a•••@example.com',
      action: 'Turn a money switch on or off',
      closedAlone: 'Live payments',
      why: 'Partner is charging cards twice',
      at: '2026-12-14T09:05:00.000Z',
    },
    ctx,
  );
  assert.match(
    out.text,
    /a•••@example\.com turned off Live payments on their own/,
  );
  assert.match(out.text, /Who: a•••@example\.com/);
  assert.match(out.text, /When: 14 Dec 2026, 10:05/);
  assert.match(out.text, /Why: Partner is charging cards twice/);
  assert.doesNotMatch(out.text, /nobody else was available/);
  // The preview line names nobody.
  assert.doesNotMatch(preheaderOf(out.html), /example\.com|Partner/);
  // Without the new fields the email reads as before.
  const plain = renderMail(
    'staff_acted_alone',
    { personHint: 'a•••@example.com', action: 'Change a page’s fee' },
    ctx,
  );
  assert.match(plain.text, /because nobody else was available to approve it/);
});

// PR B (owner, 17 Dec 2026): a tip email to a You collect recipient with no bank asks for the bank
// account, with one button to the one place to add it.
const hrefs = (html) =>
  [...html.matchAll(/href="([^"]+)"/g)].map((m) =>
    m[1].replaceAll('&amp;', '&'),
  );

test('the tip email for a collect page with no bank says to add the bank account and links to Withdraw', () => {
  const out = renderMail(
    'tip_received',
    { ...MAIL_TYPES.tip_received.sample, hasNote: false, addBank: true },
    ctx,
  );
  assert.ok(
    out.text.includes('Add your bank account to withdraw it.'),
    out.text,
  );
  assert.ok(out.text.includes('Add bank account'), out.text);
  assert.doesNotMatch(out.text, /See your tips/);
  const link = hrefs(out.html).find((href) =>
    href.includes('/dashboard/withdraw'),
  );
  assert.ok(link, 'a link to Withdraw');
  assert.equal(new URL(link).searchParams.get('ml'), 'add_bank_details');
  assert.doesNotMatch(out.html, /\/dashboard\/tips/);
  // The money is kept for them, not in a balance they can withdraw from: no balance line.
  assert.ok(
    out.text.includes('Kept for you until you add your bank account.'),
    out.text,
  );
  assert.doesNotMatch(out.text, /in your balance now|You can withdraw from/);
});

test('with a note and no bank, the note can still be read: a Read it on TipMe link to the tips', () => {
  const out = renderMail(
    'tip_received',
    { ...MAIL_TYPES.tip_received.sample, hasNote: true, addBank: true },
    ctx,
  );
  assert.ok(out.text.includes('Read it on TipMe'), out.text);
  assert.ok(hrefs(out.html).some((href) => href.includes('/dashboard/tips')));
  assert.ok(
    hrefs(out.html).some((href) => href.includes('/dashboard/withdraw')),
  );
  assert.ok(out.text.includes('Add bank account'), out.text);
});

test('the tip email for everyone else is unchanged', () => {
  for (const data of [
    MAIL_TYPES.tip_received.sample,
    { ...MAIL_TYPES.tip_received.sample, addBank: false },
  ]) {
    const out = renderMail('tip_received', data, ctx);
    assert.ok(!out.text.includes('Add your bank account'), out.text);
    assert.ok(out.text.includes('Read it on TipMe'), out.text);
    assert.ok(out.text.includes('It is in your balance now.'), out.text);
    assert.match(out.html, /\/dashboard\/tips/);
  }
});

test('the tip email’s preview line matches its body: kept, not in a balance, for a page with no bank', () => {
  const withBank = renderMail(
    'tip_received',
    MAIL_TYPES.tip_received.sample,
    ctx,
  );
  const noBank = renderMail(
    'tip_received',
    { ...MAIL_TYPES.tip_received.sample, addBank: true },
    ctx,
  );
  assert.match(preheaderOf(withBank.html), /It is in your balance now\./);
  assert.match(
    preheaderOf(noBank.html),
    /Kept for you until you add your bank account\./,
  );
  assert.doesNotMatch(preheaderOf(noBank.html), /balance/);
});

test('the withdrawal PIN emails say what happened and what to do, and never hold a PIN', () => {
  const set = renderMail('withdrawal_pin_changed', { how: 'set' }, ctx);
  assert.equal(set.subject, 'Your TipMe withdrawal PIN is set');
  assert.doesNotMatch(set.text, /24 hours/);
  const reset = renderMail(
    'withdrawal_pin_changed',
    { how: 'reset', withdrawalsFrom: '2026-12-25T14:10:00.000Z' },
    ctx,
  );
  assert.equal(reset.subject, 'Your TipMe withdrawal PIN was changed');
  assert.match(reset.text, /withdrawals wait 24 hours/);
  assert.match(reset.text, /25 Dec 2026, 15:10/, 'Lagos time');
  const locked = renderMail('withdrawal_pin_locked', {}, ctx);
  assert.match(
    locked.text,
    /The wrong PIN was entered 5 times\. Your balance is safe\./,
  );
  for (const out of [set, reset, locked]) {
    assert.match(out.text, /Wasn’t you\?/);
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /bachs|licen[cs]ed|regulated|approved|insured/i,
    );
    assert.equal(out.snapshot, null, 'a security mail keeps no snapshot');
  }
  for (const extra of [{ pin: '4826' }, { withdrawalsFrom: 'soon' }])
    assert.throws(() =>
      renderMail('withdrawal_pin_changed', { how: 'set', ...extra }, ctx),
    );
});

test('the live API key code and the browser-use mail name no partner, imply no approval, hold no key', () => {
  const code = renderMail('developer_live_key_code', { code: '482913' }, ctx);
  assert.equal(code.subject, 'Confirm your live key or webhook');
  assert.ok(code.text.includes('482913'));
  assert.ok(!code.subject.includes('482913'));
  const used = renderMail(
    'api_key_used_in_browser',
    { name: 'Shop server', mode: 'live', last4: 'h3Kd' },
    ctx,
  );
  assert.equal(used.subject, 'A secret API key was used from a web browser');
  assert.match(used.text, /Shop server/);
  assert.match(used.text, /h3Kd/);
  assert.doesNotMatch(used.text, /tm_(live|test)_sk_/);
  for (const out of [code, used]) {
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /bachs|licen[cs]ed|regulated|approved|insured|protected/i,
    );
    assert.equal(out.snapshot, null, 'a security mail keeps no snapshot');
  }
  assert.throws(() =>
    renderMail(
      'api_key_used_in_browser',
      { name: 'x', mode: 'live', last4: 'h3Kd', key: 'tm_live_sk_x' },
      ctx,
    ),
  );
});

test('the live key code covers making and rolling; the new-key notice names the key, never the key', () => {
  const code = renderMail('developer_live_key_code', { code: '482913' }, ctx);
  assert.match(code.text, /make or roll a live API key/);
  assert.match(code.text, /make or roll a live API key, change a live webhook/);
  for (const how of ['made', 'rolled']) {
    const notice = renderMail(
      'developer_live_key_made',
      { name: 'Shop server', last4: 'h3Kd', how },
      ctx,
    );
    assert.equal(notice.subject, 'A new live API key was made on your account');
    assert.match(notice.text, /Shop server/);
    assert.match(notice.text, /h3Kd/);
    assert.match(notice.text, how === 'made' ? /was made/ : /was rolled/);
    assert.match(notice.text, /revoke it/);
    assert.doesNotMatch(notice.text, /tm_(live|test)_(sk|pk)_/);
    assert.doesNotMatch(
      `${notice.subject} ${notice.text} ${notice.html}`,
      /bachs|licen[cs]ed|regulated|approved|insured|protected/i,
    );
    assert.equal(notice.snapshot, null, 'a security mail keeps no snapshot');
  }
  assert.throws(() =>
    renderMail(
      'developer_live_key_made',
      { name: 'x', last4: 'h3Kd', how: 'made', key: 'tm_live_sk_x' },
      ctx,
    ),
  );
});

test('fix round 1 (I-1): the code covers apps; app secrets and own-app live access send the notice', () => {
  const code = renderMail('developer_live_key_code', { code: '482913' }, ctx);
  assert.match(code.text, /give your own app live access/);
  const cases = {
    app_secret_made:
      /client secret for your app “Example Books”, ending h3Kd, was made/,
    app_secret_rolled:
      /client secret for your app “Example Books” was rolled on your TipMe account\. The new secret ends h3Kd/,
    app_live_access:
      /Your app “Example Books” was given access to your live account/,
  };
  for (const [how, words] of Object.entries(cases)) {
    const notice = renderMail(
      'developer_live_key_made',
      { name: 'Example Books', last4: 'h3Kd', how },
      ctx,
    );
    assert.equal(
      notice.subject,
      how === 'app_live_access'
        ? 'An app was given live access to your account'
        : 'A live app secret was made on your account',
    );
    assert.match(notice.text, words);
    assert.match(notice.text, /Developers, Apps/);
    assert.doesNotMatch(notice.text, /tm_cs_|tm_oat_|tm_ort_/);
    assert.equal(notice.snapshot, null);
  }
});

test('an app review email names the app, carries staff’s reason word for word, and no secret', () => {
  for (const decision of [
    'approved',
    'rejected',
    'changes_approved',
    'changes_rejected',
    'suspended',
    'restored',
  ]) {
    const reason =
      decision === 'approved' ? null : 'The privacy link is broken.';
    const out = renderMail(
      'developer_app_review',
      { appName: 'Example Books', decision, reason },
      ctx,
    );
    assert.match(out.subject, /Example Books/);
    if (reason) assert.match(out.text, /The privacy link is broken\./);
    else assert.doesNotMatch(out.text, /reason:/);
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /tm_cs_|app_[0-9A-Za-z]{24}|bachs|licen[cs]ed|regulat|approved|insured|protected/i,
    );
  }
});

test('a live webhook added, moved or given a new secret sends the notice, naming only its host', () => {
  const words = {
    webhook_made: /A live webhook to hooks\.example\.com was added/,
    webhook_moved: /was changed to hooks\.example\.com/,
    webhook_rolled:
      /signing secret of your live webhook to hooks\.example\.com was rolled.+ends uvwx/,
  };
  for (const [how, expected] of Object.entries(words)) {
    const notice = renderMail(
      'developer_live_key_made',
      {
        name: 'hooks.example.com',
        last4: 'uvwx',
        how,
        host: 'hooks.example.com',
      },
      ctx,
    );
    assert.equal(notice.subject, 'A live webhook changed on your account');
    assert.match(notice.text, expected);
    assert.match(notice.text, /delete it now under Developers, Webhooks/);
  }
});

test('fix round 2: a live webhook address set on an app sends the notice, naming only its host', () => {
  const notice = renderMail(
    'developer_live_key_made',
    {
      name: 'Example Books',
      last4: 'uvwx',
      how: 'app_webhook_live',
      host: 'hooks.example.com',
    },
    ctx,
  );
  assert.equal(notice.subject, 'A live webhook address was set on your app');
  assert.match(
    notice.text,
    /live webhook address for your app “Example Books” was set to hooks\.example\.com/,
  );
  assert.match(notice.text, /connected accounts’ live events/);
  assert.match(notice.text, /Developers, Apps/);
  assert.equal(notice.snapshot, null);
  // The host only for this kind; never a path or query.
  assert.throws(() =>
    renderMail(
      'developer_live_key_made',
      {
        name: 'x',
        last4: 'h3Kd',
        how: 'app_webhook_live',
        host: 'a.example/x?y',
      },
      ctx,
    ),
  );
});
