import '~/native/boot';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';
import { CodeBoxes } from '~/account/code-boxes';
import { CodeField } from '~/account/email-code';
import { DRAWN } from '~/ui/icon-drawn';
import { ListField, ListPick, ListRow, Section } from '~/ui/list';
import { Chips, Notice } from '~/ui/parts';
import { Spaced } from '~/ui/spaced';
import { StandsOn } from '~/ui/stands-on';
import { LOOKS, OnSheet, useTheme } from '~/ui/theme';
import { DigitsField } from '~/withdraw/digits-field';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import recorded from './made-up/data/me.json';
import { open } from './open';

// Earnings, campaigns and the account's own pages on Android, as the board has them (batches 33 and 35).

const server = stubServer();
beforeEach(() => localStorage.clear());
const RED = '#ba1a1a';
const box = (name: string) => screen.getByTestId(`box ${name}`);
/** How the icon inside something is drawn. */
const drawn = (within_: ReturnType<typeof screen.getByRole>) =>
  JSON.stringify(
    within_
      .queryAll((one) => typeof one.props.d === 'string')
      .map((one) => one.props.d as string),
  );
const profile = (own: object) => {
  server.answers['GET /v1/me/profile'] = () =>
    json({ data: { ...recorded['/v1/me/profile'].data, ...own } });
};

describe('Earnings', () => {
  test('the figures are fetched with an arrow into a tray, and the bars have a flat foot', async () => {
    profile({ plan: 'pro' });
    await open('/dashboard/earnings');
    const [bar] = await screen.findAllByTestId('bar');
    expect(StyleSheet.flatten(bar!.props.style)).toMatchObject({
      borderTopLeftRadius: 8,
      borderTopRightRadius: 8,
      borderRadius: 4,
    });
    expect(drawn(screen.getByRole('button', { name: 'Download' }))).toContain(
      DRAWN.down[1],
    );
  });
});

describe('a new campaign', () => {
  test('its link has a name of its own, and what is wrong is red', async () => {
    server.answers['POST /v1/me/campaigns'] = () =>
      refused('CAMPAIGN_SLUG_TAKEN', 409);
    profile({ plan: 'pro' });
    await open('/dashboard/campaigns/new');
    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Bridal');
    within(box('Link')).getByText('Link', { includeHiddenElements: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(box('Link')).toHaveStyle({ borderColor: RED }));
    expect(box('Name')).not.toHaveStyle({ borderColor: RED });
  });
});

describe('a box alone in its group', () => {
  test('is red while the words under it say what is wrong', async () => {
    await open('/dashboard/help');
    await screen.findByLabelText('Message');
    expect(box('Message')).not.toHaveStyle({ borderColor: RED });
    await barButton('Send')!.press();
    await screen.findByText('Say what happened first.');
    expect(box('Message')).toHaveStyle({ borderColor: RED });
    await fireEvent.changeText(
      screen.getByLabelText('Message'),
      'My tip is late.',
    );
    expect(box('Message')).not.toHaveStyle({ borderColor: RED });
  });
});

describe('a page about one thing', () => {
  const left = (words: string | RegExp) =>
    expect(
      StyleSheet.flatten(
        screen.getAllByRole('header', { name: words }).at(-1)!.props.style,
      ).textAlign,
    ).not.toBe('center');

  test('a message sent: green, at the left, with one button to be done with it', async () => {
    await open('/dashboard/help');
    await fireEvent.changeText(
      await screen.findByLabelText('Message'),
      'My tip is late.',
    );
    await barButton('Send')!.press();
    await screen.findByText('Message sent');
    screen.getByTestId('mark-good');
    left('Message sent');
    screen.getByRole('button', { name: 'Done' });
  });

  test('money still in the account: said at the left, and what can be done at the foot', async () => {
    server.answers['GET /v1/me/dashboard'] = () =>
      json({
        data: {
          availableMinor: '4845000',
          confirmingMinor: '0',
          keptMinor: '0',
          onItsWayMinor: '0',
          refundHeldMinor: '0',
        },
      });
    await open('/dashboard/settings/data');
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Close account' }),
    );
    await screen.findByRole('header', { name: /^Withdraw ₦48,450/ });
    left(/^Withdraw ₦48,450/);
  });
});

