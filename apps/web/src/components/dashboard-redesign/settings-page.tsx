'use client';
import Link from 'next/link';
import { useId, useRef, useState, type FormEvent } from 'react';
import {
  PRO_LINK_LIMIT,
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_KEYS,
  detectPlatform,
  isAdultPlatform,
  linkHandle,
  socialLinkProblem,
} from '@tipme/contracts';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import {
  aboutFrom,
  changesLeft,
  useAbout,
  useHandleChange,
  usePageState,
  usePhoto,
  useTipAmounts,
} from '@/app/dashboard/settings/sections/use-my-page';
import { CoverSettings } from '@/components/account/cover-settings';
import { useRecipient } from '@/components/account/recipient-context';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import {
  ImagePicker,
  PickerInitials,
} from '@/components/image-picker/image-picker';
import { ProfileCover } from '@/components/profile/cover';
import { hasAvatar } from '@/lib/avatar-source';
import { PRO } from '@/lib/dashboard-nav';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import {
  addRow,
  editorFrom,
  hiddenStatus,
  moveRow,
  rowProblems,
  shownLinks,
  toggleFeatured,
  type LinkRow,
} from '@/lib/link-editor';
import {
  bareLink,
  wholeLink,
  type SettingsSheet,
} from '@/lib/redesign-settings';
import { saveLinks } from '@/lib/save-links';
import { useSiteHost } from '@/lib/site-host';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import {
  Elsewhere,
  Face,
  Field,
  Main,
  Problem,
  Quiet,
  SetRow,
  SetSheet,
  Switch,
  Words,
} from './settings-parts';

type Shared = {
  sheet: SettingsSheet | null;
  open: (sheet: SettingsSheet | null) => void;
  say: (words: string) => void;
};
type Job = { say: Shared['say']; onClose: () => void };

const naira = (minor: string) => formatNaira(minor);

