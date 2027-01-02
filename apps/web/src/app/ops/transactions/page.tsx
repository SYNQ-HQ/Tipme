'use client';
import { useState } from 'react';
import type { OpsTransactionRow } from '@tipme/contracts';
import { Money } from '@/components/money';
import {
  LookBanner,
  LookCard,
  LookHead,
  LookTable,
} from '@/components/ops/ops-look';
import { OpsPager } from '@/components/ops/ops-pager';
import {
  TransactionSheet,
  type OpenTransaction,
} from '@/components/ops/transaction-sheet';
import { TransactionStatus } from '@/components/ops/transaction-status';
import { useTransactionsList } from '@/components/ops/use-transactions-list';
import {
  formatCount,
  pageAfterPerPage,
  showingWords,
} from '@/lib/ops-people-view';
import {
  dayWords,
  emptyWords,
  headWords,
  loadingWords,
  rowWords,
  timeWords,
  TX_FILTERS,
  TX_KINDS,
  TX_TABS,
} from '@/lib/ops-transactions-view';

const COLUMNS: Record<OpsTransactionRow['kind'], string[]> = {
  tips: ['To', 'Amount', 'Status', 'Paid with', 'When'],
  withdrawals: ['For', 'Amount', 'Status', 'Bank', 'Asked'],
  refunds: ['From', 'What', 'Goes back', 'Status', 'Asked'],
  pro: ['Who', 'Plan', 'Amount', 'Status', 'Paid with', 'Ends'],
};

function cellsOf(row: OpsTransactionRow, now: number) {
  const words = rowWords(row);
  const who = (
    <span key="who" className="ops-who">
      <span className="dp-av" aria-hidden="true">
        {Array.from(row.party.name)[0]?.toUpperCase()}
      </span>
      {/* Spans: a button holds phrasing content only. */}
      <span className="ops-tx-name">
        {row.party.name}
        <small>{words.who}</small>
      </span>
    </span>
  );
  const amount = <Money key="amount" minor={row.amountMinor} />;
  const status = <TransactionStatus key="status" row={row} />;
  const at = timeWords(row.at, now);
  switch (row.kind) {
    case 'tips':
    case 'withdrawals':
      return [who, amount, status, words.with, at];
    case 'refunds':
      return [
        who,
        row.what === 'tip' ? 'Tip' : 'Pro month',
        amount,
        status,
        at,
      ];
    case 'pro':
      return [
        who,
        words.plan,
        amount,
        status,
        words.with,
        row.endsAt ? dayWords(row.endsAt) : '—',
      ];
  }
}

/**
 * Transactions (board batch 54, approved 2 Jan 2027): every tip, withdrawal, refund and Pro payment,
 * newest first, for search.view. Reading only. A supporter's name and note are never here.
 */
export default function OpsTransactionsPage() {
  const list = useTransactionsList();
  const { allowed, state, shown, loading, failed, filtered, now } = list;
  const { kind } = state;
  const [opened, setOpened] = useState<OpenTransaction | null>(null);

  if (!allowed)
    return (
      <div className="dp ops-now ops-tx">
        <LookHead
          title="Transactions"
          hi="Every payment on TipMe"
          minor={null}
          say="Hidden for your role."
        />
        <LookBanner icon="lock" title="Not part of your role">
          Seeing transactions needs the “search.view” permission.
        </LookBanner>
      </div>
    );
  const words = headWords(kind, failed ? null : (shown?.head ?? null));
  const wait = loadingWords(kind);
  const none = emptyWords(kind, filtered);
  const showing = shown && showingWords(shown.page, shown.perPage, shown.total);
  return (
    <div className="dp ops-now ops-tx">
      <LookHead
        title="Transactions"
        hi={words.hi}
        minor={failed ? null : (shown?.head.amountMinor ?? null)}
        say={!failed && !shown ? wait.say : words.say}
      />
      <p className="dp-sr sr-only" aria-live="polite">
        {shown && !loading && !failed
          ? `${formatCount(shown.total)} ${shown.total === 1 ? 'result' : 'results'}`
          : ''}
      </p>
      <div className="ops-seg ops-tx-tabs" role="group" aria-label="Show">
        {TX_KINDS.map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={one === kind}
            onClick={() => list.tab(one)}
          >
            {TX_TABS[one]}
          </button>
        ))}
      </div>
      <div className="ops-fil ops-tx-fil">
        <form
          role="search"
          aria-label="Find a transaction"
          onSubmit={list.submitSearch}
        >
          <input
            className="ops-inp tm-input"
            type="search"
            aria-label="Search transactions"
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
            placeholder="@username, a name, or …4F2A"
            value={list.text}
            onChange={(event) => list.type(event.target.value)}
          />
        </form>
        {TX_FILTERS[kind].map((filter) => (
          <select
            key={filter.key}
            className="ops-inp tm-input"
            aria-label={filter.label}
            value={state.filters[filter.key] ?? ''}
            onChange={(event) => list.filter(filter.key, event.target.value)}
          >
            <option value="">{filter.any}</option>
            {filter.choices.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        ))}
        <input
          className="ops-inp tm-input"
          type="date"
          aria-label="From"
          value={state.from}
          onChange={(event) => list.change({ from: event.target.value })}
        />
        <input
          className="ops-inp tm-input"
          type="date"
          aria-label="To"
          value={state.to}
          onChange={(event) => list.change({ to: event.target.value })}
        />
        {filtered && (
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-tx-clear"
            onClick={list.clearAll}
          >
            Clear filters
          </button>
        )}
      </div>
      {failed ? (
        <LookBanner
          icon="info"
          title="We couldn’t load the list"
          action={{ label: 'Try again', onClick: list.retry }}
        >
          The connection may have dropped. Your filters are kept.
        </LookBanner>
      ) : !shown ? (
        <p className="ops-mute" role="status">
          {wait.line}
        </p>
      ) : shown.items.length === 0 ? (
        <LookCard title={none.title}>
          <p className="ops-mute">{none.line}</p>
        </LookCard>
      ) : (
        <div aria-busy={loading} data-testid="ops-transactions">
          <LookCard
            title="Newest first"
            right={<span className="ops-mute">{showing}</span>}
          >
            <LookTable
              label="Transactions"
              head={COLUMNS[kind]}
              rows={shown.items.map((row) => ({
                key: row.id,
                cells: cellsOf(row, now),
                onOpen: () => setOpened({ kind: row.kind, id: row.id }),
              }))}
            />
          </LookCard>
          <OpsPager
            page={shown.page}
            perPage={shown.perPage}
            total={shown.total}
            hrefFor={(page) => list.hrefOf({ ...state, page })}
            onPerPage={(perPage) =>
              list.go({
                ...state,
                perPage,
                page: pageAfterPerPage(shown.page, shown.perPage, perPage),
              })
            }
          />
        </div>
      )}
      <TransactionSheet
        open={opened}
        onClose={() => setOpened(null)}
        onOpen={setOpened}
      />
    </div>
  );
}
