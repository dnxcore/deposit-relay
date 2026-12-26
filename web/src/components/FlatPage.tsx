import { useState } from 'react';
import { keepAlive, refund } from '../chain/flat.ts';
import { dollar } from '../deployment.ts';
import { useFlat, useNow } from '../hooks.ts';
import { money, phase, pot, refundable, returnsFrom, roles, type Flat } from '../model.ts';
import { act, addressFor, signerFor, useSession, type Person } from '../session.ts';
import { Address, Copy, date, Money, Status, useRunner, type Runner } from './bits.tsx';
import { History } from './History.tsx';
import { Holder } from './Holder.tsx';
import { Landlord } from './Landlord.tsx';
import { HandedOver, Newcomer, type Done } from './Newcomer.tsx';
import { Shares } from './Shares.tsx';

const PHASES = {
  filling: 'Waiting for shares to be paid in',
  running: 'Lease running',
  claims: 'Lease over, claims open',
  closed: 'Closed: shares can go home',
};

/** What an account is to this flat, for the role switcher. */
function part(flat: Flat, person: Person): string | null {
  const is = roles(flat, person.address);
  if (is.landlord) return 'landlord';
  if (is.holds.length) return flat.shares[is.holds[0]!]!.name;
  if (is.approvedFor.length) return flat.shares[is.approvedFor[0]!]!.approved_name;
  return null;
}

/** Once shares are due, anyone may send them home: the money can only reach the holder. */
function SendHome({
  id,
  flat,
  you,
  now,
  runner,
}: {
  id: string;
  flat: Flat;
  you: string | null;
  now: number;
  runner: Runner;
}) {
  const due = flat.shares
    .map((share, seat) => ({ share, seat, back: refundable(flat, share, now) }))
    .filter((row) => row.back.amount > 0n);
  return (
    <section className="card panel">
      <h2>Send shares home</h2>
      {due.length === 0 ? (
        <p>Nothing left to send right now.</p>
      ) : (
        <>
          <p>Anyone can press these. The money can only go to the flatmate named.</p>
          {!you && <p className="muted">Choose an account above to send the transaction.</p>}
          {due.map(({ share, seat, back }) => (
            <button
              key={seat}
              disabled={!you || !!runner.busy}
              onClick={() =>
                void runner.run(
                  `Returning ${share.name}’s share…`,
                  () => refund(id, signerFor(you!), seat),
                  `${money(back.amount)} returned to ${share.name}.`,
                )
              }
            >
              Return {money(back.amount)} to {share.name}
            </button>
          ))}
        </>
      )}
    </section>
  );
}

export function FlatPage({ id }: { id: string }) {
  const { data, error, reload } = useFlat(id);
  const { people, current, keys } = useSession();
  const now = useNow();
  const runner = useRunner(reload);
  const [done, setDone] = useState<Done | null>(null);

  if (!data) {
    return error ? (
      <p className="notice bad" role="alert">
        Could not read this flat: {error}
      </p>
    ) : (
      <p className="notice working">
        <span className="spinner" /> Reading the flat from testnet…
      </p>
    );
  }

  const { flat, balance } = data;
  const state = phase(flat, now);
  const is = roles(flat, current);
  // Keys made for this flat always get a button; keys made for another flat are left out.
  const madeFor = new Map(keys.map((key) => [addressFor(key.secret), key.flat]));
  const known = people.flatMap((person) => {
    const as = part(flat, person);
    return as || madeFor.get(person.address) === id ? [{ ...person, as: as ?? person.label }] : [];
  });
  const candidates = people.filter((person) => (madeFor.get(person.address) ?? id) === id);
  const nothingToDo =
    !is.landlord && is.holds.length === 0 && is.approvedFor.length === 0 && state !== 'closed';

  return (
    <>
      <header className="pot">
        <div>
          <p className="muted">The flat’s deposit</p>
          <p className="pot-amount" data-testid="pot">
            <Money amount={balance} /> <small>{dollar.code}</small>
          </p>
          {balance !== pot(flat) && (
            <p className="muted">
              {money(pot(flat))} belongs to shares; the rest was sent in by mistake.
            </p>
          )}
        </div>
        <div className="pot-facts">
          <p>
            <span className={`tag ${state === 'running' ? 'ok' : ''}`}>{PHASES[state]}</span>
          </p>
          <p>
            {state === 'filling' || state === 'running' ? 'Lease ends' : 'Lease ended'}{' '}
            {date(Number(flat.lease_end))}
          </p>
          {state !== 'closed' && <p>Returns by {date(returnsFrom(flat))} at the latest</p>}
          <p>
            Contract <Address id={id} /> · landlord <Address id={flat.landlord} />
          </p>
        </div>
      </header>

      <Shares flat={flat} you={current} now={now} />

      {known.length > 0 && (
        <nav className="roles" aria-label="Act as">
          <span>Act as</span>
          {known.map((person) => (
            <button
              key={person.address}
              className={person.address === current ? 'chip on' : 'chip'}
              aria-pressed={person.address === current}
              onClick={() => act(person.address)}
            >
              {person.as === 'landlord' ? 'Landlord' : person.as}
            </button>
          ))}
        </nav>
      )}

      {done && <HandedOver done={done} />}
      <Status runner={runner} />

      {current && is.approvedFor.length > 0 && state === 'running' && (
        <Newcomer
          key={current}
          id={id}
          flat={flat}
          balance={balance}
          you={current}
          seat={is.approvedFor[0]!}
          runner={runner}
          onDone={setDone}
        />
      )}
      {current && is.landlord && (
        <Landlord
          id={id}
          flat={flat}
          you={current}
          people={candidates}
          now={now}
          phase={state}
          runner={runner}
        />
      )}
      {current &&
        is.holds.map((seat) => (
          <Holder
            key={`${current}-${seat}`}
            id={id}
            flat={flat}
            you={current}
            seat={seat}
            now={now}
            phase={state}
            runner={runner}
          />
        ))}
      {state === 'closed' && (
        <SendHome id={id} flat={flat} you={current} now={now} runner={runner} />
      )}

      {nothingToDo && (
        <section className="card panel">
          <h2>{current ? 'Moving in?' : 'Are you in this flat?'}</h2>
          {current ? (
            <>
              <p>
                To take the place of someone who is leaving, give the landlord your address. Once
                they approve you, your button appears here.
              </p>
              <p className="row">
                <code>{current}</code> <Copy text={current} />
              </p>
            </>
          ) : (
            <p>
              Anyone can read this page. To act, choose a test account at the top, or connect
              Freighter.
            </p>
          )}
        </section>
      )}

      <History entries={flat.history} />

      <section className="card">
        <h2>Share this flat</h2>
        <p className="row">
          <code>{id}</code> <Copy text={`${location.origin}${location.pathname}#/flat/${id}`} />
        </p>
        <p className="muted">
          A lease can outlast the network’s storage lifetime. Every action renews it, and anyone can
          renew it here.{' '}
          <button
            className="quiet"
            disabled={!current || !!runner.busy}
            onClick={() =>
              void runner.run(
                'Renewing storage…',
                () => keepAlive(id, signerFor(current!)),
                'Storage renewed.',
              )
            }
          >
            Keep alive
          </button>
        </p>
      </section>
    </>
  );
}
