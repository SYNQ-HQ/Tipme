'use client';
import { useRef, useState } from 'react';
import type { OpsMailProviderCard } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { opsTagClass, providerRow, providersHead } from '@/lib/ops-poster';
import {
  ACTIVATE_FIRST,
  Failover,
  Overrides,
  PaymentProviders,
  ProviderStatus,
  SendTest,
  Suppressions,
  useMailProviders,
  useMakeActive,
} from './mail-providers';

// The admin Providers in the poster style (plan 2026-12-14-ops-poster-platform; reference/admin.html
// OT.providers). Presentation only: the read and its live updates, tests, making a provider active,
// failover, pinned accounts, blocked addresses and payment providers are today's
// (mail-providers.tsx), for today's permissions. Staff-only: providers show by today's labels.

const HI = 'Email is going out through';

export function PosterProviders() {
  const access = useOpsAccess();
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { data, failed, reload } = useMailProviders();
  const [opened, setOpened] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const canManage = can(access, 'providers.manage');
  const head = data ? providersHead(data) : null;
  const openedCard = data?.providers.find((card) => card.name === opened);

  return (
    <div ref={root} className="dp ops-now ops-platform-poster">
      <PosterHead
        title="Providers"
        chip="Providers"
        hi={HI}
        big={
          <div
            className="ops-word ops-word-long dp-rl"
            data-testid="providers-live"
          >
            {head?.word ?? '—'}
          </div>
        }
        say={
          head?.say ?? {
            text: 'A provider must pass a test before it can become active.',
            highlight: 'pass a test',
          }
        }
        sticker={{ kind: 'bell', tilt: 12 }}
      />
      {stamp}
      <Tape
        items={(data?.providers ?? []).map((card) => ({
          id: card.name,
          content: card.label,
        }))}
        tone="black"
        angle={-2.2}
      />
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load providers">
            Please refresh the page.
          </Banner>
        </div>
      )}
      {!data && !failed && (
        <p className="ops-mute" role="status">
          Loading the providers
        </p>
      )}
      {outcome && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      {data && (
        <OpsCard
          title="Email providers"
          right={
            data.changedAt ? (
              <span className="ops-mute">
                Last switched {when(data.changedAt)}
              </span>
            ) : undefined
          }
        >
          <p className="ops-hint ops-card-hint">
            Staff send a test email and open its link, which proves mail really
            arrives.
            {data.changedAt && data.reason
              ? ` Last switched: ${data.reason}`
              : ''}
          </p>
          <OpsTable
            label="Email providers"
            head={['Provider', 'State', 'Last test', 'Sent, 24 h']}
            rows={data.providers.map((card) => {
              const row = providerRow(card);
              return {
                key: card.name,
                cells: [
                  row.provider,
                  <span key="s" className={opsTagClass(row.state)}>
                    {row.state}
                  </span>,
                  row.lastTest,
                  row.sent,
                ],
                onOpen: () => setOpened(card.name),
                openLabel: `${row.provider}. Open`,
              };
            })}
          />
        </OpsCard>
      )}
      {(data || canManage) && (
        <div className="ops-dps-page ops-today">
          {data && (
            <>
              <Failover data={data} canManage={canManage} onChange={reload} />
              <Overrides data={data} canManage={canManage} onChange={reload} />
              {can(access, 'private.view') && (
                <Suppressions canManage={canManage} />
              )}
            </>
          )}
          {canManage && <PaymentProviders />}
        </div>
      )}
      <PosterSheet
        open={openedCard !== undefined}
        onClose={() => setOpened(null)}
        title={openedCard?.label ?? 'Provider'}
        testId="provider-sheet"
      >
        {openedCard && (
          <ProviderSheet
            key={openedCard.name}
            card={openedCard}
            canManage={canManage}
            onChange={reload}
            onOutcome={(next) => {
              setOpened(null);
              setOutcome(next);
              if (next.kind === 'waiting') fire('SENT FOR APPROVAL');
            }}
          />
        )}
      </PosterSheet>
    </div>
  );
}

/**
 * One provider in its sheet: today's status, failover's view, the last 24 hours and its test; Send
 * test; and "Hold to make active" (0.9 s, or Enter) → today's Why → today's request.
 */
function ProviderSheet({
  card,
  canManage,
  onChange,
  onOutcome,
}: {
  card: OpsMailProviderCard;
  canManage: boolean;
  onChange: () => void;
  onOutcome: (outcome: ActionOutcomeState) => void;
}) {
  const { activate } = useMakeActive(card, onChange);
  const [asking, setAsking] = useState(false);
  // As today's card: the confirm exists only while this provider can be made active. A re-read
  // that made it active (a lost answer that went through) or took that away closes it.
  const canAsk = !card.active && card.canActivate;
  if (asking && !canAsk) setAsking(false);
  return (
    <div className="ops-dps-page" data-testid={`provider-${card.name}`}>
      <ProviderStatus card={card} canManage={canManage} onChange={onChange} />
      {canManage && !asking && (
        <div className="ops-acts">
          <SendTest card={card} onChange={onChange} />
          {canAsk && (
            <HoldPill
              label="Hold to make active"
              name={`Hold to make ${card.label} active`}
              onDone={() => setAsking(true)}
            />
          )}
        </div>
      )}
      {canManage && !card.active && !card.canActivate && (
        <p className="ops-hint">{ACTIVATE_FIRST}</p>
      )}
      {canManage && asking && canAsk && (
        <div className="ops-confirm">
          <p>Are you sure? {card.label} becomes the active provider.</p>
          <ReasonAction
            startOpen
            open="Make active"
            field="Why are you switching?"
            submit="Switch provider"
            variant="primary"
            onCancel={() => setAsking(false)}
            onSubmit={(reason) => activate(reason, onOutcome)}
          />
        </div>
      )}
    </div>
  );
}
