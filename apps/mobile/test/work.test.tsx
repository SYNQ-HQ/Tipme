import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import type { MyInvitation } from '@tipme/contracts';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { ADAEZE } from './made-up/parts/business';
import { noPage } from './no-page';
import { flip, open, wordsOn } from './open';
import { linkOf, sharedPictures } from './shared-picture';
import { press, type } from './signed-out';
import { answer, goBack, pages } from './steps';
import { Ask } from '~/ui/ask';

jest.mock('react-native-view-shot', () => ({
  captureRef: () => Promise.resolve('file:///taken.png'),
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === 'string' ? part : part.uri))
        .join('/');
    }
    move() {
      return Promise.resolve();
    }
  }
  return { File, Directory: File, Paths: { cache: 'cache' } };
});

// Where someone works, on an iPhone (the board, batch 22): a place is one list, and what is on it pages of its own.
const server = stubServer();
const asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
beforeEach(() => {
  localStorage.clear();
  asked.mockReset();
});
afterEach(() => {
  say('');
  location.hash = '';
});

const WORK = '/v1/me/work';
const [HERE] = me['/v1/me/work'].data;
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const sentTo = (path: string) =>
  server.sent.filter((one) => one.url === path).map((one) => one.body);
/** Mama Put, as it is opened from the account. */
const place = async () => {
  await open(`/dashboard/work?at=${ADAEZE}`);
  await screen.findByRole('switch', { name: /^On shift/ });
};
const INVITED: MyInvitation = {
  id: 'b0000000-0000-4000-8000-000000000003',
  businessId: 'b0000000-0000-4000-8000-000000000001',
  businessName: 'Ikoyi Grill House',
  locationName: 'Awolowo Road',
  kind: 'staff',
  verified: true,
  expiresAt: '2027-01-04T09:00:00.000Z',
};
/** What TipMe counts for them, which says whether an invitation is worth waiting for. */
const counted = (works: number, invitations: number) => {
  const roles = me['/v1/me/business-roles'].data;
  server.answers['GET /v1/me/business-roles'] = () =>
    json({
      data: { ...roles, works: roles.works.slice(0, works), invitations },
    });
};
const inviting = (...invitations: MyInvitation[]) => {
  server.answers[`GET ${WORK}/invitations`] = () =>
    json({ data: { invitations, blocked: [] } });
};
const nowhere = (invitations: number) => {
  counted(0, invitations);
  server.answers[`GET ${WORK}`] = () => json({ data: [] });
};

test('a place is one list: the shift, what they ask, how they are seen, and leaving', async () => {
  await place();
  expect(pages()).toEqual(['work']);
  await button(
    'They ask to keep 10% of your tips. Nothing changes unless you accept',
  );
  await button('How customers see you, Adaeze');
  await button('Your code there');
  await button('Notes about you, 2');
  await button('Report Mama Put Lekki');
  await button('Leave');
  const words = wordsOn(screen);
  expect(words).toContain('Mama Put Lekki, Admiralty Way');
  expect(words).toContain('Customers see people on shift first');
  expect(words).toContain('You keep all');
  expect(words).toContain('Only TipMe sees a report.');
  // The invitation from somewhere else is not this place's.
  expect(words).not.toContain('Ikoyi Grill House');
});
test('a shift starts only once the server says so', async () => {
  await place();
  const shift = () => screen.getByRole('switch', { name: /^On shift/ });
  const start = `POST ${WORK}/${ADAEZE}/shift/start`;
  server.answers[start] = () => refused('TIPS_PAUSED_HERE', 409);
  await flip(shift());
  await screen.findByText(
    'Tips here are paused right now, so a shift can’t start.',
  );
  expect(shift()).not.toBeChecked();
  delete server.answers[start];
  await flip(shift());
  await waitFor(() => expect(shift()).toBeChecked());
  expect(wordsOn(screen)).toMatch(
    /Since \d\d:\d\d\. Ends by itself after 14 hours/,
  );
  await flip(shift());
  await waitFor(() => expect(shift()).not.toBeChecked());
});
test('while tips there are paused there is no shift to start, and the code says when it works again', async () => {
  server.answers[`GET ${WORK}`] = () =>
    json({ data: [{ ...HERE, tipsPaused: true }] });
  await open(`/dashboard/work?at=${ADAEZE}`);
  await screen.findByText('Your tips are paused here');
  expect(screen.queryByRole('switch', { name: /^On shift/ })).toBeNull();
  await press('Your code there');
  await screen.findByText('It works again when your tips are back on.');
});

