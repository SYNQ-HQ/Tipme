import { useCallback, useRef, useState } from 'react';
import type {
  ApiKeyMode,
  DeveloperUsage,
  WebhookEndpointView,
} from '@tipme/contracts';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { refusal } from '@/lib/developers/developer-words';
import {
  endpointBody,
  type EndpointForm,
} from '@/lib/developers/endpoint-data';
import { EVENTS } from '@/lib/redesign-developers';
import type { SessionResult } from '@/lib/session-client';
import { useRun } from '~/business/sheets';
import { useSheetLeave } from '~/shell/sheet-leave';
import { ListField, ListPick, Section, type InputHandle } from '~/ui/list';
import { Alone, Notice } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { keepMode } from './frame';
import { ModeShut, useSeePro } from './key-sheet';
import type { Once } from './once';
import { ADDRESS, useRead } from './parts';
import {
  DevFlow,
  DevKnown,
  DevSaid,
  DevWaits,
  emailCode,
  Refused,
  Switches,
} from './sheet-parts';
import { findHook, rollSigning, signingOnce, useHookForm } from './use-hook';

const HOOKS = developerHref.webhooks;

/** A new webhook: its address, and what it is told about. */
export const NewHook = ({ mode }: { mode: ApiKeyMode }) => (
  <DevKnown title="New webhook" under={HOOKS}>
    {({ modes }) =>
      modes[mode] ? (
        <AddHook mode={mode} />
      ) : (
        <ModeShut title="New webhook" under={HOOKS} mode={mode} />
      )
    }
  </DevKnown>
);

function AddHook({ mode }: { mode: ApiKeyMode }) {
  const [once, setOnce] = useState<Once | null>(null);
  // Only for how many there is room for.
  const list = useRead(useCallback(() => developerApi.endpoints(mode), [mode]));
  const usage = useRead(useCallback(() => developerApi.usage(mode), [mode]));
  return (
    <HookForm
      mode={mode}
      under={HOOKS}
      once={once}
      held={
        once === null && list.value.kind === 'ok' ? list.value.data.length : 0
      }
      usage={usage.value.kind === 'ok' ? usage.value.data : null}
      send={async (form, emailCode) => {
        const result = await developerApi.addEndpoint({
          mode,
          ...endpointBody(form),
          ...(emailCode ? { emailCode } : {}),
        });
        if (result.ok) {
          buzz.done();
          keepMode(mode);
          setOnce(signingOnce(result.data.secret));
        } else if (result.code === 'WEBHOOK_ENDPOINT_LIMIT') void list.reload();
        return result;
      }}
    />
  );
}

/** One webhook, looked for in both modes; a sheet about it is drawn once it is found. */
function WithHook({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: (hook: WebhookEndpointView) => React.ReactNode;
}) {
  return (
    <DevKnown title={title} under={HOOKS}>
      {({ modes }) => (
        <Found id={id} title={title} modes={modes}>
          {children}
        </Found>
      )}
    </DevKnown>
  );
}
function Found({
  id,
  title,
  modes: { test, live },
  children,
}: {
  id: string;
  title: string;
  modes: Record<ApiKeyMode, boolean>;
  children: (hook: WebhookEndpointView) => React.ReactNode;
}) {
  const { value, reload } = useRead(
    useCallback(() => findHook(id, { test, live }), [id, test, live]),
  );
  if (value.kind === 'ok') return children(value.data);
  return value.kind === 'failed' && value.status === 404 ? (
    <DevSaid title={title} under={HOOKS}>
      <Alone
        icon="search"
        title="We can’t find this webhook"
        body="It may have been removed."
      />
    </DevSaid>
  ) : (
    <DevWaits
      title={title}
      under={HOOKS}
      failed={value.kind === 'failed'}
      retry={reload}
    />
  );
}

/** Its address, its name and what it is told about. */
export const ChangeHook = ({ id }: { id: string }) => (
  <WithHook id={id} title="Change webhook">
    {(hook) => <SaveHook hook={hook} />}
  </WithHook>
);

function SaveHook({ hook }: { hook: WebhookEndpointView }) {
  const { id, mode } = hook;
  const under = developerHref.endpoint(id);
  const leave = useSheetLeave(false, under);
  return (
    <HookForm
      mode={mode}
      of={hook}
      under={under}
      send={async (form, emailCode) => {
        const result = await developerApi.updateEndpoint(id, {
          ...endpointBody(form, { edit: true }),
          ...(emailCode ? { emailCode } : {}),
        });
        if (result.ok) {
          buzz.done();
          say('Saved');
          leave();
        }
        return result;
      }}
    />
  );
}

