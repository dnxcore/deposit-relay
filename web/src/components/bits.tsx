import { useState, type ReactNode } from 'react';
import type { Sent } from '../chain/client.ts';
import { explorer } from '../chain/network.ts';
import { money, shortAddress } from '../model.ts';

export function Address({ id, name }: { id: string; name?: string }) {
  return (
    <a className="address" href={explorer.address(id)} target="_blank" rel="noreferrer" title={id}>
      {name ?? shortAddress(id)}
    </a>
  );
}

export function TxLink({ hash, children }: { hash: string; children?: ReactNode }) {
  return (
    <a href={explorer.tx(hash)} target="_blank" rel="noreferrer">
      {children ?? 'Transaction'} ↗
    </a>
  );
}

export const Money = ({ amount }: { amount: bigint }) => (
  <span className="money">{money(amount)}</span>
);

export const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="quiet"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setDone(true));
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export interface Outcome {
  text: string;
  hash?: string;
}

export interface Runner {
  busy: string | null;
  error: string | null;
  outcome: Outcome | null;
  /** Runs one action at a time, and reports how it went. */
  run: (doing: string, action: () => Promise<Sent | void>, done: string) => Promise<boolean>;
}

export function useRunner(after?: () => Promise<void>): Runner {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const run: Runner['run'] = async (doing, action, done) => {
    setBusy(doing);
    setError(null);
    setOutcome(null);
    try {
      const sent = await action();
      await after?.();
      setOutcome({ text: done, hash: sent ? sent.hash : undefined });
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, outcome, run };
}

export function Status({ runner }: { runner: Runner }) {
  return (
    <div className="status" aria-live="polite">
      {runner.busy && (
        <p className="notice working">
          <span className="spinner" /> {runner.busy}
        </p>
      )}
      {runner.error && (
        <p className="notice bad" role="alert">
          {runner.error}
        </p>
      )}
      {runner.outcome?.text && (
        <p className="notice good">
          {runner.outcome.text} {runner.outcome.hash && <TxLink hash={runner.outcome.hash} />}
        </p>
      )}
    </div>
  );
}