test('a share is answered on its own page, and a refusal decides nothing', async () => {
  await place();
  await press(/^They ask to keep 10%/);
  await screen.findByText('They ask to keep 10%');
  expect(wordsOn(screen)).toMatch(
    /You’d keep 90% of tips there from \d+ \w+, after TipMe’s fee\. If you say no, nothing changes and they aren’t told\./,
  );
  const shares = await (await fetch(`https://api.test${WORK}/shares`)).json();
  const path = `${WORK}/shares/${shares.data[0].agreementId}/decline`;
  server.answers[`POST ${path}`] = () => refused('SHARE_NOT_OPEN', 409);
  await press('Decline');
  await screen.findByText('This proposal can’t be answered any more.');
  expect(pages()).toEqual(['work', 'share']);
  delete server.answers[`POST ${path}`];
  await press('Decline');
  await waitFor(() => expect(pages()).toEqual(['work']));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^They ask/ })).toBeNull(),
  );
  expect(sentTo(path)).toHaveLength(2);
});
test('accepted, the split shows from the day it starts, and opens what it means', async () => {
  await place();
  await press(/^They ask to keep 10%/);
  await press('Accept');
  await waitFor(() => expect(pages()).toEqual(['work']));
  await press(/^Share of tips, You keep 90% from \d+ \w+$/);
  await screen.findByText(/^From \d+ \w+ \d+ you keep 90%/);
  expect(wordsOn(screen)).toContain('Tips on your own page are never shared.');
});
test('another split can be suggested: every one but theirs', async () => {
  await place();
  await press(/^They ask to keep 10%/);
  await press('Suggest another split');
  expect(pages()).toEqual(['work', 'share', 'suggest']);
  const splits = () =>
    screen.getAllByRole('radio').map((one) => one.props.accessibilityLabel);
  expect(splits()).toEqual([
    'You keep it all',
    'You keep 80%. They keep 20%',
    'You keep 70%. They keep 30%',
    'You keep 50%. They keep 50%',
  ]);
  await fireEvent.press(screen.getByRole('radio', { name: /^You keep 80%/ }));
  await press('Send');
  await waitFor(() => expect(pages()).toEqual(['work']));
  await screen.findByText('You suggested keeping 80%');
  expect(server.sent.at(-1)?.body).toEqual({ businessBps: 2000 });
});
test('what was shared so far stands on the share’s page', async () => {
  server.answers[`GET ${WORK}/shared`] = () =>
    json({
      data: [
        {
          memberId: ADAEZE,
          monthMinor: '45000',
          monthTips: 1,
          totalMinor: '120000',
        },
      ],
    });
  await place();
  await press(/^Share of tips/);
  await screen.findByText(/You shared/);
  const words = wordsOn(screen);
  expect(words).toMatch(/₦\s*450/);
  expect(words).toMatch(/₦\s*1,200/);
  expect(words).toContain('this month, from 1 tip.');
});

test('the name, the photo and the total are kept together, by the tick', async () => {
  await place();
  await press(/^How customers see you/);
  const total = () =>
    screen.getByRole('switch', { name: 'Show them my tip total' });
  await screen.findByLabelText('Name');
  // They have none, so there is none to show.
  expect(wordsOn(screen)).toContain('There is none on your page yet');
  expect(barButton('Save')!.off).toBe(true);
  await type('Name', '   ');
  await barButton('Save')!.press();
  await screen.findByText('Use 1 to 30 characters.');
  expect(server.sent).toEqual([]);
  await type('Name', 'Ada');
  await flip(total());
  const amounts = `PATCH ${WORK}/${ADAEZE}/share-amounts`;
  server.answers[amounts] = () => refused('INTERNAL_ERROR');
  await barButton('Save')!.press();
  await screen.findByText('That didn’t go through. Please try again.');
  expect(pages()).toEqual(['work', 'seen']);
  delete server.answers[amounts];
  await barButton('Save')!.press();
  await waitFor(() => expect(pages()).toEqual(['work']));
  await button('How customers see you, Ada');
  expect(sentTo(`${WORK}/${ADAEZE}`).at(-1)).toEqual({
    shownName: 'Ada',
    showPhoto: true,
  });
  expect(sentTo(`${WORK}/${ADAEZE}/share-amounts`).at(-1)).toEqual({
    share: true,
  });
});
test('going back from a name not kept asks first', async () => {
  await place();
  await press(/^How customers see you/);
  await type('Name', 'Ada');
  await goBack();
  expect(asked.mock.calls.at(-1)?.[0]).toBe('Discard changes?');
  expect(pages()).toEqual(['work', 'seen']);
  await answer(asked, 'Discard');
  expect(pages()).toEqual(['work']);
});

