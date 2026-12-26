import { useState } from 'react';
import * as chain from '../chain/flat.ts';
import { dollar } from '../deployment.ts';
import { money, preview, UNIT, type Flat } from '../model.ts';
import { signerFor } from '../session.ts';
import { getTestMoney } from '../setup.ts';
import { TxLink, type Runner } from './bits.tsx';
import { useAccount } from './Holder.tsx';

export interface Done {
  hash: string;
  leaver: string;
  newcomer: string;
  amount: bigint;
  potBefore: bigint;
  potAfter: bigint;
}

interface Props {
  id: string;
  flat: Flat;
  balance: bigint;
  you: string;
  seat: number;
  runner: Runner;
  onDone: (done: Done) => void;
}

/** The newcomer's side of the handover: what will happen, and the one button that does it. */
export function Newcomer({ id, flat, balance, you, seat, runner, onDone }: Props) {
  const view = preview(flat, seat);
  const account = useAccount(you, runner.outcome);
  const has = account?.line ? Number(account.line.balance) : 0;
  const enough = has >= Number(view.pays) / Number(UNIT);
  const [pressed, setPressed] = useState(false);

  return (
    <section className="card panel take">
      <h2>Take {view.leaver}’s place</h2>
      <table className="change">
        <thead>
          <tr>
            <th></th>
            <th>Now</th>
            <th>After one press</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>The share is in the name of</th>
            <td>{view.leaver}</td>
            <td>{view.newcomer}</td>
          </tr>
          <tr>
            <th>{view.leaver} receives</th>
            <td>—</td>
            <td>{money(view.pays)} from you</td>
          </tr>
          <tr>
            <th>The landlord’s deposit</th>
            <td>{money(balance)}</td>
            <td>{money(balance)}</td>
          </tr>
        </tbody>
      </table>
      {view.short > 0n && (
        <p className="muted">
          This share is {money(view.short)} short after a deduction. You pay only what it holds, and
          can top it up afterwards.
        </p>
      )}
      {account && !enough && (
        <p>
          You have {has} test dollars.{' '}
          <button
            className="quiet"
            disabled={!!runner.busy}
            onClick={() =>
              void runner.run(
                'Getting test dollars…',
                () => getTestMoney(dollar, signerFor(you)),
                'You have 1,000 more test dollars.',
              )
            }
          >
            Get test dollars
          </button>
        </p>
      )}
      <button
        className="big"
        disabled={!!runner.busy || !enough || pressed}
        onClick={() => {
          setPressed(true);
          void runner
            .run(
              'Handing over…',
              async () => {
                const sent = await chain.takeOver(id, signerFor(you), seat, view.pays);
                onDone({
                  hash: sent.hash,
                  leaver: view.leaver,
                  newcomer: view.newcomer,
                  amount: view.pays,
                  potBefore: balance,
                  potAfter: await chain.tokenBalance(flat.token, id),
                });
                return sent;
              },
              // The card above says what happened.
              '',
            )
            .finally(() => setPressed(false));
        }}
      >
        Take {view.leaver}’s place — pay {money(view.pays)}
      </button>
      <p className="muted">
        You sign for this share at this price. If either changes first, nothing is paid.
      </p>
    </section>
  );
}

export function HandedOver({ done }: { done: Done }) {
  return (
    <section className="card handed" role="status">
      <h2>
        {done.newcomer} now holds {done.leaver}’s share
      </h2>
      <dl>
        <div>
          <dt>{done.leaver} received</dt>
          <dd>+{money(done.amount)}</dd>
        </div>
        <div>
          <dt>Pot before</dt>
          <dd>{money(done.potBefore)}</dd>
        </div>
        <div>
          <dt>Pot after</dt>
          <dd>{money(done.potAfter)}</dd>
        </div>
      </dl>
      <p>
        One transaction: <TxLink hash={done.hash}>see it on the explorer</TxLink>
      </p>
    </section>
  );
}
