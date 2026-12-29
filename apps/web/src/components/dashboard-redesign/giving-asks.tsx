'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SectionProps } from '@/app/dashboard/giving/giving-shell';
import {
  useGivingAmounts,
  useGivingSwitches,
  useInTurn,
  type AskSwitch,
} from '@/app/dashboard/giving/sections/use-giving-asks';
import { useOnline } from '@/components/use-online';
import { whyNot } from '@/lib/redesign-giving-start';
import { AddressField } from './business-parts';
import { Problem, Switch, Words } from './settings-parts';

type Say = (words: string) => void;
const ORDER = ['First', 'Second', 'Third'];

/**
 * What people are asked when they give, inside Details (batch 10, approved 27 Dec 2026). Each switch
 * saves by itself; only the amounts wait for a button.
 */
export function GivingAsks({ say, ...props }: SectionProps & { say: Say }) {
  const { organisation } = props;
  const inTurn = useInTurn();
  const { on, refused, turn } = useGivingSwitches({ ...props, inTurn });
  const toggle = (key: AskSwitch, title: string, small: string) => (
    <>
      <Switch
        title={title}
        small={small}
        on={on(key)}
        onChange={(next) =>
          void turn(key, next).then((saved) => saved && say('Saved'))
        }
      />
      <Problem
        text={
          refused?.key === key
            ? `We couldn’t save that. ${whyNot(refused.text)}`
            : ''
        }
      />
    </>
  );
  return (
    <div className="dr-setcol dr-asks">
      <section className="dr-panel dr-setlist">
        {toggle(
          'askName',
          'Ask people their name',
          'They can still leave it empty',
        )}
        {toggle(
          'otherAsksPurpose',
          'Ask what a gift is for',
          'Only when they choose “Other”',
        )}
      </section>
      <Amounts {...props} inTurn={inTurn} say={say} />
      <section className="dr-panel dr-setlist">
        {organisation.plan === 'pro' ? (
          toggle(
            'weeklySummary',
            'Summary by email each week',
            'What was given, every Monday',
          )
        ) : (
          <div className="dr-row dr-row--told">
            <span className="dr-row__words">
              <b>Summary by email each week</b>
              <small>Comes with Giving Pro</small>
            </span>
            {organisation.role === 'owner' && (
              <a className="dr-btn dr-btn--quiet dr-btn--small" href="#plan">
                See Giving Pro
              </a>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Amounts({
  say,
  ...props
}: Parameters<typeof useGivingAmounts>[0] & { say: Say }) {
  const { picks, type, errors, failed, busy, minimum, save } =
    useGivingAmounts(props);
  const online = useOnline();
  const form = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [refused]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (await save()) say('Saved');
    else setRefused((n) => n + 1);
  };
  return (
    <form
      ref={form}
      className="dr-panel dr-give__form"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <h2>Amounts to tap</h2>
      <p className="dr-soft">
        People can always type their own.{' '}
        <Words of={`Each is at least ${minimum}.`} />
      </p>
      <div className="dr-asks__three">
        {picks.map((pick, index) => (
          <div key={index}>
            <AddressField
              label={ORDER[index]!}
              before="₦"
              inputMode="decimal"
              value={pick}
              error={errors[index]}
              onChange={(event) => type(index, event.target.value)}
            />
          </div>
        ))}
      </div>
      <Problem text={failed && `We couldn’t save them. ${whyNot(failed)}`} />
      <button
        type="submit"
        className="dr-btn dr-btn--purple"
        aria-busy={busy}
        disabled={!online}
      >
        Save amounts
      </button>
    </form>
  );
}
