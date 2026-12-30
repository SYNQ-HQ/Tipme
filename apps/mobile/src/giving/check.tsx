import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GIVING_DOCUMENT_TYPES,
  type GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useOwnerVerification,
  useSentDocuments,
} from '@/app/dashboard/giving/sections/use-verification';
import { useLiveEvents } from '@/components/live/live-provider';
import {
  checkTitle,
  dayAndMonth,
  paperLine,
  PAPERS,
} from '@/lib/redesign-giving-start';
import { Field } from '~/ui/field';
import {
  Bones,
  Card,
  LoadFailed,
  Pair,
  Panel,
  Problem,
  Slip,
} from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Nothing } from './branches';
import { useVisits, type Opened } from './page';
import { Paper, pickFile, pickPhoto } from './paper';
import { Acts, Said, SheetActs, Soft } from './parts';
import { useCheckForm } from './use-check-form';

/** TipMe's answer comes with a notice. */
const NOTIFICATIONS_CHANGED = ['notifications.changed'] as const;
const { checkFields: CHECK_FIELDS } = GIVING_COPY.setup;

/** Sending your details to TipMe. Only the owner may read them or send them. */
export function GivingCheck(opened: Opened) {
  const t = useTheme();
  const { name, status, role, verification: state } = opened.organisation;
  if (status === 'pending' && role === 'owner') return <Owners {...opened} />;
  return (
    <Screen title={checkTitle(opened.organisation)} testID="giving-check">
      {status === 'suspended' ? (
        <Card>
          <Txt kind="lead" color={t.cardInk}>
            Paused by TipMe
          </Txt>
          <Txt kind="small" color={t.cardQuiet}>
            Your page doesn’t take gifts for now.
          </Txt>
          <Acts>
            <Button
              label="Contact TipMe"
              kind="white"
              small
              href="/dashboard/help"
            />
          </Acts>
        </Card>
      ) : status === 'verified' ? (
        <Verified name={name} />
      ) : state === 'submitted' ? (
        <Nothing title="TipMe is checking">
          We’ll email the owner when we’re done.
        </Nothing>
      ) : (
        <Nothing title="The owner sends this">
          {`Only the owner can send ${name}’s details to TipMe.`}
        </Nothing>
      )}
    </Screen>
  );
}

const Verified = ({ name }: { name: string }) => (
  <Nothing title={`TipMe has verified ${name}`}>
    Your page shows the Verified badge.
  </Nothing>
);

function Owners({ organisation, page }: Opened) {
  const { refresh, onChange } = page;
  const { view, setView, retry, onSent } = useOwnerVerification(
    organisation,
    onChange,
  );
  const state = view?.state;
  // While TipMe is checking, its answer can come at any time: read again when a notice arrives and on
  // the way back to this screen.
  const again = async () => {
    if (state === 'submitted') await retry();
  };
  useLiveEvents(NOTIFICATIONS_CHANGED, again, { resync: false });
  useVisits(() => void again());
  // Answered: the rest of the app has to know too.
  const answered =
    state === 'approved' ||
    (state === 'more_needed' && organisation.verification === 'submitted');
  useEffect(() => {
    if (answered) void refresh();
  }, [answered, refresh]);
  return (
    <Screen
      title={checkTitle(organisation)}
      testID="giving-check"
      reads={[{ reload: retry }]}
    >
      {view === undefined ? (
        <Panel>
          <Bones
            heights={[28, 54, 54]}
            label="Loading your details"
            on="sheet"
          />
        </Panel>
      ) : view === null ? (
        <LoadFailed onRetry={retry} />
      ) : view.state === 'approved' ? (
        <Verified name={organisation.name} />
      ) : view.state === 'submitted' ? (
        <>
          <Panel title="We’re checking your details">
            <Soft>
              {`${
                view.submittedAt
                  ? `You sent them on ${dayAndMonth(view.submittedAt)}. `
                  : ''
              }We’ll tell you here and by email. You can keep setting up.`}
            </Soft>
          </Panel>
          <Sent organisationId={organisation.id} view={view} />
        </>
      ) : (
        <>
          {view.state === 'more_needed' && (
            <Panel title="TipMe needs one more thing">
              <Said>
                {view.staffNote ??
                  'Look over your details, then send them again.'}
              </Said>
            </Panel>
          )}
          <Form
            organisation={organisation}
            view={view}
            onView={setView}
            onSent={onSent}
          />
        </>
      )}
    </Screen>
  );
}

