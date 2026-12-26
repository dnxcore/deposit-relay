import { useEffect, useState } from 'react';
import * as chain from '../chain/flat.ts';
import { sendOperations } from '../chain/client.ts';
import { accountState, type AccountState } from '../chain/horizon.ts';
import { dollar } from '../deployment.ts';
import {
  claimLapsesAt,
  money,
  openClaim,
  refundable,
  UNIT,
  type Flat,
  type Phase,
} from '../model.ts';
import { signerFor } from '../session.ts';
import { getTestMoney } from '../setup.ts';
import { date, type Runner } from './bits.tsx';

interface Props {
  id: string;
  flat: Flat;
  you: string;
  seat: number;
  now: number;
  phase: Phase;
  runner: Runner;
}

/** Whether an account can receive `amount` more of the test dollar, and if not, why. */
export function cannotReceive(state: AccountState, amount: bigint): string | null {
  if (!state.exists) return 'This account does not exist on testnet yet.';
  if (!state.line) return 'This account has no trustline for the test dollar.';
  if (!state.line.authorized) return 'The token’s issuer has frozen this account.';
  const room =
    Number(state.line.limit) - Number(state.line.balance) - Number(amount) / Number(UNIT);
  return room < 0 ? 'This account’s trustline limit is too low to receive the money.' : null;
}

export function useAccount(address: string, again: unknown): AccountState | null {
  const [state, setState] = useState<AccountState | null>(null);
  useEffect(() => {
    let live = true;
    accountState(address, dollar.code, dollar.issuer)
      .then((value) => live && setState(value))
      .catch(() => live && setState(null));
    return () => {
      live = false;
    };
  }, [address, again]);
  return state;
}

export function Holder({ id, flat, you, seat, now, phase, runner }: Props) {
  const share = flat.shares[seat]!;
  const account = useAccount(you, runner.outcome);
  const claim = openClaim(flat, share, now);
  const back = refundable(flat, share, now);
  const short = share.agreed - share.held;
  const blocked = account ? cannotReceive(account, share.held) : null;
  const busy = !!runner.busy;

  return (
    <section className="card panel">
      <h2>
        {share.name}’s share: {money(share.held)}
      </h2>

      {(phase === 'filling' || phase === 'running') && short > 0n && (
        <div className="task">
          <h3>{flat.full ? `Top up ${money(short)}` : `Pay your share of ${money(short)}`}</h3>
          <p>It goes into the flat’s contract, not to the landlord.</p>
          <button
            disabled={busy}
            onClick={() =>
              void runner.run('Paying in…', () => chain.payIn(id, signerFor(you), seat), 'Paid in.')
            }
          >
            Pay {money(short)} in
          </button>{' '}
          <button
            className="quiet"
            disabled={busy}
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
        </div>
      )}

      {claim > 0n && (
        <div className="task alert">
          <h3>The landlord asks to deduct {money(claim)}</h3>
          <p>
            {share.claim_reason ? `“${share.claim_reason}”` : 'No reason given.'} Nothing is paid
            unless you accept. If you don’t, that amount stays held until{' '}
            {date(claimLapsesAt(flat))}, then it is yours again.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void runner.run(
                'Accepting the deduction…',
                () => chain.acceptClaim(id, signerFor(you), seat, claim),
                `${money(claim)} paid to the landlord.`,
              )
            }
          >
            Accept and pay {money(claim)}
          </button>
        </div>
      )}

      {phase === 'running' && !share.leaving && (
        <div className="task">
          <h3>Moving out?</h3>
          {blocked ? (
            <>
              <p className="notice bad">
                {blocked} The newcomer could not pay you, so fix this first.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  void runner.run(
                    'Adding the trustline…',
                    async () => {
                      await sendOperations(signerFor(you), [
                        chain.trustOperation(dollar.code, dollar.issuer),
                      ]);
                    },
                    'Your account can receive test dollars now.',
                  )
                }
              >
                Add the trustline
              </button>
            </>
          ) : (
            <p className="muted">
              {account ? '✓ Your account can receive the newcomer’s payment.' : 'Checking…'}
            </p>
          )}
          <button
            disabled={busy || !account || !!blocked}
            onClick={() =>
              void runner.run(
                'Marking your share as leaving…',
                () => chain.markLeaving(id, signerFor(you), seat),
                'Marked as leaving. The landlord can approve your replacement.',
              )
            }
          >
            I’m moving out
          </button>
        </div>
      )}

      {share.leaving && phase === 'running' && (
        <div className="task">
          <h3>You are leaving</h3>
          <p>
            {share.approved
              ? `The landlord approved ${share.approved_name}. When they press the button, ${money(share.approved_amount)} comes straight to you.`
              : 'Waiting for the landlord to approve your replacement.'}
          </p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void runner.run(
                'Updating your share…',
                () => chain.cancelLeaving(id, signerFor(you), seat),
                'You are staying.',
              )
            }
          >
            I’m staying after all
          </button>
        </div>
      )}

      {phase === 'claims' && claim === 0n && (
        <p>
          The lease is over. The landlord has until{' '}
          {date(Number(flat.lease_end) + Number(flat.claim_window))} to ask for deductions, then
          your share can be returned.
        </p>
      )}

      {back.amount > 0n && back.holderOnly && (
        <div className="task">
          <h3>Changed your mind?</h3>
          <p>Until every share is paid in, you can take yours back.</p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void runner.run(
                'Returning your share…',
                () => chain.refund(id, signerFor(you), seat),
                'Your share is back in your account.',
              )
            }
          >
            Take {money(back.amount)} back
          </button>
        </div>
      )}
    </section>
  );
}
