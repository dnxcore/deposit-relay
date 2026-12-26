import { explorer } from '../chain/network.ts';
import { useTransaction } from '../hooks.ts';
import { DEDUCTION, HANDOVER, money, type Entry } from '../model.ts';
import { Address, date, TxLink } from './bits.tsx';

function Line({ entry }: { entry: Entry }) {
  const hash = useTransaction(entry);
  return (
    <li>
      <p className="when">{date(Number(entry.at))}</p>
      <p>
        {entry.kind === HANDOVER ? (
          <>
            <strong>{entry.to_name}</strong> took <strong>{entry.from_name}</strong>’s place and
            paid {entry.from_name} {money(entry.amount)}. <Address id={entry.from} /> →{' '}
            <Address id={entry.to} />
          </>
        ) : entry.kind === DEDUCTION ? (
          <>
            <strong>{entry.from_name}</strong> accepted a deduction of {money(entry.amount)}
            {entry.note && <> for “{entry.note}”</>}, paid to the landlord.
          </>
        ) : (
          <>
            {money(entry.amount)} returned to <strong>{entry.to_name}</strong>.
          </>
        )}
      </p>
      <p className="proof">
        {hash ? (
          <TxLink hash={hash} />
        ) : (
          <a href={explorer.ledger(entry.ledger)} target="_blank" rel="noreferrer">
            Ledger {entry.ledger} ↗
          </a>
        )}
      </p>
    </li>
  );
}

export function History({ entries }: { entries: Entry[] }) {
  return (
    <section className="card">
      <h2>History</h2>
      {entries.length === 0 ? (
        <p className="muted">No handovers, deductions or returns yet.</p>
      ) : (
        <ol className="history">
          {[...entries].reverse().map((entry) => (
            <Line key={`${entry.ledger}-${entry.seat}-${entry.kind}`} entry={entry} />
          ))}
        </ol>
      )}
    </section>
  );
}
