'use client';
import { useId, useState, type FormEvent } from 'react';
import type {
  OpsDashboardPreviewEmail,
  OpsFeatureSwitches,
} from '@tipme/contracts';
import { Button, InputField, Slip, TextareaField } from '@tipme/ui';
import { ReasonAction } from '@/components/ops/reason-action';
import { previewAddProblem } from '@/lib/dashboard-preview';
import { when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';
import { opsAct } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/switches/dashboard-preview/emails';

const staffWord = (id: string) => `staff …${id.slice(-6)}`;

/**
 * The dashboard_poster switch's preview emails (owner, 13 Dec 2026): people who may try the new
 * dashboard while the switch is off. Added and removed with a reason and a fresh code, audited.
 * Addresses show masked, as every contact in Ops; staff type the full one only to add it.
 */
export function DashboardPreviewEmails({
  items,
  switchOn,
  onChanged,
}: {
  items: OpsDashboardPreviewEmail[];
  switchOn: boolean;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  // A new form (empty fields) after each email added.
  const [round, setRound] = useState(0);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const reason = String(form.get('reason') ?? '').trim();
    const problem = previewAddProblem(email, reason);
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    setDone('');
    const answer = await opsAct<OpsFeatureSwitches>(PATH, {
      method: 'POST',
      body: { email, reason },
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await onChanged();
      return setError(
        answer.code === 'VALIDATION_FAILED'
          ? 'Check the email: a full address that isn’t on the list already.'
          : refusalWords(answer),
      );
    }
    setDone('Added. They can try the new dashboard from their next page load.');
    setRound((n) => n + 1);
    await onChanged();
  };

  const remove =
    (item: OpsDashboardPreviewEmail) =>
    async (reason: string): Promise<string | null> => {
      const answer = await opsAct<OpsFeatureSwitches>(
        `${PATH}/${item.id}/remove`,
        { method: 'POST', body: { reason } },
      );
      if (answer.kind === 'refused') {
        if (outcomeIsUnknown(answer)) await onChanged();
        return refusalWords(answer);
      }
      setDone(
        `Removed ${item.email}. They see today’s dashboard from their next page load.`,
      );
      await onChanged();
      return null;
    };

  return (
    <div
      className="ops-switch-row__preview"
      data-testid="dashboard-preview-emails"
    >
      <h3 id={`${id}-title`}>Preview emails</h3>
      <p className="tm-hint">
        {switchOn
          ? 'The switch is on, so everyone sees the new dashboard. These people are offered the choice again once it is off.'
          : 'While the switch is off, people signed in with a verified email on this list can switch between the new dashboard and today’s. They start on the new one. Everyone else sees today’s.'}
      </p>
      {done && (
        <Slip dense tone="neutral" title="Saved">
          {done}
        </Slip>
      )}
      {items.length === 0 ? (
        <p className="tm-hint">No preview emails yet.</p>
      ) : (
        <ul className="ops-list" aria-labelledby={`${id}-title`}>
          {items.map((item) => (
            <li key={item.id} data-testid="dashboard-preview-email">
              <strong>{item.email}</strong> · {when(item.addedAt)} ·{' '}
              {staffWord(item.addedBy)}
              <br />
              <span className="tm-hint">{item.reason}</span>
              <ReasonAction
                open={`Remove ${item.email}…`}
                field={`Why remove ${item.email}?`}
                submit="Remove"
                onSubmit={remove(item)}
              />
            </li>
          ))}
        </ul>
      )}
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
        <TextareaField
          id={`${id}-reason`}
          name="reason"
          label="Reason for adding it"
          hint="Recorded in the audit log with your name and the time."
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
          Add email
        </Button>
      </form>
    </div>
  );
}