test('their code there is a card to share', async () => {
  await place();
  await press('Your code there');
  await screen.findByLabelText(
    /^Your code at Mama Put Lekki, Admiralty Way: QR code for/,
  );
  const words = wordsOn(screen);
  expect(words).toContain('Tip Adaeze');
  expect(words).toContain('If you leave, it opens your own page.');
  const share = jest
    .spyOn(Share, 'share')
    .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await press('Share');
  await waitFor(() => expect(sharedPictures(share)).toHaveLength(1));
  expect(sharedPictures(share)[0]).toMatchObject({
    file: expect.stringContaining('tipme-mama-put-admiralty-badge.png'),
    ...linkOf(expect.stringContaining('/b/mama-put/admiralty/adaeze?src=qr')),
  });
});
test('a note is reported from the note, and then says so', async () => {
  await place();
  await press('Notes about you, 2');
  const note = await screen.findByLabelText(
    /^She kept our table when we ran late\./,
  );
  expect(wordsOn(screen)).toContain('Went the extra mile');
  await fireEvent(note, 'accessibilityAction', {
    nativeEvent: { actionName: 'report' },
  });
  await screen.findByText('Something else');
  expect(pages()).toEqual(['work', 'notes', 'report-note']);
  await fireEvent.press(screen.getByRole('radio', { name: 'Something else' }));
  await press('Send report');
  await waitFor(() => expect(pages()).toEqual(['work', 'notes']));
  await screen.findByText(/^You reported this\./);
  expect(server.sent.at(-1)?.body).toEqual({ reason: 'other' });
});
test('notes that didn’t load can be tried again', async () => {
  server.answers[`GET ${WORK}/notes`] = () => refused('INTERNAL_ERROR');
  await place();
  await press('Notes about you');
  await screen.findByText('Your notes didn’t load');
  delete server.answers[`GET ${WORK}/notes`];
  await press('Try again');
  await screen.findByText('She kept our table when we ran late.');
});

test('a report goes to TipMe, with why and what they add', async () => {
  await place();
  await press('Report Mama Put Lekki');
  expect(wordsOn(screen)).toContain('Only TipMe reads this. They aren’t told.');
  await fireEvent.press(
    screen.getByRole('radio', { name: 'The share isn’t what we agreed' }),
  );
  await type('Tell us more, if you like', ' We said 5%. ');
  await press('Send report');
  await waitFor(() => expect(pages()).toEqual(['work']));
  expect(sentTo(`${WORK}/${ADAEZE}/report-business`)).toEqual([
    { reason: 'wrong_share', body: 'We said 5%.' },
  ]);
});
test('leaving asks first, and a refusal keeps them there', async () => {
  await place();
  const leave = `POST ${WORK}/${ADAEZE}/leave`;
  server.answers[leave] = () => refused('INTERNAL_ERROR');
  await press('Leave');
  expect(asked.mock.calls.at(-1)?.slice(0, 2)).toEqual([
    'Leave Mama Put Lekki, Admiralty Way?',
    'You stop showing there straight away. Your tips stay yours.',
  ]);
  expect(server.sent).toEqual([]);
  await answer(asked, 'Leave');
  await screen.findByText('That didn’t go through. Please try again.');
  await button('Leave');
  delete server.answers[leave];
  await press('Leave');
  await answer(asked, 'Leave');
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Leave' })).toBeNull(),
  );
});

