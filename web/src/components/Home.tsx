import { useState } from 'react';
import { startDemo } from '../demo.ts';
import { exampleFlat } from '../deployment.ts';
import { go } from '../hooks.ts';
import { Status, useRunner } from './bits.tsx';

export function Home() {
  const runner = useRunner();
  const [step, setStep] = useState('');
  const [id, setId] = useState('');

  const demo = () =>
    void runner.run(
      'Setting up a flat on testnet. This takes about half a minute.',
      async () => {
        const flat = await startDemo(setStep);
        go(`/flat/${flat}`);
      },
      'Ready.',
    );

  return (
    <>
      <section className="hero">
        <h1>Move out of a shared flat without waiting for the deposit.</h1>
        <p>
          The flatmate moving in pays the one moving out, the share changes name, and the landlord’s
          deposit stays whole. One transaction on Stellar.
        </p>
        <div className="actions">
          <button onClick={demo} disabled={!!runner.busy}>
            Start a demo flat
          </button>
          <a className="button secondary" href="#/new">
            Set up your own flat
          </a>
          <a className="button secondary" href={`#/flat/${exampleFlat}`}>
            See a finished handover
          </a>
        </div>
        {runner.busy && step && <p className="step">{step}</p>}
        <Status runner={runner} />
      </section>

      <ol className="how">
        <li>
          <h3>One pot, named shares</h3>
          <p>The landlord sets up the flat. Each flatmate pays their own share into it.</p>
        </li>
        <li>
          <h3>Leaving? Say so</h3>
          <p>The landlord approves the newcomer, at exactly what the share holds.</p>
        </li>
        <li>
          <h3>One press</h3>
          <p>The newcomer pays the leaver directly and takes the share. The pot doesn’t move.</p>
        </li>
      </ol>

      <form
        className="card open-flat"
        onSubmit={(event) => {
          event.preventDefault();
          if (/^C[A-Z2-7]{55}$/.test(id.trim())) go(`/flat/${id.trim()}`);
        }}
      >
        <label htmlFor="flat-id">Been sent a flat? Paste its id</label>
        <div className="row">
          <input
            id="flat-id"
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder="C…"
            spellCheck={false}
          />
          <button type="submit" className="secondary">
            Open
          </button>
        </div>
      </form>

      <p className="fineprint">
        Testnet only, with a test dollar that is worth nothing. Some places require a deposit to be
        held in an official protection scheme; this contract is not one, and cannot hold those
        deposits.
      </p>
    </>
  );
}
