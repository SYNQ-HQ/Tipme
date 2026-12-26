'use client';
import { useId, useState, type FormEvent } from 'react';
import type {
  DashboardTrialGroup,
  OpsDashboardTrialPerson,
  OpsFeatureSwitches,
} from '@tipme/contracts';
import { Button, InputField, Slip, TextareaField } from '@tipme/ui';
import { DashboardTrialFeedback } from '@/components/ops/dashboard-trial-feedback';
import { ReasonAction } from '@/components/ops/reason-action';
import { previewAddProblem } from '@/lib/dashboard-preview';
import {
  TRIAL_GROUP_NAME,
  trialGroups,
  trialListHint,
  trialPersonName,
  trialPersonNow,
} from '@/lib/dashboard-trial';
import { when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';
import { opsAct } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/switches/dashboard-trial/people';

const staffWord = (id: string) => `staff …${id.slice(-6)}`;

/**
 * The redesigned dashboard's side-by-side trial (25 Dec 2026), on the dashboard_redesign switch: who is
 * in the new and the old group. Built as the poster's preview emails are (dashboard-preview-emails.tsx):
 * each change takes a reason and a fresh code, is audited, and addresses show masked.
 */
export function DashboardTrialPeople({
  items,
  switchOn,
  onChanged,
}: {
  items: OpsDashboardTrialPerson[];
  switchOn: boolean;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  // A new form (empty fields) after each person added.
  const [round, setRound] = useState(0);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const group = form.get('group') as DashboardTrialGroup;
    const reason = String(form.get('reason') ?? '').trim();
    const problem = previewAddProblem(email, reason);
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    setDone('');
    const answer = await opsAct<OpsFeatureSwitches>(PATH, {
      method: 'POST',
      body: { email, group, reason },
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await onChanged();
      return setError(
        answer.code === 'VALIDATION_FAILED'
          ? 'Check the email: a full address that isn’t in either group already.'
          : refusalWords(answer),
      );
    }
    setDone(
      group === 'new'
        ? 'Added to the new group. They see the redesigned dashboard from their next page load.'
        : 'Added to the old group. Nothing changes for them.',
    );
    setRound((n) => n + 1);
    await onChanged();
  };

  /** Moves or removes one person; the words say what it means for them. */
  const change =
    (path: string, body: { group?: DashboardTrialGroup }, said: string) =>
    async (reason: string): Promise<string | null> => {
      const answer = await opsAct<OpsFeatureSwitches>(`${PATH}/${path}`, {
        method: 'POST',
        body: { ...body, reason },
      });
      if (answer.kind === 'refused') {
        if (outcomeIsUnknown(answer)) await onChanged();
        return refusalWords(answer);
      }
      setDone(said);
      await onChanged();
      return null;
    };

  return (
    <div
      className="ops-switch-row__preview"
      data-testid="dashboard-trial-people"
    >
      <h3>Side-by-side trial</h3>
      <p className="tm-hint">{trialListHint(switchOn)}</p>
      {done && (
        <Slip dense tone="neutral" title="Saved">
          {done}
        </Slip>
      )}
      {trialGroups(items).map(({ group, title, people }) => {
        const other = group === 'new' ? 'old' : 'new';
        return (
          <div
            key={group}
            className="ops-switch-row__preview"
            data-testid={`dashboard-trial-${group}`}
          >
            <h4 id={`${id}-${group}`}>{title}</h4>
            {people.length > 0 && (
              <ul className="ops-list" aria-labelledby={`${id}-${group}`}>
                {people.map((item) => {
                  const name = trialPersonName(item);
                  const now = trialPersonNow(item);
                  return (
                    <li key={item.id} data-testid="dashboard-trial-person">
                      <strong>{name}</strong> · {when(item.addedAt)} ·{' '}
                      {staffWord(item.addedBy)}
                      <br />
                      {now && (
                        <>
                          {now}
                          <br />
                        </>
                      )}
                      <span className="tm-hint">{item.reason}</span>
                      <ReasonAction
                        open={`Move ${name} to the ${other} group…`}
                        field={`Why move ${name} to the ${other} group?`}
                        submit="Move"
                        onSubmit={change(
                          `${item.id}/move`,
                          { group: other },
                          `Moved ${name} to the ${other} group. They see ${
                            other === 'new'
                              ? 'the redesigned dashboard'
                              : 'the old dashboard'
                          } from their next page load.`,
                        )}
                      />
                      <ReasonAction
                        open={`Remove ${name}…`}
                        field={`Why remove ${name}?`}
                        submit="Remove"
                        onSubmit={change(
                          `${item.id}/remove`,
                          {},
                          `Removed ${name}. They see today’s dashboard from their next page load.`,
                        )}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <form
        key={round}
        className="ops-reason"
        onSubmit={(e) => void add(e)}
        noValidate
      >
        <InputField
          id={`${id}-email`}
          name="email"
          label="Email to add"
          hint="The email the person signs in to TipMe with."
          type="email"
          autoComplete="off"
          spellCheck={false}
        />
        <div className="tm-field">
          <label htmlFor={`${id}-group`}>Group</label>
          <select id={`${id}-group`} name="group" className="tm-input">
            {(['new', 'old'] as const).map((group) => (
              <option key={group} value={group}>
                {TRIAL_GROUP_NAME[group]}
              </option>
            ))}
          </select>
        </div>
        <TextareaField
          id={`${id}-reason`}
          name="reason"
          label="Reason for adding them"
          hint="Recorded in the audit log with your name and the time. Don’t type the full email here."
          maxLength={500}
        />
        {error && (
          <Slip dense tone="error" title="Not added">
            {error}
          </Slip>
        )}
        <Button
          variant="continue"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Add to the trial
        </Button>
      </form>
      <DashboardTrialFeedback people={items.length} />
    </div>
  );
}