/** My page: what people see, whether they can open it, and the small jobs that change it. */
export function SettingsPage({
  sheet,
  open,
  say,
  studioOn,
}: Shared & { studioOn: boolean }) {
  const { profile } = useRecipient();
  const state = usePageState();
  const photo = usePhoto();
  const [cover, setCover] = useState(false);
  const shown = hasAvatar(profile.avatarPath ?? null);
  const amounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  const { rows } = editorFrom(profile);
  const takeBack =
    profile.usernameTakeBack?.kind === 'current'
      ? profile.usernameTakeBack
      : null;
  const counted = profile.handleChanges;
  const left = counted ? Math.max(0, counted.allowed - counted.used) : null;
  const words = [profile.role, profile.bio].filter(Boolean).join('. ');
  const close = () => open(null);
  return (
    <div className="dr-two">
      <div className="dr-setcol">
        {takeBack && (
          <div className="dr-notice">
            <span>
              <b>Choose a new username</b>
              TipMe needs @{takeBack.handle} back by {dateOf(takeBack.dueAt)}. A
              new one won’t use up any of your changes.
            </span>
            <button
              type="button"
              className="dr-btn dr-btn--black dr-btn--small"
              onClick={() => open('username')}
            >
              Choose
            </button>
          </div>
        )}
        <div className="dr-panel">
          <div className="dr-setme dr-setme--in">
            <Face of={profile} size={76} />
            <span>
              <b>{profile.displayName}</b>
              <small>@{profile.handle}</small>
            </span>
          </div>
          {'avatarPath' in profile && (
            <div className="dr-setacts">
              <button
                type="button"
                className="dr-btn dr-btn--quiet dr-btn--small"
                onClick={() => open('photo')}
              >
                {shown ? 'Change photo' : 'Add a photo'}
              </button>
              {shown && (
                <button
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--small"
                  aria-busy={photo.busy}
                  onClick={async () => {
                    if (!photo.busy && (await photo.removePhoto()))
                      say('Photo removed. Your page shows your first letter.');
                  }}
                >
                  Remove<span className="sr-only"> photo</span>
                </button>
              )}
            </div>
          )}
          <Problem text={photo.error} />
        </div>
        <div className="dr-panel dr-setlist">
          <SetRow
            title="Name and bio"
            now={words || 'Say what you do'}
            onClick={() => open('about')}
          />
          <SetRow
            title="Links"
            now={
              rows
                .map((row) => SOCIAL_PLATFORMS[row.platform].label)
                .join(', ') || 'None yet'
            }
            onClick={() => open('links')}
          />
          <SetRow
            title="Tip amounts"
            now={amounts.presetsMinor.map(naira).join(', ')}
            onClick={() => open('amounts')}
          />
          <SetRow
            title="Username"
            now={
              takeBack
                ? 'Choose a new one'
                : profile.plan !== 'pro'
                  ? 'Changes come with Pro'
                  : left === null
                    ? `@${profile.handle}`
                    : left === 0
                      ? 'No changes left'
                      : changesLeft(left)
            }
            onClick={() => open('username')}
          />
          {studioOn ? (
            <Link className="dr-row dr-row--go" href="/dashboard/studio">
              <span className="dr-row__words">
                <b>Design</b>
                <small>Style, cover and blocks</small>
              </span>
              <NavIcon name="chev" />
            </Link>
          ) : (
            // The cover lives in Design my page; while that is off it has nowhere else.
            <SetRow
              title="Cover"
              now="The picture at the top of your page"
              onClick={() => setCover(true)}
            />
          )}
        </div>
        <div className="dr-panel dr-setlist">
          <Switch
            title="People can open my page"
            small={
              profile.suspended
                ? 'TipMe has paused your page, so it can’t go live for now.'
                : state.live
                  ? 'Your page is live.'
                  : 'It’s off. Nobody can see it or tip you.'
            }
            on={state.live}
            disabled={state.blocked || state.busy}
            onChange={async (on) => {
              if (await state.toggle())
                say(
                  on
                    ? 'Your page is live'
                    : 'Your page is off. Nobody can tip you until you turn it on.',
                );
            }}
          />
          <Problem text={state.error} />
        </div>
      </div>
      <Preview />
      {sheet === 'about' && <About say={say} onClose={close} />}
      {sheet === 'links' && <Links say={say} onClose={close} />}
      {sheet === 'amounts' && <Amounts say={say} onClose={close} />}
      {sheet === 'username' && <Username say={say} onClose={close} />}
      {sheet === 'photo' && (
        <SetSheet title="Your photo" onClose={close}>
          <ImagePicker
            kind="photo"
            hasImage={Boolean(profile.avatarPath)}
            tile={
              shown ? (
                <Face of={profile} size={104} />
              ) : (
                <PickerInitials name={profile.displayName} />
              )
            }
            limits="JPEG, PNG or WebP, up to 5 MB. TipMe removes hidden details, such as where it was taken."
            onSave={async (picture) => {
              const saved = await photo.save(picture);
              if (saved.ok) {
                say('Photo saved');
                close();
              }
              return saved;
            }}
            error={photo.error}
            disabled={photo.busy}
          />
        </SetSheet>
      )}
      {cover && (
        <SetSheet title="Cover" onClose={() => setCover(false)}>
          <CoverSettings
            onPreview={() => {}}
            phoneFrame={false}
            studioCoverWaiting={null}
          />
        </SetSheet>
      )}
    </div>
  );
}

