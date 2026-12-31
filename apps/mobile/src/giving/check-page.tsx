import { Image } from 'expo-image';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GIVING_DOCUMENT_TYPES,
  type GivingDocumentType,
  type GivingVerificationView,
} from '@tipme/contracts';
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
import { Icon } from '~/ui/icon';
import { ListField, ListRow, Section, ValueRow } from '~/ui/list';
import type { MenuItem } from '~/ui/menu';
import { Alone, LoadFailed, Notice, Problem, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Pull } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useVisits } from './page';
import { pickFile, pickPhoto, useFace, useViewer } from './paper';
import { inGiving, type InGiving } from './place';
import { useCheckForm } from './use-check-form';

/** TipMe's answer comes with a notice. */
const NOTIFICATIONS_CHANGED = ['notifications.changed'] as const;

/** Sending an organisation's details to TipMe. Only the owner may read them or send them. */
export const Check = inGiving('TipMe’s check', Drawn, { part: 'details' });

function Drawn(here: InGiving) {
  const { name, status, role, verification } = here.organisation;
  if (status === 'pending' && role === 'owner') return <Owners {...here} />;
  return (
    <Screen
      title={checkTitle(here.organisation)}
      small
      middle
      testID="giving-check"
    >
      {status === 'suspended' ? (
        <Alone
          icon="warn"
          title="Paused by TipMe"
          body="Your page doesn’t take gifts for now."
        >
          <Button label="Contact TipMe" kind="purple" href="/dashboard/help" />
        </Alone>
      ) : status === 'verified' ? (
        <Checked name={name} />
      ) : verification === 'submitted' ? (
        <Alone
          icon="clock"
          title="TipMe is checking"
          body="We’ll email the owner when we’re done."
        />
      ) : (
        <Alone
          icon="person"
          title="The owner sends this"
          body={`Only the owner can send ${name}’s details to TipMe.`}
        />
      )}
    </Screen>
  );
}
const Checked = ({ name }: { name: string }) => (
  <Alone
    icon="done"
    title={`TipMe has checked ${name}`}
    body="Your page shows the Verified badge."
  />
);

function Owners({ organisation, page }: InGiving) {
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
  if (view && view.state !== 'approved' && view.state !== 'submitted')
    return (
      <Form
        organisation={organisation}
        view={view}
        onView={setView}
        onSent={onSent}
        retry={retry}
      />
    );
  return (
    <Screen
      title={checkTitle(organisation)}
      small
      middle={state === 'approved'}
      testID="giving-check"
      reads={[{ reload: retry }]}
    >
      {view === undefined ? (
        <Section>
          <RowBones rows={4} label="Loading your details" />
        </Section>
      ) : view === null ? (
        <LoadFailed onRetry={retry} />
      ) : view.state === 'approved' ? (
        <Checked name={organisation.name} />
      ) : (
        <Sent organisationId={organisation.id} view={view} />
      )}
    </Screen>
  );
}

/** With TipMe now: what they sent. */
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
    ['CAC number', view.registrationNumber],
    ['Contact', view.contactPerson],
    ['How they act for you', view.authorityNote],
  ].filter((pair): pair is [string, string] => Boolean(pair[1]));
  return (
    <>
      <Notice
        title="We’re checking your details"
        body={`${
          view.submittedAt
            ? `You sent them on ${dayAndMonth(view.submittedAt)}. `
            : ''
        }We’ll tell you here and by email.`}
      />
      <Section name="What you sent">
        {told.map(([label, value]) => (
          <ValueRow key={label} label={label}>
            {value}
          </ValueRow>
        ))}
      </Section>
      {sent.length > 0 && (
        <Section name="Papers">
          {sent.map(({ kind, document: { id, ...paper } }) => (
            <PaperRow
              key={id}
              title={PAPERS[kind]}
              line={paperLine({
                name: blobs.nameOf(id),
                size: paper.sizeBytes,
                uploadedAt: paper.uploadedAt,
              })}
              type={paper.contentType}
              blob={blobs.blobOf(id)}
              onRetry={
                blobs.stateOf(id) === 'failed'
                  ? () => blobs.retry(id)
                  : undefined
              }
            />
          ))}
        </Section>
      )}
    </>
  );
}