test('with more than one thing, Work lists them, and an accepted invitation is a place', async () => {
  await open('/dashboard/work');
  await button('Mama Put Lekki, Admiralty Way');
  await press('Ikoyi Grill House, Awolowo Road, Wants you on their team');
  await screen.findByText('Ikoyi Grill House wants you on their team');
  await press('Accept');
  await waitFor(() => expect(pages()).toEqual(['work']));
  await press('Ikoyi Grill House, Awolowo Road');
  await screen.findByRole('switch', { name: /^On shift/ });
  expect(pages()).toEqual(['work', 'place']);
});
test('one invitation and nothing else opens straight away, with its answer at the foot', async () => {
  nowhere(1);
  inviting({ ...INVITED, verified: false });
  await open('/dashboard/work');
  await screen.findByText('Ikoyi Grill House wants you on their team');
  const words = wordsOn(screen);
  expect(words).toContain(
    'Tips there go to your own balance. You can leave any time.',
  );
  expect(words).toContain('Awolowo Road');
  expect(words).toContain('Nothing');
  expect(words).toContain('TipMe hasn’t checked this business yet.');
  nowhere(0);
  inviting();
  server.answers[`POST ${WORK}/invitations/decline`] = () =>
    json({ data: null });
  await press('Decline');
  await screen.findByText('You don’t work anywhere on TipMe yet');
});
test('a manager is asked to manage, not to be tipped', async () => {
  nowhere(1);
  inviting({ ...INVITED, kind: 'manager', role: 'location_manager' });
  await open('/dashboard/work');
  await screen.findByText('Ikoyi Grill House wants you to manage a place');
  expect(wordsOn(screen)).not.toContain('They keep');
});
test('stopping their invitations asks first, and can be undone', async () => {
  await open('/dashboard/work');
  await press(/^Ikoyi Grill House/);
  await press('Stop invitations');
  expect(asked.mock.calls.at(-1)?.slice(0, 2)).toEqual([
    'Stop their invitations?',
    'Ikoyi Grill House won’t be able to invite you again.',
  ]);
  await answer(asked, 'Stop');
  await waitFor(() => expect(pages()).toEqual(['work']));
  await screen.findByText('Invitations you stopped');
  await press('Allow Ikoyi Grill House again');
  await button(/^Ikoyi Grill House, Awolowo Road/);
});
test('an invitation’s link opens on it; one that was used says so', async () => {
  const preview = `POST ${WORK}/invitations/preview`;
  server.answers[preview] = () =>
    json({ data: { ...INVITED, businessName: 'Bar Beach', kind: 'staff' } });
  await open('/dashboard/work#join=ABCDEFGHIJKLMNOP');
  await screen.findByText('Bar Beach wants you on their team');
  // Nobody can stop invitations that weren't sent to them.
  expect(screen.queryByRole('button', { name: 'Stop invitations' })).toBeNull();
  location.hash = '';
  server.answers[preview] = () => refused('INVITATION_INVALID', 404);
  await open('/dashboard/work#join=ABCDEFGHIJKLMNOP');
  await screen.findByText('That invitation isn’t valid any more');
});
test('someone with no page is shown how to turn it on before accepting', async () => {
  noPage(server);
  nowhere(1);
  inviting(INVITED);
  server.answers[`POST ${WORK}/invitations/accept`] = () =>
    refused('MEMBER_NOT_TIPPABLE', 409);
  await open('/dashboard/work');
  await press('Accept');
  await screen.findByText('Your TipMe page needs to be live first.');
  await fireEvent.press(
    screen.getByRole('link', { name: 'Turn on your own page' }),
  );
  await waitFor(() =>
    expect(screen).toHavePathname('/dashboard/settings/own-page'),
  );
});
test('nothing loaded says so and tries again', async () => {
  server.answers[`GET ${WORK}`] = () => refused('INTERNAL_ERROR');
  inviting();
  counted(1, 0);
  await open('/dashboard/work');
  await screen.findByText('That didn’t load');
  delete server.answers[`GET ${WORK}`];
  await press('Try again');
  await screen.findByRole('switch', { name: /^On shift/ });
});
test('the account opens each place on its own, and says when an invitation waits', async () => {
  await open('/dashboard/more');
  await fireEvent.press(
    await screen.findByRole('link', {
      name: 'Mama Put Lekki, Admiralty Way, You get tips here',
    }),
  );
  await waitFor(() => expect(screen).toHaveSearchParams({ at: ADAEZE }));
  await open('/dashboard/more');
  await fireEvent.press(
    await screen.findByRole('link', { name: 'Invitation to work somewhere' }),
  );
  await waitFor(() => expect(screen).toHavePathname('/dashboard/work'));
});
