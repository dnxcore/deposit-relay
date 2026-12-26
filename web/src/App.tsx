import { useState } from 'react';
import { dollar } from './deployment.ts';
import { FlatPage } from './components/FlatPage.tsx';
import { Home } from './components/Home.tsx';
import { NewFlat } from './components/NewFlat.tsx';
import { Status, useRunner } from './components/bits.tsx';
import { go, useRoute } from './hooks.ts';
import { shortAddress } from './model.ts';
import { act, addFreighter, addKeys, forgetKeys, signerFor, useSession } from './session.ts';
import { getTestMoney, newSecret, openAccounts } from './setup.ts';

function Wallet() {
  const { people, current } = useSession();
  const runner = useRunner();
  const [open, setOpen] = useState(false);
  const me = people.find((p) => p.address === current);

  const newAccount = () =>
    void runner.run(
      'Making a test account…',
      async () => {
        const secret = newSecret();
        const label = `Guest ${people.length + 1}`;
        addKeys([{ label, secret }]);
        const [made] = await openAccounts(dollar, [secret]);
        act(made!.publicKey);
      },
      'New test account with 1,000 test dollars.',
    );

  return (
    <div className="wallet">
      <button className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {me ? me.label : 'Choose account'}
        {me && <span className="wide-only"> · {shortAddress(me.address)}</span>}
      </button>
      {open && (
        <div className="menu card">
          {people.length > 0 && (
            <label>
              Acting as
              <select value={current ?? ''} onChange={(e) => act(e.target.value || null)}>
                <option value="">nobody (just looking)</option>
                {people.map((p) => (
                  <option key={p.address} value={p.address}>
                    {p.label} · {shortAddress(p.address)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button onClick={newAccount} disabled={!!runner.busy}>
            New test account
          </button>
          <button
            className="secondary"
            disabled={!!runner.busy}
            onClick={() => void runner.run('Asking Freighter…', addFreighter, 'Connected.')}
          >
            Connect Freighter
          </button>
          {current && (
            <button
              className="secondary"
              disabled={!!runner.busy}
              onClick={() =>
                void runner.run(
                  'Getting test dollars…',
                  () => getTestMoney(dollar, signerFor(current)),
                  '1,000 test dollars added.',
                )
              }
            >
              Get 1,000 test dollars
            </button>
          )}
          {people.length > 0 && (
            <button className="quiet" onClick={forgetKeys}>
              Forget the test keys in this browser
            </button>
          )}
          <p className="muted">Test keys are kept in this browser. Testnet only.</p>
          <Status runner={runner} />
        </div>
      )}
    </div>
  );
}

export function App() {
  const route = useRoute();
  const flat = /^\/flat\/(C[A-Z2-7]{55})$/.exec(route)?.[1];
  return (
    <>
      <header className="top">
        <a
          className="brand"
          href="#/"
          onClick={(event) => {
            event.preventDefault();
            go('/');
          }}
        >
          Deposit Relay
        </a>
        <span className="tag">testnet</span>
        <Wallet />
      </header>
      <main>
        {flat ? <FlatPage key={flat} id={flat} /> : route === '/new' ? <NewFlat /> : <Home />}
      </main>
    </>
  );
}
