// Getting test accounts ready: funded, trusting the test dollar, and holding some of it.
import { Operation, Keypair } from '@stellar/stellar-sdk';
import { fund, sendOperations } from './chain/client.ts';
import { drip, trustOperation } from './chain/flat.ts';
import { accountState } from './chain/horizon.ts';
import { keySigner, type Signer } from './chain/signer.ts';

export interface TestDollar {
  code: string;
  issuer: string;
  contract: string;
  faucet: string;
}

export const newSecret = () => Keypair.random().secret();

/**
 * Several new accounts in two transactions: the first is funded by friendbot and creates the
 * others, all of them trust the test dollar, and the faucet gives each 1,000.
 */
export async function openAccounts(dollar: TestDollar, secrets: string[]): Promise<Signer[]> {
  const signers = secrets.map(keySigner);
  const [first, ...rest] = signers as [Signer, ...Signer[]];
  await fund(first.publicKey);
  await sendOperations(
    first,
    [
      ...rest.map((s) =>
        Operation.createAccount({ destination: s.publicKey, startingBalance: '100' }),
      ),
      ...signers.map((s) => trustOperation(dollar.code, dollar.issuer, s.publicKey)),
    ],
    rest,
  );
  await drip(
    dollar.faucet,
    first,
    signers.map((s) => s.publicKey),
  );
  return signers;
}

/** For one account that may or may not exist yet, such as a wallet someone brought. */
export async function getTestMoney(dollar: TestDollar, signer: Signer): Promise<void> {
  await fund(signer.publicKey);
  const state = await accountState(signer.publicKey, dollar.code, dollar.issuer);
  if (!state.line) {
    await sendOperations(signer, [trustOperation(dollar.code, dollar.issuer)]);
  }
  await drip(dollar.faucet, signer, [signer.publicKey]);
}