function Sent({
  organisationId,
  view,
}: {
  organisationId: string;
  view: GivingVerificationView;
}) {
  const { blobs, sent } = useSentDocuments(
    organisationId,
    view.documents,
    view.requiredDocuments,
  );
  const told = [
    ['Registered name', view.registeredName],
    ['Registration number', view.registrationNumber],
    ['Who to contact', view.contactPerson],
    ['How they act for you', view.authorityNote],
  ].filter(([, value]) => value);
  return (
    <Panel title="What you sent">
      {told.map(([label, value], i) => (
        <Pair key={label} label={label!} first={i === 0}>
          {value}
        </Pair>
      ))}
      <View style={styles.papers}>
        {sent.map(({ kind, document: { id, ...paper } }, i) => (
          <Paper
            key={id}
            first={i === 0}
            title={PAPERS[kind]}
            line={paperLine({
              name: blobs.nameOf(id),
              size: paper.sizeBytes,
              uploadedAt: paper.uploadedAt,
            })}
            type={paper.contentType}
            blob={blobs.blobOf(id)}
            onRetry={
              blobs.stateOf(id) === 'failed' ? () => blobs.retry(id) : undefined
            }
          />
        ))}
      </View>
    </Panel>
  );
}

function Form(props: Parameters<typeof useCheckForm>[0]) {
  const t = useTheme();
  const { form, field, papers, failed, marked, act, tried } =
    useCheckForm(props);
  const { busy } = form;
  return (
    <Panel>
      <Field
        label="Registered name"
        maxLength={120}
        autoComplete="off"
        hint="As on your certificate. Your bank account must be in this name too."
        {...field('registeredName')}
      />
      <Field
        label="Registration number (CAC), if you have one"
        maxLength={40}
        autoComplete="off"
        autoCapitalize="characters"
        {...field('registrationNumber')}
      />
      <Field
        label="Who should we contact?"
        maxLength={80}
        autoComplete="name"
        {...field('contactPerson')}
      />
      <Field
        label="Not named on the certificate? Say how they act for you"
        multiline
        maxLength={500}
        hint="You can leave this empty."
        {...field('authorityNote')}
      />
      <View style={styles.papers}>
        <Txt kind="strong" color={t.sheetInk} accessibilityRole="header">
          Papers
        </Txt>
        <Soft>PDF, PNG or JPEG, up to 5 MB each. A clear photo is fine.</Soft>
        {papers.map(({ kind, add, ...paper }, i) => (
          <Paper key={kind} first={i === 0} {...paper}>
            <View style={styles.ways}>
              <Button
                label={paper.saved ? 'Replace with a photo' : 'Add a photo'}
                hint={paper.title}
                kind="quiet"
                small
                disabled={busy}
                onPress={() => add(pickPhoto)}
              />
              <Button
                label={paper.saved ? 'Replace with a file' : 'Add a file'}
                hint={paper.title}
                kind="quiet"
                small
                disabled={busy}
                onPress={() => add(() => pickFile(GIVING_DOCUMENT_TYPES))}
              />
            </View>
          </Paper>
        ))}
      </View>
      {form.rereadFailed && (
        <>
          <Problem>It was added, but didn’t show here.</Problem>
          <TextButton
            label="Try again"
            onPress={() => void form.reread()}
            color={t.sheetLink}
          />
        </>
      )}
      {failed && tried ? (
        <Slip title={`We couldn’t ${tried} it.`}>
          <Soft>{`${failed} Everything you typed is still here.`}</Soft>
        </Slip>
      ) : (
        <Problem>{marked ? CHECK_FIELDS : null}</Problem>
      )}
      <SheetActs>
        <Button
          label={act.send.label}
          kind="purple"
          full
          disabled={act.send.disabled}
          busy={act.send.busy}
          onPress={() => void act.send.go()}
        />
        <Button
          label="Save for later"
          kind="quiet"
          full
          disabled={busy}
          onPress={() => void act.save()}
        />
      </SheetActs>
    </Panel>
  );
}

const styles = StyleSheet.create({
  papers: { marginTop: 20 },
  ways: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
