import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Alert, StyleSheet, type ViewStyle } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { barButton, barMenu } from './bar-menu';
import { json, stubServer } from './growing-server';
import { open } from './open';
import { offPad, onPad, turn } from './pad';

// Codes and money on an iPad (the board, batch 27): QR and its design, Print, the tip button, Earnings, Campaigns.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(offPad);

const at = async (testID: string) => within(await screen.findByTestId(testID));
const style = (testID: string) =>
  StyleSheet.flatten(
    screen.getByTestId(testID).props.style as ViewStyle,
  ) as ViewStyle;

describe('QR', () => {
  const saved = () => server.sent.filter((one) => one.url === '/v1/me/profile');
  const CODE = /^QR code for/;
  test('has the code at the left and what can be done with it at the right', async () => {
    onPad();
    await open('/dashboard/qr');
    const left = await at('column');
    expect(await left.findByLabelText(CODE)).toBeTruthy();
    expect(left.queryByText('Print')).toBeNull();
    const right = await at('aside');
    for (const row of ['Show full screen', 'Opens', 'Design', 'Print'])
      expect(right.getByText(row)).toBeTruthy();
    await turn(430);
    expect(screen.queryByTestId('aside')).toBeNull();
    expect(screen.getByText('Print')).toBeTruthy();
  });

  const design = async () => {
    await open('/dashboard/qr');
    await (await at('column')).findByLabelText(CODE);
    await fireEvent.press(screen.getByText('Design'));
    return at('inspector');
  };
  test('is designed in a pane at the side, with the code large beside it', async () => {
    onPad();
    const side = await design();
    // No sheet covers the code.
    expect(
      screen.container.queryAll(
        (one) => (one.type as unknown) === 'RNSFormSheet',
      ),
    ).toHaveLength(0);
    expect(style('inspector').width).toBe(380);
    const code = await at('designed');
    expect(code.getByLabelText(/Purple style/)).toBeTruthy();
    await fireEvent.press(await side.findByRole('radio', { name: 'Night' }));
    expect(await code.findByLabelText(/Night style/)).toBeTruthy();
    expect(code.getByText('Night')).toBeTruthy();
    // The cross puts it back.
    await fireEvent.press(side.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('inspector')).toBeNull());
    expect(saved()).toHaveLength(0);
    expect(
      await (await at('column')).findByLabelText(/Purple style/),
    ).toBeTruthy();
  });
  test('keeps what was tried when its window is made narrow', async () => {
    onPad(834, 1210);
    const side = await design();
    expect(style('inspector').width).toBe(340);
    await fireEvent.press(await side.findByRole('radio', { name: 'Night' }));
    await turn(430);
    expect(screen.queryByTestId('inspector')).toBeNull();
    expect(
      (await screen.findByRole('radio', { name: 'Night' })).props
        .accessibilityState,
    ).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(saved()).toHaveLength(1));
  });
});

test('Print has the sheet at the left and its choices at the right', async () => {
  onPad();
  await open('/dashboard/qr/print');
  const left = await at('column');
  expect(await left.findByLabelText(/^Preview\. /)).toBeTruthy();
  const right = await at('aside');
  expect(right.getByText('Size')).toBeTruthy();
  expect(right.getByRole('button', { name: 'Print' })).toBeTruthy();
});

test('the tip button is at the left and how it looks at the right', async () => {
  onPad();
  await open('/dashboard/developers/button');
  const left = await at('column');
  expect(await left.findByLabelText(/^Preview: a button/)).toBeTruthy();
  const right = await at('aside');
  expect(right.getByText('Colour')).toBeTruthy();
  expect(right.getByRole('button', { name: 'Copy code' })).toBeTruthy();
});

test('Earnings has its bars at the left and what they add up to at the right', async () => {
  onPad();
  await open('/dashboard/earnings');
  const left = await at('column');
  await left.findByText('This week');
  expect(left.getByTestId('choose How long')).toBeTruthy();
  await left.findByText('Share your week');
  const right = await at('aside');
  await right.findByText('People gave');
  expect(right.getByText('Where tips came from')).toBeTruthy();
  expect(right.queryByText('Share your week')).toBeNull();
  await turn(430);
  expect(screen.queryByTestId('aside')).toBeNull();
  expect(screen.getByText('People gave')).toBeTruthy();
});

