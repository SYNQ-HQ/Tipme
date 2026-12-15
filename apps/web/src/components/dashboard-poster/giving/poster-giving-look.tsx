'use client';
import {
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type StudioCuratedAccentId,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import { LookPreview } from '@/app/dashboard/giving/sections/look';
import {
  ACCENTS,
  useGivingLook,
} from '@/app/dashboard/giving/sections/use-giving-look';
import { verificationWait } from '@/lib/giving/get-ready';
import { lookSay, styleLocked } from '@/lib/poster-giving-look';

// The poster Look (the Giving board's G20, 15 Dec 2026), the body of its row under the Giving home's
// "Set up.", a quiet L2 tool on the base scene: the styles as cards, the accent, Save look, and the
// live preview of the giving page in a phone frame, as in Page Studio. Presentation only: the
// stored look, the plan lock (Classic only on Free; the API refuses the rest), the preview's reads
// and the save are today's (useGivingLook, LookPreview). Styles: .dpglook.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.look;

export function PosterLook({ organisation, onChange }: SectionHandles) {
  const {
    id,
    pro,
    choice,
    setChoice,
    categories,
    branches,
    line,
    busy,
    save,
    unchanged,
  } = useGivingLook({ organisation, onChange });
  const say = lookSay(WORDS.lead);
  // The owner of a pending organisation gets the way to where they stand (today's WaitsLine).
  const wait =
    organisation.status === 'pending' ? verificationWait(organisation) : null;

  return (
    <div className="dpglook" data-testid="giving-poster-look">
      <p className="dpglook-say">
        {say.before}
        {say.em && <em>{say.em}</em>}
        {say.after}
      </p>
      {!pro && (
        <p className="dpglook-status" id={`${id}-pro`}>
          {WORDS.proOnly}
        </p>
      )}
      {organisation.status === 'pending' && (
        <p className="dpglook-status" data-testid="giving-waits">
          {WORDS.waits(organisation.name)}
          {wait && (
            <>
              {' '}
              <a className="dpglook-link" href={wait.href}>
                {wait.label}
              </a>
            </>
          )}
        </p>
      )}
      <div className="dpglook-grid">
        <div className="dpglook-card">
          <fieldset className="dpglook-fs">
            <legend>{WORDS.style}</legend>
            <div className="dpglook-styles">
              {STUDIO_STYLE_IDS.map((style) => {
                const locked = styleLocked(pro, style);
                return (
                  <label
                    key={style}
                    className={`dpglook-style${choice.style === style ? ' dpglook-on' : ''}${locked ? ' dpglook-lock' : ''}`}
                  >
                    <span className="dpglook-name">
                      <input
                        type="radio"
                        name={`${id}-style`}
                        value={style}
                        checked={choice.style === style}
                        disabled={locked}
                        aria-describedby={locked ? `${id}-pro` : undefined}
                        onChange={() => setChoice((c) => ({ ...c, style }))}
                      />
                      {STUDIO_STYLES[style].name}
                    </span>
                    <small>
                      {locked ? WORDS.pro : STUDIO_STYLES[style].mood}
                    </small>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="dpgt-field dpglook-accent">
            <label htmlFor={`${id}-accent`}>{WORDS.accent}</label>
            {/* On Free the accent is shown locked (board G20), never sent: the save is today's. */}
            <select
              id={`${id}-accent`}
              className="dpgt-inp"
              value={pro ? (choice.accent ?? '') : ''}
              disabled={!pro}
              aria-describedby={pro ? undefined : `${id}-pro`}
              onChange={(event) =>
                setChoice((c) => ({
                  ...c,
                  accent: (event.target.value ||
                    null) as StudioCuratedAccentId | null,
                }))
              }
            >
              <option value="">{WORDS.accentDefault}</option>
              {ACCENTS.map((accent) => (
                <option key={accent} value={accent}>
                  {STUDIO_ACCENTS[accent].name}
                </option>
              ))}
            </select>
          </div>
          <div className="dpglook-btns">
            <button
              type="button"
              className="dp-pill dpglook-ghost"
              disabled={busy || unchanged}
              onClick={() => void save()}
            >
              {busy ? COPY.saving : WORDS.save}
            </button>
            <p
              className={`dpglook-line${line.tone === 'error' ? ' dpglook-bad' : ' dpglook-ok'}`}
              role={line.tone === 'error' ? 'alert' : 'status'}
            >
              {line.text}
            </p>
          </div>
        </div>
        <div className="dpglook-prev">
          <LookPreview
            organisation={organisation}
            categories={categories}
            branches={branches}
            look={choice}
          />
        </div>
      </div>
    </div>
  );
}
