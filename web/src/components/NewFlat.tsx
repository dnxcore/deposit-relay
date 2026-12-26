import { useState } from 'react';
import { createFlat } from '../chain/flat.ts';
import { accountState } from '../chain/horizon.ts';
import { dollar, flatWasm } from '../deployment.ts';
import { go } from '../hooks.ts';
import { bytesOfName, isAccount, parseMoney } from '../model.ts';
import { act, addKeys, signerFor, useSession } from '../session.ts';
import { getTestMoney, newSecret, openAccounts } from '../setup.ts';
import { Status, useRunner } from './bits.tsx';

interface Row {
  name: string;
  address: string;
  amount: string;
}

const blank = (): Row => ({ name: '', address: '', amount: '400' });

/** A date and time field's value, a number of days from now, in the browser's own zone. */
function local(daysAhead: number): string {
  const when = new Date(Date.now() + daysAhead * 86_400_000);
  return new Date(when.getTime() - when.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function NewFlat() {
  const { current, people } = useSession();
  const runner = useRunner();
  const [rows, setRows] = useState<Row[]>([blank(), blank(), blank()]);
  const [end, setEnd] = useState(() => local(365));
  const [window_, setWindow] = useState(String(14 * 86_400));

  const change = (index: number, part: Partial<Row>) =>
    setRows((all) => all.map((row, i) => (i === index ? { ...row, ...part } : row)));

  const asLandlord = () =>
    void runner.run(
      'Making a test account for the landlord…',
      async () => {
        const secret = newSecret();
        addKeys([{ label: 'Landlord', secret }]);
        const [made] = await openAccounts(dollar, [secret]);
        act(made!.publicKey);
      },
      'You are now acting as the new landlord.',
    );

  const testFlatmates = () =>
    void runner.run(
      'Making test accounts for the empty rows…',
      async () => {
        const names = ['Ravi', 'Meera', 'Tom', 'Sam', 'Kim', 'Lee', 'Ana', 'Jo'];
        const empty = rows.flatMap((row, i) => (row.address ? [] : [i]));
        if (empty.length === 0) return;
        const keys = empty.map((i) => ({
          label: rows[i]!.name || names[i]!,
          secret: newSecret(),
        }));
        addKeys(keys);
        const made = await openAccounts(
          dollar,
          keys.map((k) => k.secret),
        );
        setRows((all) =>
          all.map((row, i) => {
            const at = empty.indexOf(i);
            return at < 0 ? row : { ...row, name: keys[at]!.label, address: made[at]!.publicKey };
          }),
        );
      },
      'Test flatmates are ready, each with 1,000 test dollars.',
    );

  const create = () =>
    void runner.run(
      'Deploying your flat…',
      async () => {
        if (!current) throw new Error('Choose who you are first: the landlord signs this.');
        const shares = rows.map((row, i) => {
          const name = row.name.trim();
          const holder = row.address.trim();
          const amount = parseMoney(row.amount);
          if (!name || bytesOfName(name) > 24) {
            throw new Error(`Flatmate ${i + 1}: a name is 1 to 24 characters.`);
          }
          if (!isAccount(holder)) {
            throw new Error(`${name}: an account address starts with G and has 56 characters.`);
          }
          if (amount === null) throw new Error(`${name}: enter a share above zero.`);
          return { name, holder, amount };
        });
        const leaseEnd = Math.floor(new Date(end).getTime() / 1000);
        if (!(leaseEnd > Date.now() / 1000)) throw new Error('The lease has to end in the future.');
        // Creates the landlord's account and trustline if they are missing: deductions are paid
        // to the landlord, so the contract insists they can receive the dollar.
        const state = await accountState(current, dollar.code, dollar.issuer);
        if (!state.line) await getTestMoney(dollar, signerFor(current));
        const made = await createFlat(signerFor(current), flatWasm, {
          token: dollar.contract,
          shares,
          leaseEnd,
          claimWindow: Number(window_),
        });
        go(`/flat/${made.id}`);
      },
      'Your flat is set up.',
    );

  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <h2>Set up a flat</h2>
      <p>
        You sign this as the landlord. Ask each flatmate for their address. Names are public and
        permanent on the ledger, so use a first name or a nickname.
      </p>
      <p>
        Landlord:{' '}
        <strong>{people.find((p) => p.address === current)?.label ?? 'nobody yet'}</strong>{' '}
        <button type="button" className="quiet" onClick={asLandlord} disabled={!!runner.busy}>
          Make a test landlord
        </button>
      </p>

      {rows.map((row, i) => (
        <fieldset key={i} className="row flatmate">
          <legend>Flatmate {i + 1}</legend>
          <label>
            Name
            <input value={row.name} onChange={(e) => change(i, { name: e.target.value })} />
          </label>
          <label className="wide">
            Address
            <input
              value={row.address}
              onChange={(e) => change(i, { address: e.target.value })}
              placeholder="G…"
              spellCheck={false}
            />
          </label>
          <label>
            Share
            <input
              inputMode="decimal"
              value={row.amount}
              onChange={(e) => change(i, { amount: e.target.value })}
            />
          </label>
          {rows.length > 1 && (
            <button
              type="button"
              className="quiet"
              onClick={() => setRows((all) => all.filter((_, at) => at !== i))}
            >
              Remove
            </button>
          )}
        </fieldset>
      ))}
      <p>
        <button
          type="button"
          className="quiet"
          disabled={rows.length >= 8}
          onClick={() => setRows((all) => [...all, blank()])}
        >
          Add a flatmate
        </button>{' '}
        <button type="button" className="quiet" onClick={testFlatmates} disabled={!!runner.busy}>
          Fill empty rows with test flatmates
        </button>
      </p>

      <div className="row">
        <label>
          Lease ends
          <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label>
          Time to claim deductions afterwards
          <select value={window_} onChange={(e) => setWindow(e.target.value)}>
            <option value={14 * 86_400}>14 days</option>
            <option value={30 * 86_400}>30 days</option>
            <option value={60 * 86_400}>60 days</option>
            <option value={60}>1 minute (to try the end of a lease)</option>
          </select>
        </label>
      </div>

      <button type="submit" disabled={!!runner.busy}>
        Deploy the flat
      </button>
      <Status runner={runner} />
    </form>
  );
}
