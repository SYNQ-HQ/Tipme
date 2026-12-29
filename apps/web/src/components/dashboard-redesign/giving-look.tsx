'use client';
import { useId } from 'react';
import {
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  accentValues,
} from '@tipme/contracts';
import type { SectionProps } from '@/app/dashboard/giving/giving-shell';
import { LookPreview } from '@/app/dashboard/giving/sections/look';
import {
  ACCENTS,
  useGivingLook,
} from '@/app/dashboard/giving/sections/use-giving-look';
import { RadioGroup } from '@/app/dashboard/studio/segmented';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { moodLine } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { Problem } from './settings-parts';
import { ProTag } from './studio-look';

/**
 * The look of the giving page, inside Details (batch 10, approved 27 Dec 2026): the styles and
 * colours, with the page beside them changing at each tap. The stored look, the reads behind the
 * page and the save are today's (use-giving-look.ts). On Free any style can be looked at; only
 * Classic is theirs.
 */
export function GivingLook({
  organisation,
  onChange,
  say,
  shown,
}: SectionProps & {
  say: (words: string) => void;
  /** On the screen: what the preview draws is read again, as other parts may have changed it. */
  shown: boolean;
}) {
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
  } = useGivingLook({ organisation, onChange }, shown);
  const online = useOnline();
  const own = useId();
  const locked = !pro && choice.style !== 'classic';
  const off = unchanged || !online;
  const submit = async () => {
    if (!off && !busy && (await save())) say('Saved. Your page shows it now');
  };
  return (
    <div className="dr-lookpage">
      <section className="dr-panel">
        <h2 id={`${id}-style`}>Style</h2>
        <p className="dr-soft">{moodLine(choice.style)}</p>
        <RadioGroup
          labelledBy={`${id}-style`}
          items={STUDIO_STYLE_IDS.map((style) => ({
            value: style,
            key: style,
          }))}
          value={choice.style}
          onChange={(style) => setChoice((was) => ({ ...was, style }))}
          className="dr-stu__tiles"
          itemClassName="dr-stu__tile"
          render={({ value: style }) => (
            <>
              <i
                className="dr-stu__mini"
                data-style={style}
                style={{
                  ['--c' as string]: accentValues(style, choice.accent, 'light')
                    .fill,
                }}
              >
                <u />
                <s />
                <b />
              </i>
              {STUDIO_STYLES[style].name}
              {!pro && style !== 'classic' && (
                <>
                  {' '}
                  <ProTag />
                </>
              )}
            </>
          )}
        />
        {pro ? (
          <>
            <h3 id={`${own}-colour`} className="dr-seth">
              Colour
            </h3>
            <RadioGroup
              labelledBy={`${own}-colour`}
              items={[null, ...ACCENTS].map((accent) => ({
                value: accent,
                key: accent ?? 'own',
                label: accent ? STUDIO_ACCENTS[accent].name : 'The style’s own',
              }))}
              value={choice.accent}
              onChange={(accent) => setChoice((was) => ({ ...was, accent }))}
              className="dr-stu__colours"
              itemClassName="dr-stu__colour"
              render={({ value: accent }, checked) => (
                <span
                  className="dr-stu__dot"
                  data-own={accent ? undefined : ''}
                  style={
                    accent
                      ? {
                          background: STUDIO_ACCENTS[accent].light.fill,
                          // The tick in the colour's own label ink (Amber's is dark).
                          color: STUDIO_ACCENTS[accent].light.label,
                        }
                      : undefined
                  }
                >
                  {checked && <NavIcon name="check" />}
                </span>
              )}
            />
          </>
        ) : (
          <p className="dr-hint">Colours come with Giving Pro.</p>
        )}
        <div role="status">
          {locked && (
            <div className="dr-slip">
              <b>{STUDIO_STYLES[choice.style].name} comes with Giving Pro.</b>{' '}
              You can look, but it won’t be saved.
              {organisation.role === 'owner' && (
                <div className="dr-setacts">
                  <a
                    className="dr-btn dr-btn--black dr-btn--small"
                    href="#plan"
                  >
                    See Giving Pro
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
        <Problem
          text={
            line.tone === 'error' && line.text
              ? `We couldn’t save it. ${whyNot(line.text)}`
              : ''
          }
        />
        {!locked && (
          <button
            type="button"
            className="dr-btn dr-btn--purple"
            aria-busy={busy}
            aria-disabled={off}
            onClick={() => void submit()}
          >
            Save look
          </button>
        )}
      </section>
      <div className="dr-lookpage__see">
        <LookPreview
          organisation={organisation}
          categories={categories}
          branches={branches}
          look={choice}
          asOpen
          caption={
            organisation.status === 'pending'
              ? 'People see it once TipMe verifies you.'
              : 'The top of your page, as people see it.'
          }
        />
      </div>
    </div>
  );
}
