import { useState } from 'react';
import * as chain from '../chain/flat.ts';
import {
  bytesOfName,
  canClaim,
  isAccount,
  money,
  openClaim,
  parseMoney,
  type Flat,
  type Phase,
} from '../model.ts';
import { signerFor, type Person } from '../session.ts';
import { Address, date, type Runner } from './bits.tsx';

interface Props {
  id: string;
  flat: Flat;
  you: string;
  people: Person[];
  now: number;
  phase: Phase;
  runner: Runner;
}

function Approve({ id, flat, you, people, runner, seat }: Props & { seat: number }) {
  const share = flat.shares[seat]!;
  const [name, setName] = useState('');
  const [newcomer, setNewcomer] = useState('');
  // Keys in this browser that are not already in the flat, to save copying addresses around.
  const outsiders = people.filter(
    (p) => p.address !== flat.landlord && !flat.shares.some((s) => s.holder === p.address),
  );

  if (share.approved) {
    return (
      <div className="task">
        <h3>
          {share.approved_name} is approved for {share.name}’s share
        </h3>
        <p>
          <Address id={share.approved} /> will pay {share.name} {money(share.approved_amount)}.
          Waiting for them.
        </p>
        <button
          className="secondary"
          disabled={!!runner.busy}
          onClick={() =>
            void runner.run(
              'Withdrawing the approval…',
              () => chain.revokeApproval(id, signerFor(you), seat),
              'Approval withdrawn.',
            )
          }
        >
          Withdraw approval
        </button>
      </div>
    );
  }

  return (
    <form
      className="task"
      onSubmit={(event) => {
        event.preventDefault();
        void runner.run(
          'Approving the newcomer…',
          async () => {
            const who = newcomer.trim();
            const called = name.trim();
            if (!called || bytesOfName(called) > 24)
              throw new Error('A name is 1 to 24 characters.');
            if (!isAccount(who)) throw new Error('Enter the newcomer’s address. It starts with G.');
            return chain.approve(id, signerFor(you), seat, who, called, share.held);
          },
          `${name.trim()} is approved.`,
        );
      }}
    >
      <h3>{share.name} is leaving. Who is taking their place?</h3>
      {outsiders.length > 0 && (
        <p className="picks">
          {outsiders.map((person) => (
            <button
              type="button"
              key={person.address}
              className="quiet"
              onClick={() => {
                setNewcomer(person.address);
                setName(person.label);
              }}
            >
              Use {person.label}
            </button>
          ))}
        </p>
      )}
      <div className="row">
        <label>
          Newcomer’s name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="wide">
          Newcomer’s address
          <input
            value={newcomer}
            onChange={(e) => setNewcomer(e.target.value)}
            placeholder="G…"
            spellCheck={false}
          />
        </label>
      </div>
      <p className="muted">
        They will pay {share.name} exactly {money(share.held)}, what the share holds now. Your
        deposit does not change.
      </p>
      <button type="submit" disabled={!!runner.busy}>
        Approve
      </button>
    </form>
  );
}

function Deduct(props: Props) {
  const { id, flat, you, runner, now } = props;
  const [seat, setSeat] = useState(0);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  return (
    <form
      className="task"
      onSubmit={(event) => {
        event.preventDefault();
        void runner.run(
          'Recording the claim…',
          async () => {
            const value = parseMoney(amount);
            if (value === null) throw new Error('Enter an amount above zero.');
            if (bytesOfName(reason) > 80) throw new Error('Keep the reason to 80 characters.');
            return chain.claim(id, signerFor(you), seat, value, reason.trim());
          },
          'Claim recorded. Nothing moves unless the flatmate accepts it.',
        );
      }}
    >
      <h3>Ask for a deduction</h3>
      <div className="row">
        <label>
          From
          <select value={seat} onChange={(e) => setSeat(Number(e.target.value))}>
            {flat.shares.map((share, i) => (
              <option key={i} value={i}>
                {share.name} ({money(share.held)})
              </option>
            ))}
          </select>
        </label>
        <label>
          Amount
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="wide">
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={80} />
        </label>
      </div>
      <p className="muted">
        The flatmate has to accept it. While it is open, their share cannot change hands.
      </p>
      <button type="submit" className="secondary" disabled={!!runner.busy}>
        Ask
      </button>
      {flat.shares.map((share, i) => {
        const open = openClaim(flat, share, now);
        if (open === 0n) return null;
        return (
          <p key={i} className="open-claim">
            Waiting for {share.name} to accept {money(open)}
            {share.claim_reason && <> for “{share.claim_reason}”</>}.{' '}
            <button
              type="button"
              className="quiet"
              disabled={!!runner.busy}
              onClick={() =>
                void runner.run(
                  'Withdrawing the claim…',
                  () => chain.withdrawClaim(id, signerFor(you), i),
                  'Claim withdrawn.',
                )
              }
            >
              Withdraw
            </button>
          </p>
        );
      })}
    </form>
  );
}

export function Landlord(props: Props) {
  const { id, flat, you, now, phase, runner } = props;
  const [sure, setSure] = useState(false);
  const leaving = flat.shares.flatMap((s, seat) => (s.leaving ? [seat] : []));
  return (
    <section className="card panel">
      <h2>Landlord</h2>
      {phase === 'filling' && <p>Waiting for every flatmate to pay their share in.</p>}
      {phase === 'running' && leaving.length === 0 && (
        <p>Nobody has said they are leaving. When someone does, you choose who replaces them.</p>
      )}
      {phase === 'running' && leaving.map((seat) => <Approve key={seat} {...props} seat={seat} />)}
      {canClaim(flat, now) && <Deduct {...props} />}
      {phase !== 'closed' && (
        <div className="task">
          <h3>Release the deposit</h3>
          <p>
            Ends the lease now and lets every share be returned at once. You can make no more claims
            afterwards. If you do nothing, shares can be returned from{' '}
            {date(Number(flat.lease_end) + Number(flat.claim_window))} anyway.
          </p>
          {sure ? (
            <p className="actions">
              <button
                disabled={!!runner.busy}
                onClick={() =>
                  void runner.run(
                    'Releasing the deposit…',
                    () => chain.release(id, signerFor(you)),
                    'Released. Shares can be returned now.',
                  )
                }
              >
                Yes, end the lease and release
              </button>
              <button className="quiet" onClick={() => setSure(false)}>
                Keep it running
              </button>
            </p>
          ) : (
            <button className="secondary" onClick={() => setSure(true)}>
              Release…
            </button>
          )}
        </div>
      )}
      {phase === 'closed' && <p>The flat is closed. Shares can be sent home below.</p>}
    </section>
  );
}