describe('boxes among rows', () => {
  test('a row next to a box begins and ends its own group', async () => {
    await render(
      <Section>
        <ListRow title="One" />
        <ListRow title="Two" />
        <ListField label="A box" value="" onChangeText={() => undefined} />
        <ListRow title="Three" />
      </Section>,
    );
    const look = (i: number) =>
      StyleSheet.flatten(screen.getByTestId(`line ${i}`).props.style);
    expect(look(0)).toMatchObject({ borderTopLeftRadius: 16, marginBottom: 2 });
    expect(look(0).borderBottomLeftRadius).toBeUndefined();
    expect(look(1)).toMatchObject({
      borderBottomLeftRadius: 16,
      marginBottom: 12,
    });
    expect(look(2)).toMatchObject({ marginBottom: 12 });
    expect(look(2).backgroundColor).toBeUndefined();
    expect(look(3)).toMatchObject({
      borderTopLeftRadius: 16,
      borderBottomLeftRadius: 16,
    });
  });
});

describe('several boxes in one group', () => {
  const red = { borderColor: RED };
  test.each([
    ['/dashboard/dev/webhook?mode=test', 'Add', 'Address', 'Name'],
    ['/dashboard/business/place', 'Add', 'Name', 'Address'],
    ['/dashboard/giving/branch', 'Add', 'Name', 'City'],
    ['/dashboard/giving/purpose', 'Add', 'Name', 'Link'],
  ])(
    '%s: only the one that is wrong is red',
    async (page, act, wrong, right) => {
      const plain = globalThis.fetch;
      globalThis.fetch = ((url: string, init?: RequestInit) =>
        init?.method === 'POST' && /(locations|branches|categories)$/.test(url)
          ? Promise.resolve(
              json(
                { error: { code: 'VALIDATION_FAILED', fields: ['name'] } },
                400,
              ),
            )
          : plain(url, init)) as typeof fetch;
      await open(page);
      await fireEvent.press(
        await screen.findByRole('button', { name: act }, { timeout: 4000 }),
      );
      const one = (name: string) =>
        screen.getByTestId(`box ${name}`, { includeHiddenElements: true });
      await waitFor(() => expect(one(wrong)).toHaveStyle(red));
      expect(one(right)).not.toHaveStyle(red);
    },
  );
  test('an app: each address that is wrong, and not its name', async () => {
    await open('/dashboard/dev/app');
    await fireEvent.changeText(
      await screen.findByLabelText('Name'),
      'Salon till',
    );
    await fireEvent.press(
      await screen.findByRole('radio', { name: /^A phone or browser app/ }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Make' }));
    await waitFor(() => expect(box('Website')).toHaveStyle(red));
    expect(box('Go back to')).toHaveStyle(red);
    expect(box('Name')).not.toHaveStyle(red);
  });
});

describe('grounds and corners', () => {
  const look = (id: string) =>
    StyleSheet.flatten(screen.getByTestId(id).props.style);
  test.each([
    '/dashboard/qr/print',
    '/dashboard/business/codes/print',
    '/dashboard/giving/codes/print',
  ])('%s: the sheet to print lies on lilac', async (page) => {
    await open(page);
    await screen.findByTestId('stage');
    expect(look('stage')).toMatchObject({
      borderRadius: 16,
      backgroundColor: LOOKS.light.fill,
    });
  });
  test('the paper is white to its edge', async () => {
    await open('/dashboard/qr/print');
    await screen.findByTestId('paper');
    expect(look('paper')).toMatchObject({ backgroundColor: '#ffffff' });
  });
  test('the arrow of a menu is as large as any icon, on every row that has one', async () => {
    await open('/dashboard/page/amounts');
    await screen.findByTestId('updown');
    expect(look('updown')).toMatchObject({ width: 24, height: 24 });
  });
  test('the tip button being made lies on a quiet card', async () => {
    await open('/dashboard/developers/button');
    await screen.findByTestId('sample ground');
    expect(look('sample ground')).toMatchObject({
      borderRadius: 16,
      backgroundColor: LOOKS.light.card,
    });
  });
  test('a month’s card has the corners of a card', async () => {
    profile({ plan: 'pro' });
    await open('/dashboard/reports/month/2026-11');
    await screen.findByTestId('thanks');
    expect(look('thanks')).toMatchObject({ borderRadius: 16 });
  });
  test('how many people came is what is read first', async () => {
    await open('/dashboard/referrals');
    const [first] = await screen.findAllByTestId('count');
    expect(StyleSheet.flatten(first!.props.style).fontSize).toBe(22);
  });
  test('a business’s weeks are gone through with two arrows of one kind', async () => {
    await open('/dashboard/business/week');
    const shapes = [];
    for (const name of ['Earlier', 'Later'])
      shapes.push(drawn(await screen.findByRole('button', { name })));
    expect(shapes[0]).toBe(shapes[1]);
    expect(shapes[0]).toContain(DRAWN.chev[1]);
  });
});

describe('the space between groups', () => {
  const under = (id: string) =>
    Number(
      StyleSheet.flatten(screen.getByTestId(id).props.style).marginBottom ?? 0,
    );
  const Two = () => (
    <>
      <Chips
        fill
        label="Pick"
        options={[
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ]}
        value="a"
        onChange={() => undefined}
      />
      <Section testID="group">
        <ListRow title="One" />
      </Section>
    </>
  );
  test('is 24 everywhere: a page that spaces its parts itself counts in it', async () => {
    const PAGE_GAP = 10;
    await render(
      <Spaced value={PAGE_GAP}>
        <Two />
      </Spaced>,
    );
    expect(under('group') + PAGE_GAP).toBe(24);
    expect(under('choose Pick') + PAGE_GAP).toBe(20);
    await render(<Two />);
    expect(under('group')).toBe(24);
  });
  test('is 16 under a notice, and none of its own in a group', async () => {
    const said = (id: string) => under(`notice ${id}`);
    await render(
      <Spaced value={10}>
        <Notice title="On the page" />
        <Section>
          <Notice title="In a group" />
        </Section>
      </Spaced>,
    );
    expect(said('On the page')).toBe(6);
    expect(said('In a group')).toBe(0);
  });
  test('an ordinary page says how much it adds', async () => {
    await open('/dashboard/more');
    await screen.findByTestId('places');
    expect(under('places')).toBe(14);
  });
});

describe('a code that comes by email', () => {
  test('is asked of the phone as one, not as a text message', async () => {
    await render(
      <>
        <CodeField label="6-digit code" value="" onChange={() => undefined} />
        <CodeBoxes label="Six" value="" onChange={() => undefined} />
        <DigitsField
          label="Emailed"
          length={6}
          value=""
          onChange={() => undefined}
          onSubmit={() => undefined}
          problem=""
        />
      </>,
    );
    for (const name of ['6-digit code', 'Six', 'Emailed'])
      expect(screen.getByLabelText(name)).toHaveProp(
        'autoComplete',
        'email-otp',
      );
  });
});

describe('choosing one of several', () => {
  test('the round comes first, then its name', async () => {
    await render(
      <ListPick
        options={[
          { id: 'server', label: 'My own server', small: 'Keep it secret' },
          { id: 'site', label: 'A website' },
        ]}
        value="server"
        onChange={() => undefined}
      />,
    );
    const row = screen.getByRole('radio', { name: /My own server/ });
    const shown = JSON.stringify(row.toJSON());
    expect(shown).toContain('"round"');
    expect(shown.indexOf('"round"')).toBeLessThan(
      shown.indexOf('My own server"]'),
    );
  });
});

describe('what a task stands on', () => {
  const Ground = ({ id }: { id: string }) => {
    const { ground, card } = useTheme();
    return (
      <View
        testID={id}
        style={{ backgroundColor: ground, borderColor: card }}
      />
    );
  };
  const colours = (id: string) => {
    const { backgroundColor, borderColor } = StyleSheet.flatten(
      screen.getByTestId(id).props.style,
    );
    return [backgroundColor, borderColor];
  };
  const { ground, card, high, sheet, raised } = LOOKS.light;
  test('the ground of any page on a phone, its box on a tablet, and only a sheet its own', async () => {
    await render(
      <OnSheet value>
        <Ground id="phone" />
        <StandsOn value="box">
          <Ground id="tablet" />
        </StandsOn>
        <StandsOn value="sheet">
          <Ground id="sheet" />
        </StandsOn>
      </OnSheet>,
    );
    expect(colours('phone')).toEqual([ground, card]);
    expect(colours('tablet')).toEqual([high, sheet]);
    expect(colours('sheet')).toEqual([sheet, raised]);
  });
});
