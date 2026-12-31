import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import type { InvitationRow, ManagerRow } from '@tipme/contracts';
import { API, AT, changed, ID, manager, PEOPLE, seenAs } from './business-help';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { flip, open, wordsOn } from './open';
import { sharedPictures } from './shared-picture';
import { at, button, follow, link, press, words } from './seen';
import { answer } from './steps';
import { Ask } from '~/ui/ask';

jest.mock('react-native-view-shot', () => ({
  captureRef: async () => 'file:///tmp/taken.png',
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
  return { File, Directory: File, Paths: { cache: { uri: 'file:///cache' } } };
});

// A business's team on the iPhone (the board, batch 24): everyone by place, a page for each, and what the
// business does about them.
const server = stubServer();
const TEAM = `${AT}/team`;
let asked: jest.SpyInstance;
beforeEach(() => {
  asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
});
afterEach(() => asked.mockRestore());
const sent = (path: RegExp) =>
  waitFor(() =>
    expect(server.sent.some(({ url }) => path.test(url))).toBe(true),
  );

describe('the team', () => {
  test('by place, who is on shift, who is invited and who runs it', async () => {
    await open(TEAM);
    await link('Zuri, On shift');
    await link('Adaeze, @adaeze');
    await link(
      /^tunde@example\.com, Yaba\. Works until \d+ [A-Z][a-z]+, Waiting$/,
    );
    await words(/Adaeze Okon, you.*Owner/s);
    await link('Ngozi Bello, Yaba, Manager');
    await link('Share of tips');
    expect(barButton('Invite someone')).not.toBeNull();
  });
  test('nobody yet: the one thing to do', async () => {
    server.answers[`GET ${API}/members`] = () => json({ data: [] });
    server.answers[`GET ${API}/invitations`] = () => json({ data: [] });
    await open(TEAM);
    await words(/Nobody here yet/);
    await follow('Invite someone');
    await at(`${AT}/invite`);
  });
  test('it didn’t load, and trying again', async () => {
    server.answers[`GET ${API}/members`] = () => refused('INTERNAL_ERROR');
    await open(TEAM);
    await words(/didn’t load/);
    server.answers = {};
    await press('Try again');
    await link('Zuri, On shift');
  });
  test('a manager has nobody to remove from running it, and asks nobody for a share', async () => {
    await seenAs(server, manager);
    await open(TEAM);
    await link(/^Femi/);
    expect(screen.queryByRole('link', { name: /^Ngozi Bello/ })).toBeNull();
  });
  test('an owner whose invitation was cancelled can be invited again', async () => {
    await changed<InvitationRow[]>(server, `${API}/invitations`, (rows) => [
      ...rows,
      {
        ...rows[0]!,
        id: 'again',
        kind: 'manager',
        role: 'owner',
        email: 'second@example.com',
        state: 'revoked',
        needsCode: true,
      } as InvitationRow,
    ]);
    await open(TEAM);
    await words(/Owners to invite again/);
    await follow(/^second@example\.com/);
    await at(`${AT}/invite`);
  });
});

describe('one of them', () => {
  const zuri = `${TEAM}/${PEOPLE.zuri}`;
  test('their week, their share and their code', async () => {
    await open(zuri);
    await words(/@zuri, Admiralty Way/);
    await words(/Tips this week\s+12/);
    await words(/Notes\s+5/);
    await words(/Amount\s+₦34,800/);
    await link('Share of tips, Keeps 90%');
    await follow('Their code');
    await words(/Tip Zuri/);
    await words(/Mama Put Lekki, Admiralty Way/);
    await screen.findByLabelText(/^Zuri’s badge/);
  });
  test('one who shares no amount', async () => {
    await open(`${TEAM}/${PEOPLE.femi}`);
    await words(/Amount\s+Not shared/);
  });
  test('ending their shift; a refusal puts the switch back and says why', async () => {
    await open(zuri);
    const on = await screen.findByRole('switch', { name: 'On shift' });
    expect(on).toBeChecked();
    await flip(on);
    await sent(/shift\/end$/);
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: 'On shift' }),
      ).not.toBeChecked(),
    );
    server.answers[`POST ${API}/members/${PEOPLE.zuri}/shift/start`] = () =>
      refused('TIPS_PAUSED_HERE', 409);
    await flip(screen.getByRole('switch', { name: 'On shift' }));
    await words(/Tips here are paused right now/);
    expect(screen.getByRole('switch', { name: 'On shift' })).not.toBeChecked();
  });
  test('removing them asks first, then goes back to the team without them', async () => {
    await open(zuri);
    await press('Remove from the team');
    expect(asked).toHaveBeenCalledWith(
      'Remove Zuri?',
      'They stop showing straight away. Their tips stay theirs.',
      expect.anything(),
    );
    await answer(asked, 'Remove');
    await at(TEAM);
    await words(/Zuri is no longer on your team/);
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /^Zuri/ })).toBeNull(),
    );
  });
  test('a refusal keeps them, and says so', async () => {
    server.answers[`POST ${API}/members/${PEOPLE.zuri}/remove`] = () =>
      refused('INTERNAL_ERROR');
    await open(zuri);
    await press('Remove from the team');
    await answer(asked, 'Remove');
    await words(/didn’t go through/);
    expect(screen).toHavePathname(zuri);
  });
  test('someone who has left', async () => {
    await open(`${TEAM}/gone`);
    await words(/isn’t on your team/);
  });
  test('their code as a picture', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open(`${zuri}/code`);
    await words(/Tip Zuri/);
    await press('Share');
    await waitFor(() => expect(sharedPictures(shared)).toHaveLength(1));
    shared.mockRestore();
    await follow('Print');
    await at(`${AT}/codes/print`);
  });
  test('paused on Free: no code, and why', async () => {
    await seenAs(server, (was) => ({
      ...was,
      plan: 'free',
      freeLimits: {
        applies: true,
        overLimit: true,
        staffLimit: 3,
        locationLimit: 1,
        locationId: was.locations[0]!.id,
        memberIds: [],
        pausedLocationIds: [],
        pausedMemberIds: [PEOPLE.zuri],
        canChange: true,
      } as never,
    }));
    await open(zuri);
    await words(/Tips paused/);
    await follow('Their code');
    await words(/Tips are paused here on the Free plan/);
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

describe('an invitation, and who runs it', () => {
  test('what it asks and until when; cancelling it', async () => {
    await open(TEAM);
    await follow(/^tunde@example\.com/);
    await words(/Role\s+Team member/);
    await words(/Place\s+Yaba/);
    await words(/Works until\s+\d+ [A-Z][a-z]+(?! \d{4})/);
    expect(wordsOn(screen)).not.toMatch(/20\d\d/);
    await press('Cancel invitation');
    await answer(asked, 'Cancel invitation');
    await sent(/revoke$/);
    await at(TEAM);
    await words(/Invitation cancelled/);
  });
  test('one answered meanwhile says so', async () => {
    await open(TEAM);
    await follow(/^tunde@example\.com/);
    const plain = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      /revoke$/.test(url)
        ? Promise.resolve(refused('CONFLICT', 409))
        : plain(url, init)) as typeof fetch;
    await press('Cancel invitation');
    await answer(asked, 'Cancel invitation');
    await words(/That invitation was already answered/);
    globalThis.fetch = plain;
  });
  test('a manager is removed after a question', async () => {
    await open(TEAM);
    await follow('Ngozi Bello, Yaba, Manager');
    await words(/Role\s+Manager/);
    await press('Remove');
    expect(asked).toHaveBeenCalledWith(
      'Remove Ngozi Bello?',
      'They can’t manage Yaba any more.',
      expect.anything(),
    );
    await answer(asked, 'Remove');
    await at(TEAM);
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /^Ngozi/ })).toBeNull(),
    );
  });
  test('another owner is TipMe’s to remove', async () => {
    await changed<ManagerRow[]>(server, `${API}/managers`, (rows) => [
      ...rows,
      { managerId: 'two', role: 'owner', name: 'Second Owner', you: false },
    ]);
    await open(TEAM);
    await follow('Second Owner, Owner');
    await words(/To remove another owner, ask TipMe/);
    await link('Ask TipMe');
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});