function Form({
  retry,
  ...props
}: Parameters<typeof useCheckForm>[0] & { retry: () => Promise<void> }) {
  const { organisation, view } = props;
  const { form, field, papers, failed, act, tried } = useCheckForm(props);
  const { busy } = form;
  const name = field('registeredName');
  const number = field('registrationNumber');
  const person = field('contactPerson');
  const note = field('authorityNote');
  const others = [number.problem, person.problem].filter(Boolean).join(' ');
  return (
    <Screen
      title={checkTitle(organisation)}
      small
      testID="giving-check"
      reads={[{ reload: retry }]}
    >
      {view.state === 'more_needed' && (
        <Notice
          title="TipMe needs one more thing"
          body={
            view.staffNote ?? 'Look over your details, then send them again.'
          }
        />
      )}
      <Section
        foot={
          name.problem ??
          'As on your certificate. Your bank account must be in this name too.'
        }
        bad={Boolean(name.problem)}
      >
        <ListField
          label="Registered name"
          maxLength={120}
          autoComplete="off"
          autoCapitalize="words"
          multiline
          {...plain(name)}
        />
      </Section>
      <Section foot={others} bad>
        <ListField
          label="CAC number"
          maxLength={40}
          autoComplete="off"
          autoCorrect={false}
          autoCapitalize="characters"
          placeholder="If you have one"
          {...plain(number)}
        />
        <ListField
          label="Contact"
          says="Who should we contact?"
          maxLength={80}
          autoCapitalize="words"
          textContentType="name"
          placeholder="Full name"
          {...plain(person)}
        />
      </Section>
      <Section
        name="Not named on the certificate?"
        foot={note.problem}
        bad={Boolean(note.problem)}
      >
        <ListField
          label="How they act for you"
          hideLabel
          multiline
          maxLength={500}
          placeholder="Say how they act for you. You can leave this empty."
          {...plain(note)}
        />
      </Section>
      {papers.map(({ kind, add, problem, ...paper }, i) => (
        <Section
          key={kind}
          name={i === 0 ? 'Papers' : undefined}
          foot={
            problem ??
            (i === papers.length - 1
              ? 'PDF, PNG or JPEG, up to 5 MB each. A clear photo is fine.'
              : undefined)
          }
          bad={Boolean(problem)}
        >
          <PaperRow
            {...paper}
            busy={busy}
            ways={[
              {
                label: paper.saved ? 'Replace with a photo' : 'Add a photo',
                icon: 'photo',
                onPress: () => add(pickPhoto),
              },
              {
                label: paper.saved ? 'Replace with a file' : 'Add a file',
                icon: 'doc',
                onPress: () => add(() => pickFile(GIVING_DOCUMENT_TYPES)),
              },
            ]}
          />
        </Section>
      ))}
      {form.rereadFailed && (
        <Notice
          body="It was added, but didn’t show here."
          action={{ label: 'Try again', onPress: () => void form.reread() }}
        />
      )}
      <Problem>
        {failed && tried
          ? `We couldn’t ${tried} it. ${failed} Everything you typed is still here.`
          : null}
      </Problem>
      <View style={styles.acts}>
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
      </View>
    </Screen>
  );
}
/** What a field takes; what is wrong with it stands under its list. */
const plain = ({
  value,
  editable,
  onChangeText,
}: ReturnType<ReturnType<typeof useCheckForm>['field']>) => ({
  value,
  editable,
  onChangeText,
});

/** One paper: its picture, and what can be done with it. */
function PaperRow({
  title,
  line,
  type,
  blob,
  onRetry,
  ways = [],
  busy,
}: {
  title: string;
  line?: string;
  type?: GivingDocumentType;
  blob: Blob | null;
  /** It is saved, but couldn't be loaded to look at. */
  onRetry?: () => void;
  /** Where a new one comes from. */
  ways?: readonly MenuItem[];
  busy?: boolean;
}) {
  const t = useTheme();
  const face = useFace(type && type !== 'application/pdf' ? blob : null);
  const view = useViewer();
  const look: MenuItem | null =
    blob && type
      ? { label: 'Open', icon: 'eye', onPress: () => void view(blob, type) }
      : onRetry
        ? { label: 'Load it again', icon: 'undo', onPress: onRetry }
        : null;
  const picture: ReactNode = face ? (
    <Image source={face} style={styles.face} contentFit="cover" />
  ) : (
    <View style={[styles.face, { backgroundColor: t.tile }]}>
      <Icon name="doc" size={18} color={type ? t.link : t.cardQuiet} />
    </View>
  );
  const small = onRetry ? 'We have it, but it didn’t load here.' : line;
  if (ways.length === 0)
    return (
      <ListRow
        title={title}
        small={small}
        before={picture}
        onPress={look?.onPress}
        chev={look !== null}
      />
    );
  return (
    <Pull groups={[look ? [look] : [], busy ? [] : ways]}>
      <ListRow
        title={title}
        small={small}
        before={picture}
        role="button"
        end={
          type ? (
            <Icon name="more" color={t.link} size={20} />
          ) : (
            <Txt color={t.link}>Add</Txt>
          )
        }
      />
    </Pull>
  );
}

const styles = StyleSheet.create({
  acts: { gap: 10, marginTop: 8 },
  face: {
    width: 36,
    height: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
