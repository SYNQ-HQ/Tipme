'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { GIVING_ORG_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingRegister,
  type RegisterFields,
} from '@/app/dashboard/giving/register/use-giving-register';
import {
  isGivingRegisterPath,
  registerSay,
} from '@/lib/poster-giving-register';
import { Chip } from '../chip';
import { NavIcon } from '../nav-icons';

// The poster Register an organisation behind the dashboard_poster switch: the Giving board's G8 (15
// Dec 2026), L1 calm form on the base scene in light and dark. Presentation only: the email check,
// the fields and suggested address, the register call, its refusals and the way to the new
// organisation's Giving page are today's hook (useGivingRegister). Styles: the poster Giving sheets,
// Transactions' fields (.dpgt, the base) and this form's own pieces under .dpg.dpgn.

const SETUP = GIVING_COPY.setup;
const WORDS = SETUP.register;
const say = registerSay(WORDS.lead);

/**
 * The poster Register an organisation. Next keeps an earlier route mounted but hidden
 * (cacheComponents), so this renders nothing on any path but its own.
 */
export function PosterGivingRegister() {
  const path = usePathname();
  if (!isGivingRegisterPath(path)) return null;
  return <RegisterPage />;
}

/** The board's warning mark beside a refused field (giving.js GI.warn). */
function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

function Scene({ children }: { children: ReactNode }) {
  return <div className="dp dpg dpgt dpgn">{children}</div>;
}

/** The poster head (board .ghd): the chip, the title, and the lead said big when there is a form. */
function Head({ lead }: { lead: boolean }) {
  return (
    <section className="dpg-hd dpgn-hd" aria-labelledby="dpgn-hi">
      <Chip>{SETUP.navLabel}</Chip>
      <h1 id="dpgn-hi" className="dp-hi dpg-hi dp-rl">
        {WORDS.title}
      </h1>
      {lead && (
        <p className="dp-say dpg-say dp-rl">
          {say.before}
          {say.em && <em>{say.em}</em>}
          {say.after}
        </p>
      )}
    </section>
  );
}

function RegisterPage() {
  const {
    id,
    emailVerified,
    host,
    form,
    set,
    typeSlug,
    errors,
    formError,
    busy,
    fields,
    submit,
  } = useGivingRegister();

  if (!emailVerified)
    return (
      <Scene>
        <Head lead={false} />
        <div className="dpg-slip dpg-slip-unsure dpgn-slip dp-rv">
          <span className="dpg-slip-ic" aria-hidden="true">
            <NavIcon name="info" />
          </span>
          <div className="dpgn-sliptxt">
            <h2 className="dpgn-sliptitle">{WORDS.confirmEmailTitle}</h2>
            <p>{WORDS.confirmEmailBody}</p>
            <Link
              className="dp-pill dpg-pill-k dpgt-sm dpgn-go"
              href="/dashboard/settings"
            >
              {WORDS.goToSettings}
            </Link>
          </div>
        </div>
      </Scene>
    );

  /** One field (board .field): the label, the box, its hint, and today's refusal under it. */
  const field = (
    key: keyof RegisterFields,
    label: string,
    control: (props: {
      id: string;
      className: string;
      'aria-invalid': boolean;
      'aria-describedby': string | undefined;
    }) => ReactNode,
    { hint, full = false }: { hint?: string; full?: boolean } = {},
  ) => {
    const at = `${id}-${key}`;
    const error = errors[key];
    const describedBy =
      [hint ? `${at}-hint` : '', error ? `${at}-error` : '']
        .filter(Boolean)
        .join(' ') || undefined;
    return (
      <div className={`dpgt-field${full ? ' dpgt-full' : ''}`}>
        <label htmlFor={at}>{label}</label>
        {control({
          id: at,
          className: `dpgt-inp${error ? ' dpgn-bad' : ''}`,
          'aria-invalid': Boolean(error),
          'aria-describedby': describedBy,
        })}
        {hint && (
          <p id={`${at}-hint`} className="dpgt-hint">
            {hint}
          </p>
        )}
        {error && (
          <p id={`${at}-error`} className="dpgn-err" role="alert">
            <WarnIcon />
            {error}
          </p>
        )}
      </div>
    );
  };

  /** A text box bound to the form. */
  const input = (
    key: Exclude<keyof RegisterFields, 'type' | 'description'>,
    props: InputHTMLAttributes<HTMLInputElement> = {},
  ) =>
    function TextBox(bound: Parameters<Parameters<typeof field>[2]>[0]) {
      return (
        <input
          {...bound}
          value={form[key]}
          onChange={(event) => set(key, event.target.value)}
          {...props}
        />
      );
    };

  return (
    <Scene>
      <Head lead />
      <form
        ref={fields}
        className="dpg-card dpgn-form dp-rv"
        noValidate
        onSubmit={(event) => void submit(event)}
        aria-describedby={formError ? `${id}-form-error` : undefined}
      >
        <fieldset className="dpgn-fs">
          <legend>{WORDS.aboutGroup}</legend>
          <div className="dpgt-form">
            {field(
              'name',
              WORDS.name,
              input('name', {
                maxLength: 80,
                required: true,
                autoComplete: 'organization',
              }),
            )}
            {field(
              'slug',
              WORDS.slug,
              (bound) => (
                <input
                  {...bound}
                  value={form.slug}
                  maxLength={40}
                  required
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(event) => typeSlug(event.target.value)}
                />
              ),
              { hint: `${host}/give/${form.slug || 'your-organisation'}` },
            )}
            {field('type', WORDS.type, (bound) => (
              <select
                {...bound}
                value={form.type}
                onChange={(event) => set('type', event.target.value)}
              >
                {GIVING_ORG_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {SETUP.types[type]}
                  </option>
                ))}
              </select>
            ))}
            {field(
              'description',
              WORDS.description,
              (bound) => (
                <textarea
                  {...bound}
                  className={`${bound.className} dpgn-ta`}
                  rows={3}
                  maxLength={500}
                  value={form.description}
                  onChange={(event) => set('description', event.target.value)}
                />
              ),
              { hint: WORDS.descriptionHint, full: true },
            )}
          </div>
        </fieldset>
        <fieldset className="dpgn-fs">
          <legend>{WORDS.contactGroup}</legend>
          <p className="dpgt-hint dpgn-note">{WORDS.contactHint}</p>
          <div className="dpgt-form">
            {field(
              'contactName',
              WORDS.contactName,
              input('contactName', {
                maxLength: 80,
                required: true,
                autoComplete: 'name',
              }),
            )}
            {field(
              'contactEmail',
              WORDS.contactEmail,
              input('contactEmail', {
                type: 'email',
                maxLength: 254,
                required: true,
                autoComplete: 'email',
              }),
            )}
            {field(
              'contactPhone',
              WORDS.contactPhone,
              input('contactPhone', {
                type: 'tel',
                maxLength: 32,
                autoComplete: 'tel',
              }),
            )}
          </div>
        </fieldset>
        <div className="dpgn-send">
          <button
            type="submit"
            className="dp-pill dpg-pill-p dpgn-pill"
            disabled={busy}
          >
            {busy ? WORDS.sending : WORDS.submit}
          </button>
          <p
            id={`${id}-form-error`}
            className="dpgt-status dpgt-bad"
            role="alert"
          >
            {formError}
          </p>
        </div>
      </form>
    </Scene>
  );
}