describe('share of tips', () => {
  const SHARE = `${TEAM}/share`;
  test('what each keeps, who was asked and who asked', async () => {
    await open(SHARE);
    await button('Femi, Suggests keeping 90%, Answer');
    await words(/Adaeze\s+Asked to keep 90%\s+Waiting/);
    await link('Zuri, Keeps 90%');
    await link('Chinedu, Keeps all');
    // The one that waits for the owner stands first.
    expect(wordsOn(screen)).toMatch(/Femi.*Adaeze.*Zuri/s);
    await words(/A share starts only if the person accepts\./);
  });
  test('answering a suggestion', async () => {
    await open(SHARE);
    await press(/^Femi/);
    expect(asked.mock.calls[0]![0]).toBe('Femi suggests a split');
    expect(asked.mock.calls[0]![1]).toMatch(
      /^They keep 90%, you get 10%, from \d+ \w+\.$/,
    );
    await answer(asked, 'Accept');
    await words(/Accepted\. It starts on/);
    await waitFor(() =>
      expect(wordsOn(screen)).not.toMatch(/Suggests keeping/),
    );
  });
  test('asking for one: every split but theirs, and when it would start', async () => {
    await open(`${SHARE}/${PEOPLE.chinedu}`);
    await words(/You can ask once a month\. If they accept, it starts on/);
    expect(screen.queryByRole('radio', { name: /Keeps it all/ })).toBeNull();
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Keeps 80%. You get 20%' }),
    );
    await press('Ask Chinedu');
    await sent(/shares/);
    expect(server.sent.at(-1)!.body).toMatchObject({ businessBps: 2000 });
    await at(TEAM);
    await words(/Sent\. Nothing changes until they answer\./);
  });
  test('sharing isn’t open', async () => {
    server.answers[`GET ${API}/shares`] = () => refused('NOT_FOUND', 404);
    await open(SHARE);
    await words(/Sharing isn’t open yet/);
  });
});

test('a link that names the business opens its team there', async () => {
  await open(`${TEAM}?business=${ID}`);
  await link('Zuri, On shift');
});
