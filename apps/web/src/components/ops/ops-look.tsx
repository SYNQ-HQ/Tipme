'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button, Card, Slip } from '@tipme/ui';
import { Banner } from '@/components/dashboard-poster';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Money } from '@/components/money';
import type { PosterSay } from '@/lib/ops-poster';
import { txTagClass } from '@/lib/ops-transactions-view';
import { useOpsPosterOn } from './ops-poster-frame';
import {
  GiantNaira,
  OpsCard,
  OpsTable,
  PosterHead,
  type OpsTableRow,
} from './ops-poster-parts';

// A page drawn once for all of the admin's looks (board batch 54): in the redesigned and poster
// frames these are their shared parts; in the plain one, its own headings, cards and tables.

/** The page itself. The plain frame has its own ground, so the frames' `dp` stays off it. */
export function LookPage({
  money = false,
  children,
}: {
  /** One person's or business's money, not the list. */
  money?: boolean;
  children: ReactNode;
}) {
  const own = `ops-tx${money ? ' ops-tx-money' : ''}`;
  return (
    <div className={useOpsPosterOn() ? `dp ops-now ${own}` : own}>
      {children}
    </div>
  );
}

/** A money page's head: its name, what the amount is, the amount, and a sentence. */
export function LookHead({
  title,
  hi,
  minor,
  say,
}: {
  title: string;
  hi: string;
  minor: string | null;
  say: string;
}) {
  const id = useId();
  const poster = useOpsPosterOn();
  const sentence: PosterSay = { text: say, highlight: '' };
  if (poster)
    return (
      <PosterHead
        title={title}
        chip={title}
        hi={hi}
        big={<GiantNaira minor={minor} label={hi} />}
        say={sentence}
        sticker={{ kind: 'coin', tilt: 10 }}
      />
    );
  return (
    <div className="ops-tx-head">
      <h1 id={id}>{title}</h1>
      <p>
        {hi} <strong>{minor === null ? '—' : <Money minor={minor} />}</strong>
      </p>
      <p className="tm-hint">{say}</p>
    </div>
  );
}

export function LookCard({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  if (useOpsPosterOn())
    return (
      <OpsCard title={title} right={right}>
        {children}
      </OpsCard>
    );
  return (
    <Card className="settings-section ops-tx-card">
      <section aria-labelledby={id}>
        <div className="ops-tx-cardhead">
          <h2 id={id}>{title}</h2>
          {right}
        </div>
        {children}
      </section>
    </Card>
  );
}

export function LookTable({
  label,
  head,
  rows,
}: {
  label: string;
  head: string[];
  rows: OpsTableRow[];
}) {
  if (useOpsPosterOn())
    return <OpsTable label={label} head={head} rows={rows} />;
  return (
    <div className="ops-table-wrap">
      <table className="ops-table ops-table--stack" aria-label={label}>
        <thead>
          <tr>
            {head.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) => (
                <td key={i} data-label={head[i]}>
                  {i === 0 && row.onOpen ? (
                    <button
                      type="button"
                      className="ops-tx-open"
                      aria-haspopup="dialog"
                      onClick={row.onOpen}
                    >
                      {cell}
                    </button>
                  ) : (
                    cell
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LookBanner({
  icon,
  title,
  children,
  action,
}: {
  icon: 'info' | 'lock';
  title: string;
  children: ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  if (useOpsPosterOn())
    return (
      <div className="ops-banners">
        <Banner icon={icon} title={title} action={action}>
          {children}
        </Banner>
      </div>
    );
  return (
    <Slip
      dense
      tone={icon === 'lock' ? 'neutral' : 'error'}
      title={title}
      actions={
        action && (
          <Button variant="secondary" onClick={action.onClick}>
            {action.label}
          </Button>
        )
      }
    >
      {children}
    </Slip>
  );
}

/** What opens over the page: the frames' own sheet, or a plain dialog. */
export function LookSheet({
  open,
  onClose,
  title,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  testId: string;
  children: ReactNode;
}) {
  if (useOpsPosterOn())
    return (
      <PosterSheet open={open} onClose={onClose} title={title} testId={testId}>
        <div className="ops-dps-page ops-tx-sheet">{children}</div>
      </PosterSheet>
    );
  return (
    <PlainSheet open={open} onClose={onClose} title={title} testId={testId}>
      {children}
    </PlainSheet>
  );
}

function PlainSheet({
  open,
  onClose,
  title,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  testId: string;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (open && !el?.open) el?.showModal();
    if (!open && el?.open) el.close();
    return () => el?.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="ops-tx-dialog"
      aria-labelledby={id}
      data-testid={testId}
      // Closed and opened again at once (React's own double run): still open, so nothing to say.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ops-tx-dialogbody">
        <div className="ops-tx-cardhead">
          <h2 id={id}>{title}</h2>
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function LookTag({ word }: { word: string }) {
  return <span className={txTagClass(word)}>{word}</span>;
}

/** One fact: its name, a line about it, and an amount, a tag or a button beside them. */
export function LookRow({
  label,
  children,
  right,
}: {
  label: string;
  children?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        {children && <small>{children}</small>}
      </div>
      {right}
    </div>
  );
}

/** A button's or link's class: 'main' leads, 'quiet' is beside it. */
export function useLookPill(): (rank: 'main' | 'quiet') => string {
  const poster = useOpsPosterOn();
  return (rank) =>
    poster
      ? `dp-pill ops-pill-sm ${rank === 'main' ? 'dp-pill-black' : 'ops-pill-chip'}`
      : `tm-button tm-button--${rank === 'main' ? 'continue' : 'secondary'}`;
}
