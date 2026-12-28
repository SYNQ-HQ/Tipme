'use client';
import type { ReactNode } from 'react';
import type { useQr } from '@/app/dashboard/qr/use-qr';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { styleLabel } from '@/lib/poster-qr';
import { artSrc } from '@/lib/qr-art-client';
import { groupDesigns } from '@/lib/qr-groups';
import {
  CARD_COLOURS,
  CODE_COLOURS,
  type CardColour,
  type CodeColour,
} from '@/lib/qr-look';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { frameCss, QR_STYLES } from '@/lib/qr-render';

type Model = ReturnType<typeof useQr>;

/** Choosing: which link, which design, and its colours. Everything saves as it is tapped. */
export function QrOptions({
  model,
  cardColour,
  dark,
}: {
  model: Model;
  /** The colour the card has now, picked or not. */
  cardColour: CardColour;
  /** The dark look with no colour picked: say why the card is black. */
  dark: boolean;
}) {
  const { id, design, previewing, codeColour } = model;
  const pro = design !== null;
  return (
    <section className="dr-panel" aria-label="Choose your code">
      <label className="dr-field dr-field--first" htmlFor={`${id}-which`}>
        Which link?
      </label>
      <select
        id={`${id}-which`}
        className="dr-input"
        value={model.target}
        disabled={model.finding}
        aria-describedby={`${id}-which-hint`}
        onChange={(event) => model.setTarget(event.target.value)}
      >
        {model.targets.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
      <p id={`${id}-which-hint`} className="dr-hint">
        {model.target
          ? 'Tips from this code count under this campaign.'
          : 'Use a campaign to see which place brings in tips.'}
      </p>
      {model.notFound && (
        <p className="dr-slip" role="status">
          We couldn’t find that campaign, so this code opens your page.
        </p>
      )}
      {model.designsFailed && (
        <p className="dr-slip" role="status">
          The Pro designs couldn’t be loaded, so only the free styles are
          listed.{' '}
          <button
            type="button"
            className="dr-textbtn"
            onClick={model.reloadDesigns}
          >
            Try again
          </button>
        </p>
      )}
      <Styles model={model} />
      {design?.kind === 'photo' ? (
        <p className="dr-hint">
          The photo mosaic keeps your photo’s own colours.
        </p>
      ) : (
        !previewing && (
          <>
            <h3>Code colour</h3>
            <Colours<CodeColour>
              name="Code colour"
              options={CODE_COLOURS.map((c) => ({
                id: c.id,
                label: c.label,
                dot: `linear-gradient(90deg, ${c.body} 50%, ${c.eye} 50%)`,
              }))}
              // A design keeps its own colours until one is picked; a free style starts as classic.
              chosen={codeColour ?? (pro ? null : 'classic')}
              onChoose={(colour) => void model.chooseCodeColour(colour)}
            />
            {pro && codeColour && (
              <button
                type="button"
                className="dr-panel__link dr-plain"
                onClick={() => void model.chooseCodeColour(null)}
              >
                Use the design’s own colours
              </button>
            )}
          </>
        )
      )}
      {!previewing && (
        <>
          <h3>Card colour</h3>
          <Colours<CardColour>
            name="Card colour"
            options={CARD_COLOURS.map((c) => ({
              id: c.id,
              label: c.label.replace(/ card$/, ''),
              dot: c.card,
            }))}
            chosen={cardColour}
            onChoose={(colour) => void model.chooseCardColour(colour)}
          />
          {dark && (
            <p className="dr-hint">
              Black to match your dark dashboard, until you pick one. Paper
              stays white.
            </p>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={model.lettered}
            className="dr-switch dr-qrletters"
            onClick={() => void model.setLettering(!model.lettered)}
          >
            <span>Show “Scan to tip” and my username</span>
            <i />
          </button>
        </>
      )}
    </section>
  );
}

function Styles({ model }: { model: Model }) {
  const {
    id,
    listed,
    waiting,
    brokenThumbs,
    setBrokenThumbs,
    viewing,
    pick,
    pro,
  } = model;
  return (
    <>
      <Group name="Free styles">
        {QR_STYLES.map((option) => (
          <Tile
            key={option.id}
            id={`${id}-${option.id}`}
            name={option.name}
            pressed={viewing === option.id}
            onPick={() => pick(option.id)}
          >
            <i
              className="dr-qrtile__free"
              style={{ background: frameCss(option.frame) }}
              dangerouslySetInnerHTML={{
                __html: paperCodeSvg('tipme', paperCode(option.id, null)),
              }}
            />
          </Tile>
        ))}
      </Group>
      {groupDesigns(listed).map((group) => (
        <Group key={group.id} name={group.legend} pro={!pro}>
          {group.items.map((option) => (
            <Tile
              key={option.id}
              id={`${id}-${option.id}`}
              name={option.name}
              locked={option.locked}
              waiting={waiting}
              pressed={viewing === option.id}
              onPick={() => pick(option.id)}
            >
              <i>
                {waiting ? null : brokenThumbs.has(option.id) ? (
                  // No picture of it (the photo mosaic before there is a photo): a plain code.
                  <span
                    className="dr-qrtile__free dr-qrtile__none"
                    dangerouslySetInnerHTML={{
                      __html: paperCodeSvg(
                        'tipme',
                        paperCode('clean', 'black'),
                      ),
                    }}
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                  <img
                    src={artSrc(option.thumb)}
                    alt=""
                    loading="lazy"
                    onError={() =>
                      setBrokenThumbs((now) => new Set(now).add(option.id))
                    }
                  />
                )}
                {option.locked && (
                  <em>
                    <NavIcon name="lock" />
                  </em>
                )}
              </i>
            </Tile>
          ))}
        </Group>
      ))}
    </>
  );
}

function Group({
  name,
  pro = false,
  children,
}: {
  name: string;
  /** These need Pro, and the page is on Free. */
  pro?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <h3>
        {name}
        {pro && <span className="dr-tag dr-tag--pro">Pro</span>}
      </h3>
      <div className="dr-qrtiles" role="group" aria-label={name}>
        {children}
      </div>
    </>
  );
}

function Tile({
  id,
  name,
  locked = false,
  waiting = false,
  pressed,
  onPick,
  children,
}: {
  id: string;
  name: string;
  locked?: boolean;
  /** Its picture is on its way: the tile keeps its place, and can't be picked yet. */
  waiting?: boolean;
  pressed: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      id={id}
      type="button"
      aria-pressed={pressed}
      aria-label={styleLabel(name, locked)}
      disabled={waiting}
      onClick={onPick}
    >
      {children}
      <span>{name}</span>
    </button>
  );
}

function Colours<Id extends string>({
  name,
  options,
  chosen,
  onChoose,
}: {
  name: string;
  options: readonly { id: Id; label: string; dot: string }[];
  chosen: Id | null;
  onChoose: (id: Id) => void;
}) {
  return (
    <div className="dr-seg" role="group" aria-label={name}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={chosen === option.id}
          onClick={() => onChoose(option.id)}
        >
          <i style={{ background: option.dot }} />
          {option.label}
        </button>
      ))}
    </div>
  );
}
