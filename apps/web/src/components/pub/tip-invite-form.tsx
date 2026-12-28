'use client';
import { useId, useRef, useState, type FormEvent } from 'react';
import type { MyTipInvite, MyTipInvites } from '@tipme/contracts';
import {
  shortInviteName,
  TIP_INVITE_NAME_MAX,
} from '@tipme/contracts/tip-invite';
import { InputField } from '@tipme/ui';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { makeInvite } from '@/lib/tip-invites/api';
import {
  findProblems,
  makeFailed,
  NAME_MISSING,
  readAmount,
  type InviteForm,
  type InviteProblems,
} from '@/lib/tip-invites/words';
import { PubButton, PubNote } from './pub-parts';

const EMPTY: InviteForm = { recipient: '', choice: '', typed: '', name: '' };

/**
 * Who it is for, how much, and who it is from: the only things an invite holds. Someone with a page is
 * named by their page. Nothing is charged or sent; the server checks all of it again.
 */
export function TipInviteForm({
  mine,
  onMade,
  onRefused,
}: {
  mine: MyTipInvites;
  onMade: (invite: MyTipInvite) => void;
  /** Ten are waiting, invites were turned off, or the page was paused: the desk says which. */
  onRefused: (code: string) => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(EMPTY);
  const [problems, setProblems] = useState<InviteProblems>({});
  const [failed, setFailed] = useState<{ title: string; words: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  // The server says whether they have a page; a name it still wants is asked for.
  const [asksName, setAsksName] = useState(mine.maker.kind === 'browser');
  const { rules } = mine;

  const type = (next: Partial<InviteForm>, clears: keyof InviteProblems) => {
    setValue((now) => ({ ...now, ...next }));
    setProblems((now) => ({ ...now, [clears]: undefined }));
  };
  /** Says what is wrong and goes to the first of it. */
  const point = (found: InviteProblems) => {
    setProblems(found);
    requestAnimationFrame(() =>
      form.current
        ?.querySelector<HTMLElement>(
          'input[aria-invalid="true"], [data-missing] input',
        )
        ?.focus(),
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const found = findProblems(value, { rules, asksName });
    setFailed(null);
    if (Object.keys(found).length > 0) return point(found);
    setBusy(true);
    const result = await makeInvite({
      recipientName: value.recipient,
      amountMinor:
        value.choice === 'other'
          ? (readAmount(value.typed) as string)
          : value.choice,
      ...(asksName ? { supporterName: value.name } : {}),
    });
    setBusy(false);
    if (result.ok) return onMade(result.data);
    if (
      result.status === 404 ||
      result.code === 'TIP_INVITES_FULL' ||
      result.code === 'TIP_INVITES_NOT_ALLOWED'
    )
      return onRefused(result.code);
    if (result.code === 'TIP_INVITE_NAME_NEEDED') {
      setAsksName(true);
      return point({ name: NAME_MISSING });
    }
    setFailed(makeFailed(result));
  };
  const smallest = formatNaira(rules.minMinor);

  return (
    <div className="pub-two pub-two--mid">
      <div>
        <h1 className="pub-big pub-inv-first" tabIndex={-1}>
          Tip someone who isn’t on TipMe
        </h1>
        <p className="pub-big__more">
          Send them an invite. You pay when their page is ready, not now.
        </p>
      </div>
      {/* No browser form restoration: after Back, the controls must match React's state. */}
      <form
        ref={form}
        className="pub-card pub-inv-form"
        onSubmit={(event) => void submit(event)}
        noValidate
        autoComplete="off"
      >
        {failed && (
          <PubNote tone="bad" title={failed.title}>
            {failed.words}
          </PubNote>
        )}
        <InputField
          id={`${id}-who`}
          label="Who is it for?"
          placeholder="Their name"
          maxLength={TIP_INVITE_NAME_MAX}
          autoComplete="off"
          disabled={busy}
          value={value.recipient}
          error={problems.recipient}
          onChange={(event) =>
            type({ recipient: event.target.value }, 'recipient')
          }
        />
        <fieldset
          className="pub-inv-amounts"
          disabled={busy}
          data-missing={problems.amount ? true : undefined}
          aria-describedby={problems.amount ? `${id}-amount-error` : undefined}
        >
          <legend>How much do you want to tip?</legend>
          <div className="pub-inv-amounts__row">
            {[...rules.amountsMinor, 'other'].map((amount) => (
              <label key={amount}>
                <input
                  type="radio"
                  name={`${id}-amount`}
                  value={amount}
                  checked={value.choice === amount}
                  onChange={() => type({ choice: amount }, 'amount')}
                  // A tap on Other opens the keyboard at once; the arrow keys keep their place.
                  onClick={(event) => {
                    if (amount !== 'other' || event.detail === 0) return;
                    requestAnimationFrame(() =>
                      document.getElementById(`${id}-own`)?.focus(),
                    );
                  }}
                />
                {amount === 'other' ? 'Other' : <Money minor={amount} />}
              </label>
            ))}
          </div>
          {problems.amount && (
            <p
              className="tm-field-error"
              id={`${id}-amount-error`}
              role="alert"
            >
              {problems.amount}
            </p>
          )}
          {value.choice === 'other' && (
            <InputField
              id={`${id}-own`}
              label="Your amount"
              hint={`${smallest} or more.`}
              className="money"
              inputMode="decimal"
              maxLength={20}
              value={value.typed}
              error={problems.typed}
              onChange={(event) => type({ typed: event.target.value }, 'typed')}
            />
          )}
        </fieldset>
        {asksName ? (
          <InputField
            id={`${id}-me`}
            label="Your name"
            placeholder="So they know it’s you"
            maxLength={TIP_INVITE_NAME_MAX}
            autoComplete="name"
            disabled={busy}
            value={value.name}
            error={problems.name}
            onChange={(event) => type({ name: event.target.value }, 'name')}
          />
        ) : (
          <p className="pub-hint pub-inv-from">
            They’ll see it’s from {shortInviteName(mine.maker.name ?? '')}, the
            name on your page.
          </p>
        )}
        <div className="pub-acts">
          <PubButton kind="go" type="submit" busy={busy}>
            {busy ? 'Making the link' : failed ? 'Try again' : 'Make the link'}
          </PubButton>
        </div>
        <p className="pub-hint pub-inv-under">
          Nothing is charged now. You send the link yourself.
        </p>
      </form>
    </div>
  );
}