/** What the page says now. Its style is Design my page's to show, so the real page is a tap away. */
function Preview() {
  const { profile } = useRecipient();
  const host = useSiteHost();
  const links = profile.socialsPublic
    ? shownLinks(editorFrom(profile).rows, profile.plan ?? 'free')
    : [];
  const amounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  return (
    <section className="dr-panel dr-setsee" aria-labelledby="dr-setsee">
      <h2 id="dr-setsee">What your page says</h2>
      <div className="dr-setsee__page">
        <div className="dr-setsee__cover" aria-hidden="true">
          {profile.cover && (
            <ProfileCover cover={profile.cover} sizes="440px" />
          )}
        </div>
        <Face of={profile} size={84} />
        <b>{profile.displayName}</b>
        {profile.role && <p className="dr-setsee__role">{profile.role}</p>}
        {profile.bioPublic && profile.bio && <p>{profile.bio}</p>}
        {links.length > 0 && (
          <ul className="dr-setsee__links">
            {links.map((link) => (
              <li key={link.url} data-big={link.featured || undefined}>
                {SOCIAL_PLATFORMS[link.platform].label}
              </li>
            ))}
          </ul>
        )}
        <ul className="dr-setsee__amounts" aria-label="Tip amounts">
          {amounts.presetsMinor.map((minor) => (
            <li key={minor} className="money">
              {naira(minor)}
            </li>
          ))}
        </ul>
      </div>
      <a
        className="dr-panel__link"
        href={`/@${profile.handle}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {host}/@{profile.handle}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </section>
  );
}

function About({ say, onClose }: Job) {
  const id = useId();
  const { profile } = useRecipient();
  const [form, setForm] = useState(() => aboutFrom(profile));
  const { live, errors, busy, set, save } = useAbout(form, setForm);
  const submit = async (event: FormEvent) => {
    if (busy) return event.preventDefault();
    if (await save(event)) {
      say('Saved');
      onClose();
    }
  };
  return (
    <SetSheet title="Name and bio" busy={busy} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <Elsewhere live={live} />
        <Field
          label="Name"
          maxLength={60}
          autoComplete="name"
          value={form.displayName}
          hint={`${form.displayName.length} of 60`}
          onChange={(e) => set('displayName')(e.target.value)}
          error={errors.displayName}
        />
        <Field
          label="What you do"
          maxLength={60}
          placeholder="Barista at Bean There"
          value={form.role}
          hint={`${form.role.length} of 60`}
          onChange={(e) => set('role')(e.target.value)}
          error={errors.role}
        />
        <label className="dr-field" htmlFor={`${id}-bio`}>
          Bio
        </label>
        <textarea
          id={`${id}-bio`}
          className="dr-input dr-input--long"
          maxLength={280}
          value={form.bio}
          aria-invalid={errors.bio ? true : undefined}
          aria-describedby={`${id}-count ${id}-bio-problem`}
          onChange={(e) => set('bio')(e.target.value)}
        />
        <p id={`${id}-count`} className="dr-hint">
          {form.bio.length} of 280
        </p>
        <Problem id={`${id}-bio-problem`} text={errors.bio} />
        <Switch
          title="Show my bio on my page"
          on={form.bioPublic}
          onChange={set('bioPublic')}
        />
        {profile.phone && (
          <Switch
            title="Show my phone number on my page"
            small={profile.phone}
            on={form.phonePublic}
            onChange={set('phonePublic')}
          />
        )}
        <Problem text={errors.form} />
        <Main busy={busy}>Save</Main>
      </form>
    </SetSheet>
  );
}

const PRO_LINKS = `Up to ${PRO_LINK_LIMIT} links, more sites, a big one and your own order come with Pro.`;

/** The page's links. Each change is saved as it is made; the server checks every one again. */
function Links({ say, onClose }: Job) {
  const { profile, setProfile } = useRecipient();
  const editor = editorFrom(profile);
  const { rows, hidden, plan, legacy, limit, sites } = editor;
  const pro = plan === 'pro';
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const over = rows.length > limit;

  /** True when saved. A list that is too long can only get shorter, one link at a time. */
  const save = async (
    next: LinkRow[],
    done: string,
    also: { show?: boolean; kept?: typeof hidden } = {},
  ) => {
    if (busy) return false;
    setBusy(true);
    setProblem('');
    const result = await saveLinks({
      legacy,
      plan,
      rows: next,
      show: also.show ?? profile.socialsPublic,
      kept: also.kept ?? hidden,
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      say(done);
      return true;
    }
    setProblem(
      result.code === 'SOCIAL_LINKS_PRO_REQUIRED'
        ? PRO_LINKS
        : result.code === 'SOCIAL_LINK_UNAVAILABLE'
          ? 'OnlyFans and Fansly links can’t be added right now.'
          : (result.fields?.length ?? 0) > 0
            ? 'Check that link, then try again.'
            : 'We couldn’t save that. Please try again.',
    );
    return false;
  };
  const refuse = (words: string) => {
    setProblem(words);
    field.current?.focus();
  };
  const add = async (event: FormEvent) => {
    event.preventDefault();
    const url = wholeLink(typed);
    const platform = detectPlatform(url);
    if (!platform)
      return refuse(
        socialLinkProblem('website', url) === 'link_page'
          ? 'Link pages and short links aren’t supported. Add each site on its own.'
          : 'Paste the full link from the app or site.',
      );
    const { label } = SOCIAL_PLATFORMS[platform];
    if (!sites.includes(platform))
      return refuse(
        legacy
          ? 'For a moment only Facebook, Instagram and X links can be saved.'
          : profile.adultLinks === false && isAdultPlatform(platform)
            ? 'OnlyFans and Fansly links can’t be added right now.'
            : platform === 'website'
              ? 'Your own website comes with Pro.'
              : `${label} links come with Pro.`,
      );
    const next = addRow(rows, platform, plan, url);
    const added = next.find((row) => !rows.includes(row));
    const wrong = added && rowProblems(next, plan)[added.id];
    if (wrong) return refuse(wrong);
    if (await save(next, `${label} added`)) setTyped('');
    field.current?.focus();
  };
  const label = (row: LinkRow) => SOCIAL_PLATFORMS[row.platform].label;
  return (
    <SetSheet title="Links" onClose={onClose}>
      <p className="dr-soft">
        Where else people can find you. {rows.length} of {limit}.
      </p>
      {over && (
        <p className="dr-slip">
          Your page shows up to {limit}. Remove {rows.length - limit} to change
          the others.
        </p>
      )}
      {rows.length > 0 && (
        <ol className="dr-setlinks" aria-label="Your links, in order">
          {rows.map((row, index) => (
            <li key={row.url}>
              <span>
                <b>{label(row)}</b>
                <small>{bareLink(row.url)}</small>
              </span>
              {pro && !over && (
                <>
                  <button
                    type="button"
                    className="dps-icon"
                    aria-label={`Make ${label(row)} the big one`}
                    aria-pressed={row.featured}
                    onClick={() =>
                      void save(
                        toggleFeatured(rows, index),
                        row.featured
                          ? `${label(row)} is no longer the big one`
                          : `${label(row)} is the big one`,
                      )
                    }
                  >
                    <Star on={row.featured} />
                  </button>
                  <button
                    type="button"
                    className="dps-icon"
                    aria-label={`Move ${label(row)} up`}
                    disabled={index === 0}
                    onClick={() =>
                      void save(
                        moveRow(rows, index, -1),
                        `${label(row)} moved up`,
                      )
                    }
                  >
                    <span className="dr-setmove" aria-hidden="true">
                      <NavIcon name="chev" />
                    </span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="dps-icon"
                aria-label={`Remove ${label(row)}`}
                onClick={() =>
                  void save(
                    rows.filter((_, i) => i !== index),
                    `${label(row)} removed`,
                  )
                }
              >
                <NavIcon name="x" />
              </button>
            </li>
          ))}
        </ol>
      )}
      {hidden.length > 0 && (
        <>
          <h3 className="dr-seth">Kept from Pro</h3>
          <p className="dr-soft">These come back with Pro.</p>
          <ul className="dr-setlinks">
            {hiddenStatus(profile.links ?? [], rows, hidden).map(({ link }) => (
              <li key={link.url}>
                <span>
                  <b>{SOCIAL_PLATFORMS[link.platform].label}</b>
                  <small>
                    {linkHandle(link) ?? bareLink(link.url)}. Not shown
                  </small>
                </span>
                <button
                  type="button"
                  className="dps-icon"
                  aria-label={`Remove ${SOCIAL_PLATFORMS[link.platform].label}`}
                  onClick={() =>
                    void save(
                      rows,
                      `${SOCIAL_PLATFORMS[link.platform].label} removed`,
                      { kept: hidden.filter((other) => other !== link) },
                    )
                  }
                >
                  <NavIcon name="x" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {rows.length < limit ? (
        <form onSubmit={(event) => void add(event)} noValidate>
          <Field
            label="Add a link"
            placeholder="instagram.com/yourname"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            inputRef={field}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setProblem('');
            }}
            hint={
              pro
                ? `Any of ${SOCIAL_PLATFORM_KEYS.length - 1} sites, or your own website.`
                : 'Instagram, TikTok, YouTube and more. Your own website comes with Pro.'
            }
            error={problem}
          />
          <Main busy={busy} disabled={!typed.trim()}>
            Add link
          </Main>
        </form>
      ) : (
        <>
          <Problem text={problem} />
          {!pro && (
            <Link className="dr-btn dr-btn--black dr-btn--full" href={PRO}>
              Add up to {PRO_LINK_LIMIT} with Pro
            </Link>
          )}
        </>
      )}
      <Switch
        title="Show my links on my page"
        on={profile.socialsPublic}
        disabled={over}
        onChange={(show) =>
          void save(rows, show ? 'Your links show' : 'Your links are hidden', {
            show,
          })
        }
      />
    </SetSheet>
  );
}

const Star = ({ on }: { on: boolean }) => (
  <svg
    className="dps-i"
    viewBox="0 0 24 24"
    aria-hidden="true"
    style={on ? { fill: 'currentColor' } : undefined}
  >
    <path d="M12 3.5l2.6 5.5 5.9.7-4.5 4 1.3 5.8L12 16.5l-5.3 3L8 13.700 3.500 9.700l5.900-.7z" />
  </svg>
);

function Amounts({ say, onClose }: Job) {
  const id = useId();
  const model = useTipAmounts();
  const { amounts, error, busy } = model;
  const least = formatNaira(CURRENT_FEE_POLICY.minTipMinor);
  if (!model.pro)
    return (
      <SetSheet title="Tip amounts" onClose={onClose}>
        <p className="dr-soft">
          Your page offers these. People can still type their own, from{' '}
          <Words of={naira(amounts.minMinor)} />.
        </p>
        <ul className="dr-setamounts">
          {amounts.presetsMinor.map((minor) => (
            <li key={minor} className="money">
              {naira(minor)}
            </li>
          ))}
        </ul>
        <p className="dr-soft">
          Choosing your own amounts, your smallest tip and where your page
          starts comes with Pro.
        </p>
        <Link className="dr-btn dr-btn--black dr-btn--full" href={PRO}>
          See Pro
        </Link>
      </SetSheet>
    );
  const submit = async (event: FormEvent) => {
    if (busy) return event.preventDefault();
    if (await model.save(event)) {
      say('Your page now shows these amounts');
      onClose();
    }
  };
  const start =
    model.start !== null && model.offered.includes(model.start)
      ? model.start
      : '';
  return (
    <SetSheet title="Tip amounts" busy={busy} onClose={onClose}>
      <p className="dr-soft">Up to four. People can still type their own.</p>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <Elsewhere live={model.live} />
        <div className="dr-setpair">
          {model.presets.map((value, index) => (
            <div key={index}>
              <Field
                label={`Amount ${index + 1}`}
                inputMode="numeric"
                autoComplete="off"
                value={value}
                onChange={(e) => model.typePreset(index, e.target.value)}
              />
            </div>
          ))}
        </div>
        <Problem text={error?.field === 'presets' ? error.text : ''} />
        <Field
          label="Smallest tip you accept"
          inputMode="numeric"
          autoComplete="off"
          value={model.minimum}
          onChange={(e) => model.typeMinimum(e.target.value)}
          hint={`Whole naira. The lowest you can set is ${least}.`}
          error={error?.field === 'minimum' ? error.text : ''}
        />
        <label className="dr-field" htmlFor={`${id}-start`}>
          Your page starts on
        </label>
        <select
          id={`${id}-start`}
          className="dr-input"
          value={start}
          onChange={(e) => model.chooseStart(e.target.value || null)}
        >
          <option value="" className="money">
            Closest to {formatNaira('200000')}
          </option>
          {model.offered.map((minor) => (
            <option key={minor} value={minor} className="money">
              {naira(minor)}
            </option>
          ))}
        </select>
        <Problem text={error?.field === 'start' ? error.text : ''} />
        <Main busy={busy}>Save tip amounts</Main>
      </form>
    </SetSheet>
  );
}

function Username({ say, onClose }: Job) {
  const id = useId();
  const host = useSiteHost();
  const model = useHandleChange(id);
  const { profile, left, takeBack, freeChange, special, busy, error } = model;
  const old = model.previous.length > 0 && (
    <p className="dr-fine">
      These lead to your page too:{' '}
      {model.previous.map((name) => `@${name}`).join(', ')}
    </p>
  );
  if (model.confirming)
    return (
      <SetSheet
        title={`Change to @${model.confirming}?`}
        busy={busy}
        onClose={onClose}
      >
        <p className="dr-soft">
          {takeBack
            ? `Links and QR codes with @${takeBack.handle} will stop working now.`
            : `Old links and printed QR codes keep working, and nobody else can take @${profile.handle}.`}
        </p>
        <dl className="dr-pairs">
          <div className="dr-pair">
            <dt>Your new link</dt>
            <dd>
              {host}/@{model.confirming}
            </dd>
          </div>
          {!special && left !== null && (
            <div className="dr-pair">
              <dt>Changes left after this</dt>
              <dd>{left - 1}</dd>
            </div>
          )}
        </dl>
        <Main
          type="button"
          busy={busy}
          onClick={async () => {
            const next = model.confirming;
            if (busy || !next || !(await model.save(next))) return;
            say(`Your page is now at ${host}/@${next}`);
            onClose();
          }}
        >
          Yes, change it
        </Main>
        <Quiet disabled={busy} onClick={model.closeConfirm}>
          Go back
        </Quiet>
      </SetSheet>
    );
  if (!special && profile.plan !== 'pro')
    return (
      <SetSheet title="Username" onClose={onClose}>
        <p className="dr-lead">@{profile.handle}</p>
        <Problem text={error} />
        <p className="dr-soft">
          You can change it with Pro. Old links and printed codes would keep
          working.
        </p>
        {old}
        <Link className="dr-btn dr-btn--black dr-btn--full" href={PRO}>
          See Pro
        </Link>
      </SetSheet>
    );
  if (!special && left === 0)
    return (
      <SetSheet title="Username" onClose={onClose}>
        <p className="dr-lead">@{profile.handle}</p>
        <p className="dr-soft">
          You’ve used all your changes. The TipMe team can change it for you.
        </p>
        {old}
        <a
          className="dr-btn dr-btn--black dr-btn--full"
          href="mailto:support@usetipme.xyz"
        >
          Ask TipMe
        </a>
      </SetSheet>
    );
  return (
    <SetSheet
      title={takeBack ? 'Choose a new username' : 'Change your username'}
      busy={busy}
      onClose={onClose}
    >
      <p className="dr-soft">
        {special
          ? 'This change is free. It won’t use up any of your changes.'
          : left === null
            ? 'Going back to an old one counts as a change too.'
            : `${changesLeft(left)[0]!.toUpperCase()}${changesLeft(left).slice(1)}. Going back to an old one counts too.`}
      </p>
      <form onSubmit={(event) => void model.review(event)} noValidate>
        <Field
          id={`${id}-handle`}
          label="Username"
          maxLength={31}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={model.handle}
          onChange={(e) => model.type(e.target.value)}
          hint="3 to 30 letters, numbers or underscores."
          error={error}
        />
        {!freeChange && old}
        <Main busy={busy} disabled={model.wanted === profile.handle}>
          Continue
        </Main>
      </form>
    </SetSheet>
  );
}