function HookForm({
  mode,
  of: hook,
  held = 0,
  usage = null,
  once = null,
  under,
  send,
}: {
  mode: ApiKeyMode;
  /** The one being changed. */
  of?: WebhookEndpointView;
  held?: number;
  usage?: DeveloperUsage | null;
  once?: Once | null;
  under: string;
  send: (
    form: EndpointForm,
    emailCode?: string,
  ) => Promise<SessionResult<unknown>>;
}) {
  const online = useOnline();
  const pro = useSeePro();
  const address = useRef<InputHandle>(null);
  const of = useHookForm({
    mode,
    of: hook,
    held,
    usage,
    send,
    onWrong: () => address.current?.focus(),
  });
  const { form, errors, busy, full } = of;
  return (
    <DevFlow
      under={under}
      busy={busy}
      once={once}
      onUncode={of.uncode}
      code={
        of.coding &&
        emailCode(
          of.code,
          hook
            ? 'Enter the code to change a live address.'
            : 'Enter the code to add a live webhook.',
          busy,
          of.finish,
        )
      }
      form={{
        key: 'form',
        title: hook ? 'Change webhook' : 'New webhook',
        small: true,
        held: busy,
        acts: [
          {
            label: hook ? 'Save' : 'Add',
            main: true,
            disabled: busy || !online || full !== null,
            onPress: of.submit,
          },
        ],
        body: (
          <Screen testID="developers-webhook-form">
            <Refused>{of.problem}</Refused>
            {full && (
              <Notice
                title={full.title}
                body={full.body}
                action={full.pro ? pro : undefined}
              />
            )}
            <Section
              foot={
                errors.url ??
                errors.description ??
                `An https address anyone can reach.${mode === 'test' ? ' To try it on your computer, use a tunnel.' : ''}`
              }
              bad={Boolean(errors.url ?? errors.description)}
            >
              <ListField
                ref={address}
                {...ADDRESS}
                label="Address"
                wrong={Boolean(errors.url)}
                placeholder="https://"
                editable={!busy}
                value={form.url}
                onChangeText={(url) => of.set({ url })}
              />
              <ListField
                label="Name"
                wrong={Boolean(errors.description)}
                placeholder="Optional"
                maxLength={100}
                autoComplete="off"
                editable={!busy}
                value={form.description}
                onChangeText={(description) => of.set({ description })}
              />
            </Section>
            <ListPick
              name="Tell it about"
              options={[
                {
                  id: 'every',
                  label: 'Everything',
                  small: 'And anything TipMe adds later',
                  disabled: busy,
                },
                {
                  id: 'some',
                  label: 'Only what I choose',
                  disabled: busy,
                },
              ]}
              value={form.every ? 'every' : 'some'}
              onChange={(id) => of.set({ every: id === 'every' })}
            />
            {!form.every && (
              <Switches
                // The API's own names are what their code will look for.
                options={EVENTS.map((event) => ({ ...event, small: event.id }))}
                chosen={form.events}
                problem={errors.events}
                disabled={busy}
                onChange={of.setEvent}
              />
            )}
          </Screen>
        ),
      }}
    />
  );
}

/** What proves a message came from TipMe: only its last figures are kept, and a new one can be made. */
export const Signing = ({ id }: { id: string }) => (
  <WithHook id={id} title="Signing secret">
    {(hook) => <NewSigning hook={hook} />}
  </WithHook>
);

function NewSigning({ hook }: { hook: WebhookEndpointView }) {
  const online = useOnline();
  const code = useEmailCode();
  const { busy, problem, go } = useRun();
  const [coding, setCoding] = useState(false);
  const [once, setOnce] = useState<Once | null>(null);
  const roll = async (emailCode?: string) => {
    const result = await rollSigning(hook.id, emailCode);
    if ('once' in result) {
      buzz.done();
      return setOnce(result.once);
    }
    if (emailCode && code.refused(result)) return;
    setCoding(false);
    return refusal(result);
  };
  const ask = async () => {
    if (hook.mode !== 'live') return roll();
    const failed = await code.ask();
    if (failed) return failed;
    setCoding(true);
  };
  return (
    <DevFlow
      under={developerHref.endpoint(hook.id)}
      busy={busy}
      once={once}
      onUncode={() => setCoding(false)}
      code={
        coding &&
        emailCode(
          code,
          'Enter the code to make a new secret.',
          busy,
          () => void go(() => roll(code.code)),
        )
      }
      form={{
        key: 'form',
        title: 'Signing secret',
        small: true,
        held: busy,
        body: (
          <Screen middle testID="developers-signing">
            <Refused>{problem}</Refused>
            <Alone
              icon="key"
              title={
                hook.secretLast4
                  ? `Ends in ${hook.secretLast4}`
                  : 'You’ve seen it once'
              }
              body="It can’t be shown again. If you lost it, make a new one: the old one keeps working for 24 hours."
            >
              <Button
                kind="purple"
                label="Make a new one"
                busy={busy}
                disabled={!online}
                onPress={() => void go(ask)}
              />
            </Alone>
          </Screen>
        ),
      }}
    />
  );
}