describe('Campaigns', () => {
  const LIST = '/dashboard/campaigns';
  const BRIDAL = 'c70a2b91-d93a-40a0-9495-54a2bdf576d0';
  const lit = () =>
    within(screen.getByTestId('campaigns'))
      .queryAllByRole('link')
      .filter((one) => one.props.accessibilityState?.selected)
      .map((one) => NAMES.find((name) => within(one).queryByText(name)));
  const NAMES = [
    'Salon mirror',
    'October flyer',
    'Bridal fair two',
    'Bridal fair',
  ];

  test('keep their list beside the one that is open', async () => {
    onPad();
    await open(LIST);
    const list = await at('campaigns');
    await list.findByText('Salon mirror');
    const one = await at('campaign');
    await one.findByText(/\/bridal$/);
    await waitFor(() => expect(lit()).toEqual(['Bridal fair']));
    const other = list.getByRole('link', { name: /^October flyer/ });
    await fireEvent.press(other);
    await waitFor(() => expect(lit()).toEqual(['October flyer']));
    expect(list.getByText('Salon mirror')).toBeTruthy();
    // The list is the way back, not the campaign before.
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname(LIST));
  });

  test('a page of one campaign is still that campaign’s', async () => {
    onPad();
    await open(LIST);
    await (await at('campaign')).findByText(/\/bridal$/);
    await fireEvent.press(
      within(screen.getByTestId('campaign')).getByRole('link', {
        name: /^QR code/,
      }),
    );
    await waitFor(() =>
      expect(screen).toHavePathname(`${LIST}/${BRIDAL}/code`),
    );
    expect(lit()).toEqual(['Bridal fair']);
  });

  test('one opened by a link has its list as the way back, and an arrow where there is none', async () => {
    const arrow = (title: string) =>
      screen.container
        .queryAll(
          (one) =>
            (one.type as unknown) === 'RNSScreenStackHeaderConfig' &&
            one.props.title === title,
        )
        .at(-1)?.props.hideBackButton === false;
    onPad();
    await open(`${LIST}/${BRIDAL}`);
    await (await at('campaign')).findByText(/\/bridal$/);
    expect(arrow('Bridal fair')).toBe(false);
    await turn(430);
    expect(arrow('Bridal fair')).toBe(true);
    await turn(1210);
    await fireEvent.press(
      within(screen.getByTestId('campaign')).getByRole('link', {
        name: /^QR code/,
      }),
    );
    await screen.findByText('Show full screen');
    expect(arrow('QR code')).toBe(true);
  });

  test('a new name is in the list at once', async () => {
    const prompts = jest.spyOn(Alert, 'prompt').mockImplementation(() => {});
    onPad();
    await open(LIST);
    await (await at('campaign')).findByText(/\/bridal$/);
    await barMenu('More')!.choose('Rename');
    const [, , buttons] = prompts.mock.lastCall as unknown as [
      string,
      string,
      { text: string; onPress?: (typed?: string) => void }[],
    ];
    await act(async () =>
      buttons.find((one) => one.text === 'Save')?.onPress?.('Big day'),
    );
    await (await at('campaigns')).findByText('Big day');
    prompts.mockRestore();
  });

  test('the rest of its tab has no list beside it', async () => {
    onPad();
    await open(LIST);
    await screen.findByTestId('list-pane');
    await fireEvent.press(
      within(screen.getByTestId('sidebar')).getByRole('button', {
        name: 'Print',
      }),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/qr/print'));
    expect(screen.queryByTestId('list-pane')).toBeNull();
  });

  test('a new one is made on a sheet, and opens beside the list', async () => {
    onPad();
    await open(`${LIST}/new`);
    await (await at('campaigns')).findByText('Salon mirror');
    const name = await screen.findByLabelText('Name');
    // One sheet, though the list and the page beside it are both in sight.
    expect(screen.getAllByLabelText('Name')).toHaveLength(1);
    await fireEvent.changeText(name, 'Bridal fair two');
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(lit()).toEqual(['Bridal fair two']));
    expect(await screen.findByTestId('campaign')).toBeTruthy();
  });

  test('its button is over the list', async () => {
    onPad();
    await open(LIST);
    await (await at('campaigns')).findByText('Salon mirror');
    await barButton('New campaign')!.press();
    expect(await screen.findByLabelText('Name')).toBeTruthy();
  });

  test('with none yet there is nothing to stand beside', async () => {
    const list = await apiFetch<object>('/v1/me/campaigns');
    server.answers['GET /v1/me/campaigns'] = () =>
      json({
        data: { ...(list.ok ? list.data : {}), campaigns: [], used: 0 },
      });
    const alerts = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    onPad();
    await open(LIST);
    await screen.findByText('See what brings your tips');
    expect(screen.queryByTestId('campaign')).toBeNull();
    alerts.mockRestore();
  });
});
