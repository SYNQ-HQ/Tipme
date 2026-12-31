'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { PRO_LINK_LIMIT, SOCIAL_PLATFORM_KEYS } from '@tipme/contracts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PRO } from '@/lib/dashboard-nav';
import type { LinkRow } from '@/lib/link-editor';
import { bareLink, wholeLink } from '@/lib/redesign-settings';
import {
  Field,
  Main,
  Problem,
  Quiet,
  SetSheet,
  Switch,
} from './settings-parts';
import { siteOf, useLinks } from './use-links';

/** The page's links, and one of them by itself: both in the same sheet. */
export function Links({
  say,
  onClose,
}: {
  say: (words: string) => void;
  onClose: () => void;
}) {
  const links = useLinks(say);
  const heading = useId();
  const [open, setOpen] = useState<string | null>(null);
  // Where focus goes when the list is back: that link's pen, or the title when the link is gone.
  const pen = useRef<string | null>(null);
  // Gone, or its address changed: back to the list.
  const row = links.rows.find((one) => one.url === open);
  const which = row?.url ?? null;
  const was = useRef(which);
  useEffect(() => {
    if (was.current === which) return;
    was.current = which;
    const back =
      which === null &&
      [...document.querySelectorAll<HTMLElement>('[data-link-pen]')].find(
        (one) => one.dataset.linkPen === pen.current,
      );
    if (back) return back.focus();
    const name = document.getElementById(heading);
    if (name) name.tabIndex = -1;
    name?.focus();
  }, [which, heading]);
  const back = (now: string | null) => {
    links.clear();
    pen.current = now;
    setOpen(null);
  };
  return (
    <SetSheet
      title={row ? siteOf(row) : 'Links'}
      labelledBy={heading}
      onBack={row && (() => back(row.url))}
      backTo="your links"
      onClose={onClose}
    >
      {row ? (
        <OneLink
          key={row.url}
          row={row}
          links={links}
          onSaving={(now) => {
            pen.current = now;
          }}
          onDone={back}
        />
      ) : (
        <List
          links={links}
          onOpen={(one) => {
            links.clear();
            setOpen(one.url);
          }}
        />
      )}
    </SetSheet>
  );
}

type Model = ReturnType<typeof useLinks>;

function List({
  links,
  onOpen,
}: {
  links: Model;
  onOpen: (row: LinkRow) => void;
}) {
  const { rows, limit, pro, over, busy, problem, kept } = links;
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (await links.add(typed)) setTyped('');
    field.current?.focus();
  };
  return (
    <>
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
                <b>{siteOf(row)}</b>
                <small>{bareLink(row.url)}</small>
              </span>
              {pro && !over && (
                <>
                  <button
                    type="button"
                    className="dps-icon"
                    aria-label={`Make ${siteOf(row)} the big one`}
                    aria-pressed={row.featured}
                    onClick={() => void links.feature(row)}
                  >
                    <Star on={row.featured} />
                  </button>
                  <button
                    type="button"
                    className="dps-icon"
                    aria-label={`Move ${siteOf(row)} up`}
                    disabled={index === 0}
                    onClick={() => void links.move(row, -1)}
                  >
                    <Turned>
                      <NavIcon name="chev" />
                    </Turned>
                  </button>
                </>
              )}
              {over ? (
                <button
                  type="button"
                  className="dps-icon"
                  aria-label={`Remove ${siteOf(row)}`}
                  onClick={() => void links.remove(row)}
                >
                  <NavIcon name="x" />
                </button>
              ) : (
                <button
                  type="button"
                  className="dps-icon"
                  aria-label={`Change ${siteOf(row)}`}
                  data-link-pen={row.url}
                  onClick={() => onOpen(row)}
                >
                  <NavIcon name="pen" />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {kept.length > 0 && (
        <>
          <h3 className="dr-seth">Kept from Pro</h3>
          <p className="dr-soft">These come back with Pro.</p>
          <ul className="dr-setlinks">
            {kept.map(({ link, name, remove }) => (
              <li key={link.url}>
                <span>
                  <b>{siteOf(link)}</b>
                  <small>{name}. Not shown</small>
                </span>
                <button
                  type="button"
                  className="dps-icon"
                  aria-label={`Remove ${siteOf(link)}`}
                  onClick={() => void remove()}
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
            {...ADDRESS}
            inputRef={field}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              links.clear();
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
        on={links.show}
        disabled={over}
        onChange={(show) => void links.setShow(show)}
      />
    </>
  );
}

const ADDRESS = {
  placeholder: 'instagram.com/yourname',
  inputMode: 'url',
  autoCapitalize: 'none',
  autoComplete: 'off',
  spellCheck: false,
  maxLength: 200,
} as const;

/** One link: its address can be put right, or the link taken away. */
function OneLink({
  row,
  links,
  onSaving,
  onDone,
}: {
  row: LinkRow;
  links: Model;
  /** The address it will have once saved, or null when it goes. */
  onSaving: (now: string | null) => void;
  /** Back to the list, with that same address. */
  onDone: (now: string | null) => void;
}) {
  const [typed, setTyped] = useState(() => bareLink(row.url));
  const field = useRef<HTMLInputElement>(null);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (typed.trim() === bareLink(row.url)) return onDone(row.url);
    const now = wholeLink(typed);
    onSaving(now);
    if (await links.change(row, typed)) onDone(now);
    else field.current?.focus();
  };
  const remove = async () => {
    onSaving(null);
    if (await links.remove(row)) onDone(null);
  };
  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <Field
        label="Address"
        {...ADDRESS}
        inputRef={field}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          links.clear();
        }}
        error={links.problem}
      />
      <Main busy={links.busy} disabled={!typed.trim()}>
        Save
      </Main>
      <Quiet onClick={() => void remove()}>Remove link</Quiet>
    </form>
  );
}

const Turned = ({ children }: { children: ReactNode }) => (
  <span className="dr-setmove" aria-hidden="true">
    {children}
  </span>
);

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
