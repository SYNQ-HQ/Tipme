'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef } from 'react';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingRegister,
  type RegisterFields,
} from '@/app/dashboard/giving/register/use-giving-register';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import {
  isGivingRegisterPath,
  registerWords,
  whyNot,
} from '@/lib/redesign-giving-start';
import { AddressField } from './business-parts';
import { LinesField } from './dev-parts';
import { HeartButton } from './heart-button';
import { NewLogoField } from './new-logo';
import { Field } from './settings-parts';

/**
 * The redesigned Add your organisation (batch 10, approved 27 Dec 2026). Drawing only: the fields,
 * the request and its refusals are useGivingRegister()'s, which today's form calls too. Next keeps a
 * page you left hidden in the document: draw nothing behind another screen.
 */
export function RedesignGivingRegister() {
  return isGivingRegisterPath(usePathname()) ? <Register /> : null;
}

const Top = () => (
  <>
    <Link className="dr-setback dr-give__back" href="/dashboard/giving">
      <NavIcon name="chev" />
      Giving
    </Link>
    <div className="dr-title">
      <h1>Add your organisation</h1>
    </div>
  </>
);

function Register() {
  const {
    emailVerified,
    host,
    form,
    set,
    typeSlug,
    errors,
    formError,
    busy,
    logo,
    logoLost,
    fields,
    submit,
  } = useGivingRegister();
  const online = useOnline();
  const id = useId();
  // Marked fields say what is wrong themselves; only a failure of the whole is said on top.
  const failed = formError && Object.keys(errors).length === 0;
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failed) said.current?.focus();
  }, [failed]);
  const onward = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (logoLost) onward.current?.focus();
  }, [logoLost]);

  // Made, all but its logo: said before it opens.
  if (logoLost)
    return (
      <section
        className="dr-card dr-applied"
        aria-labelledby={`${id}-made`}
        data-testid="giving-registered"
      >
        <HeartButton mood="busy" small />
        <h1 id={`${id}-made`} className="dr-lead">
          Thanks. We’re checking {logoLost.name}.
        </h1>
        <p>Its logo didn’t save. You can add it in Details.</p>
        <div className="dr-acts">
          <Link
            ref={onward}
            className="dr-btn dr-btn--white dr-btn--small"
            href={`/dashboard/giving?org=${encodeURIComponent(logoLost.id)}`}
          >
            Go to your organisation
          </Link>
        </div>
      </section>
    );
  if (!emailVerified)
    return (
      <>
        <Top />
        <section className="dr-card">
          <p className="dr-lead">Confirm your email first</p>
          <p className="dr-quiet">
            TipMe writes to you there about your organisation.
          </p>
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--white dr-btn--small"
              href="/dashboard/settings"
            >
              Go to Settings
            </Link>
          </div>
        </section>
      </>
    );

  const field = (key: Exclude<keyof RegisterFields, 'type'>) => ({
    value: form[key],
    error: registerWords(key, errors[key]),
    onChange: (event: { target: { value: string } }) =>
      set(key, event.target.value),
  });
  return (
    <>
      <Top />
      <form
        ref={fields}
        className="dr-apply dr-give__form"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div role="alert" ref={said} tabIndex={-1} className="dr-give__said">
          {failed && (
            <div className="dr-panel">
              <p>
                <b>We couldn’t send it</b>
              </p>
              <p>{whyNot(formError)} Everything you typed is still here.</p>
            </div>
          )}
        </div>
        <div className="dr-two">
          <fieldset className="dr-panel">
            <legend>Your organisation</legend>
            <NewLogoField name={form.name} logo={logo} disabled={busy} />
            <Field
              label="Name"
              maxLength={80}
              required
              autoComplete="organization"
              {...field('name')}
            />
            <AddressField
              label="Address on TipMe"
              before={`${host}/give/`}
              maxLength={40}
              required
              hint="It can’t change after TipMe verifies you."
              {...field('slug')}
              onChange={(event) => typeSlug(event.target.value)}
            />
            <label className="dr-field" htmlFor={`${id}-type`}>
              Kind of organisation
            </label>
            <select
              id={`${id}-type`}
              className="dr-input"
              value={form.type}
              onChange={(event) => set('type', event.target.value)}
            >
              {GIVING_ORG_TYPES.map((type) => (
                <option key={type} value={type}>
                  {GIVING_COPY.setup.types[type]}
                </option>
              ))}
            </select>
            <LinesField
              label="About, if you like"
              rows={3}
              maxLength={500}
              autoCapitalize="sentences"
              spellCheck
              hint="A line or two people read on your page."
              {...field('description')}
            />
          </fieldset>
          <fieldset className="dr-panel">
            <legend>Who should TipMe contact?</legend>
            <p className="dr-soft">People who give don’t see this.</p>
            <Field
              label="Name"
              maxLength={80}
              required
              autoComplete="name"
              {...field('contactName')}
            />
            <Field
              label="Email"
              type="email"
              maxLength={254}
              required
              autoComplete="email"
              {...field('contactEmail')}
            />
            <Field
              label="Phone, if you like"
              type="tel"
              maxLength={32}
              autoComplete="tel"
              {...field('contactPhone')}
            />
            <button
              type="submit"
              className="dr-btn dr-btn--purple"
              disabled={busy || !online}
            >
              {!online
                ? 'Add it when you’re back online'
                : busy
                  ? 'Adding…'
                  : 'Add it'}
            </button>
            <p className="dr-hint">
              You can set everything up straight away. It takes gifts once TipMe
              has verified it.
            </p>
          </fieldset>
        </div>
      </form>
    </>
  );
}
