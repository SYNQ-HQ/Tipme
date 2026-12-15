'use client';
import { useState } from 'react';
import type { OpsSplitAccount } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import { Money } from '@/components/money';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import {
  SplitCheck,
  splitOwnerKey,
  useSplitAccounts,
  useSplitRead,
} from '@/components/ops/split-accounts';
import { PROVIDER_ROLE_LABELS, SPLIT_OUTCOME_LABELS } from '@/lib/ops-client';
import { listCount, partnerLetters, splitRow } from '@/lib/ops-poster';

// The admin Split accounts in the poster style (plan 2026-12-14-ops-poster-money; reference/admin.html
// OT.split). Presentation only: the list, Show more and "Read balances now" are today's
// (split-accounts.tsx). Payment providers are never named here: "Partner A", "Partner B".

const HI = 'Held in more than one place:';

export function PosterSplit() {
  const { items, cursor, failed, load, more } = useSplitAccounts();
  const [opened, setOpened] = useState<OpsSplitAccount | null>(null);
  // A letter once given never changes (Show more, a read again): new providers take the next.
  const [given, setGiven] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const letters = partnerLetters(items ?? [], given);
  if (letters !== given) setGiven(letters);

  return (
    <div className="dp ops-now ops-money-poster">
      <PosterHead
        title="Split accounts"
        chip="Split accounts"
        hi={HI}
        big={
          <GiantCount
            value={listCount(items ? items.length : null, Boolean(cursor))}
            label={HI}
          />
        }
        say={{
          text: 'People and businesses whose money sits with more than one payment partner.',
          highlight: 'more than one payment partner',
        }}
        sticker={{ kind: 'coin', tilt: 12, symbol: '₦' }}
      />
      <Tape
        items={(items ?? []).map((item) => ({
          id: splitOwnerKey(item),
          content: splitRow(item, letters).who,
        }))}
        tone="black"
        angle={-2.2}
      />
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load split accounts">
            Your role may not include them, or the connection failed.{' '}
            <button
              type="button"
              className="ops-link"
              onClick={() => void load()}
            >
              Try again
            </button>
          </Banner>
        </div>
      )}
      {!items && !failed && (
        <p className="ops-mute" role="status">
          Loading split accounts
        </p>
      )}
      {items && (
        <OpsCard
          title="Every split account"
          right={<span className="ops-mute">{items.length} showing</span>}
        >
          <p className="ops-hint ops-card-hint">
            Withdrawals are always capped by the ledger. Each partner’s figures
            are read once a day; open an account to read them now.
          </p>
          {items.length === 0 ? (
            <p className="ops-mute">
              Everyone’s money is with one payment partner.
            </p>
          ) : (
            <OpsTable
              label="Split accounts"
              head={['Who', 'Ledger', ...letters.values(), 'Last check']}
              rows={items.map((item) => {
                const row = splitRow(item, letters);
                return {
                  key: splitOwnerKey(item),
                  cells: [
                    row.business ? `${row.who} (business)` : row.who,
                    <Money key="l" minor={row.ledgerMinor} />,
                    ...row.queued.map((minor, i) =>
                      minor === null ? (
                        '—'
                      ) : (
                        <Money key={`q${i}`} minor={minor} />
                      ),
                    ),
                    item.lastCheck
                      ? (SPLIT_OUTCOME_LABELS[item.lastCheck.outcome] ??
                        item.lastCheck.outcome)
                      : 'Not checked yet',
                  ],
                  onOpen: () => setOpened(item),
                  openLabel: `${row.who}. Open`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      {cursor && (
        <div className="ops-pager">
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            onClick={() => void more()}
          >
            Show more
          </button>
        </div>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? splitRow(opened, letters).who : 'Split account'}
        testId="split-sheet"
      >
        {opened && (
          <SplitFacts
            key={splitOwnerKey(opened)}
            item={opened}
            letters={letters}
          />
        )}
      </PosterSheet>
    </div>
  );
}

/** One owner in its sheet: the ledger, each partner's queue, the last check and a read now. */
function SplitFacts({
  item,
  letters,
}: {
  item: OpsSplitAccount;
  letters: ReadonlyMap<string, string>;
}) {
  const { reading, read, now } = useSplitRead(item);
  const row = splitRow(item, letters);
  return (
    <div className="ops-dps-page" data-testid="split-account">
      {row.business && (
        <p>
          <span className="ops-tag ops-plain">Business</span>
        </p>
      )}
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Ledger available</b>
        </div>
        <b>
          <Money minor={item.ledgerMinor} />
        </b>
      </div>
      {item.providers.map((provider) => (
        <div key={provider.provider} className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>
              {letters.get(provider.provider) ?? 'A payment partner'} ·{' '}
              {PROVIDER_ROLE_LABELS[provider.role] ?? provider.role}
            </b>
            <small>
              Queued <Money minor={provider.queuedMinor} />
              {now && (
                <>
                  {' · holds '}
                  {now.get(provider.provider) == null ? (
                    'couldn’t be read'
                  ) : (
                    <Money minor={now.get(provider.provider)!} />
                  )}
                  {' now'}
                </>
              )}
            </small>
          </div>
        </div>
      ))}
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Last check</b>
          <small>
            <SplitCheck item={item} />
          </small>
        </div>
      </div>
      <div className="ops-acts">
        <button
          type="button"
          className="dp-pill ops-pill-chip ops-pill-sm"
          disabled={reading === 'busy'}
          onClick={() => void read()}
        >
          {reading === 'busy' ? 'Reading…' : 'Read balances now'}
        </button>
      </div>
      {reading === 'failed' && (
        <p role="alert" className="ops-error">
          <strong>Couldn’t read the balances.</strong> Please try again in a
          minute.
        </p>
      )}
    </div>
  );
}
