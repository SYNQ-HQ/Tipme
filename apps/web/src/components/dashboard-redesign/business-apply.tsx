'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApplyForm } from '@/app/dashboard/business/apply/use-apply-form';
import { useOnline } from '@/components/use-online';
import type { SetupField } from '@/lib/business/setup-form';
import { isBusinessApplyPath } from '@/lib/poster-business';
import { AddressField } from './business-parts';
import { HeartButton } from './heart-button';
import { NewLogoField } from './new-logo';
import { Field } from './settings-parts';

/**
 * The redesigned Create your business (approved on the review board, 24 Dec 2026). Drawing only: the
 * fields, rules, request and answer are useApplyForm()'s, which today's form calls too. Next keeps a
 * page you left hidden in the document: draw nothing behind another screen.
 */
export function RedesignBusinessApply() {
  return isBusinessApplyPath(usePathname()) ? <Apply /> : null;
}

const Title = () => (
  <div className="dr-title">
    <h1>Create your business</h1>
  </div>
);

function Apply() {
  const {
    emailVerified,
    host,
    form,
    set,
    setSlugTyped,
    errors,
    formError,
    busy,
    made,
    logo,
    logoLost,
    fields,
    done,
    submit,
  } = useApplyForm();
  const online = useOnline();
  if (made)
    return (
      <section
        ref={done}
        className="dr-card dr-applied"
        aria-labelledby="dr-applied"
        data-testid="business-applied"
      >
        <HeartButton mood="busy" small />
        <h1 id="dr-applied" className="dr-lead">
          Thanks. We’re checking {made.name}.
        </h1>
        <p className="dr-quiet">Your codes go live once it’s verified.</p>
        {logoLost && <p>Its logo didn’t save. You can add it in Details.</p>}
        <div className="dr-acts">
          <Link
            className="dr-btn dr-btn--white dr-btn--small"
            href={`/dashboard/business?business=${made.id}`}
          >
            Go to your business
          </Link>
        </div>
      </section>
    );
  if (!emailVerified)
    return (
      <>
        <Title />
        <section className="dr-card">
          <p className="dr-lead">Confirm your email first</p>
          <p className="dr-quiet">
            TipMe uses it to reach you about the business.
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

  const field = (key: keyof typeof form, error: SetupField) => ({
    value: form[key],
    error: errors[error],
    onChange: (event: { target: { value: string } }) =>
      set(key, event.target.value),
  });
  const address = (key: 'slug' | 'locationSlug', error: SetupField) => ({
    value: form[key],
    error: errors[error],
    onChange: (event: { target: { value: string } }) => {
      setSlugTyped((typed) => ({
        ...typed,
        [key === 'slug' ? 'business' : 'location']: true,
      }));
      set(key, event.target.value.toLowerCase());
    },
  });
  // Marked and still empty: "missing". A wrong one says so beside itself, and takes the focus.
  const missing =
    (errors.name && !form.name.trim()) ||
    (errors['location.name'] && !form.locationName.trim()) ||
    (errors['location.address'] && !form.address.trim()) ||
    (errors.contactName && !form.contactName.trim()) ||
    (errors.contactEmail && !form.contactEmail.trim());
  return (
    <>
      <Title />
      <form
        ref={fields}
        className="dr-apply"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div role="alert">
          {(missing || formError) && (
            <div className="dr-card dr-apply__said">
              <p className="dr-lead">
                {missing ? 'A few things are missing' : 'We couldn’t send it'}
              </p>
              <p className="dr-quiet">
                {missing
                  ? 'They’re marked below.'
                  : `${formError} Everything you typed is still here.`}
              </p>
            </div>
          )}
        </div>
        <div className="dr-two">
          <div className="dr-setcol">
            <fieldset className="dr-panel">
              <legend>Your business</legend>
              <NewLogoField name={form.name} logo={logo} disabled={busy} />
              <Field
                label="Business name"
                maxLength={80}
                required
                autoComplete="organization"
                {...field('name', 'name')}
              />
              <AddressField
                label="Address on TipMe"
                before={`${host}/b/`}
                maxLength={40}
                required
                hint="It can’t change after TipMe verifies you."
                {...address('slug', 'slug')}
              />
            </fieldset>
            <fieldset className="dr-panel">
              <legend>First place</legend>
              <Field
                label="Name of the place"
                maxLength={60}
                required
                autoComplete="off"
                placeholder="Yaba"
                {...field('locationName', 'location.name')}
              />
              <AddressField
                label="Its address on TipMe"
                before={`…/${form.slug || 'name'}/`}
                maxLength={30}
                required
                {...address('locationSlug', 'location.slug')}
              />
              <Field
                label="Street address"
                maxLength={200}
                required
                autoComplete="street-address"
                {...field('address', 'location.address')}
              />
            </fieldset>
          </div>
          <fieldset className="dr-panel">
            <legend>Who should TipMe contact?</legend>
            <p className="dr-soft">Customers don’t see this.</p>
            <Field
              label="Name"
              maxLength={80}
              required
              autoComplete="name"
              {...field('contactName', 'contactName')}
            />
            <Field
              label="Email"
              type="email"
              maxLength={254}
              required
              autoComplete="email"
              {...field('contactEmail', 'contactEmail')}
            />
            <Field
              label="Phone, if you like"
              type="tel"
              maxLength={32}
              autoComplete="tel"
              {...field('contactPhone', 'contactPhone')}
            />
            <button
              type="submit"
              className="dr-btn dr-btn--purple"
              aria-busy={busy}
              disabled={!online}
            >
              {!online
                ? 'Send when you’re back online'
                : busy
                  ? 'Sending…'
                  : 'Send to TipMe'}
            </button>
          </fieldset>
        </div>
      </form>
    </>
  );
}
