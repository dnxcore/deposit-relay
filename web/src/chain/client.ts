import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import { ChainError, explain } from './errors.ts';
import { NETWORK } from './network.ts';
import type { Signer } from './signer.ts';

export interface Sent {
  hash: string;
  ledger: number;
  /** The contract's return value, as plain JavaScript. */
  value: unknown;
}

const INCLUSION_FEE = String(Number(BASE_FEE) * 100);
const server = new rpc.Server(NETWORK.rpcUrl);

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function build(account: Account, operations: xdr.Operation[], fee = INCLUSION_FEE): Transaction {
  const builder = new TransactionBuilder(account, { fee, networkPassphrase: NETWORK.passphrase });
  for (const operation of operations) builder.addOperation(operation);
  return builder.setTimeout(90).build();
}

/** Calls a function without sending a transaction. Nothing is signed or charged. */
export async function view(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<unknown> {
  const nobody = new Account(Keypair.random().publicKey(), '0');
  const call = new Contract(contractId).call(method, ...args);
  const result = await server.simulateTransaction(build(nobody, [call]));
  if (rpc.Api.isSimulationError(result)) throw explain(result.error);
  return result.result ? scValToNative(result.result.retval) : undefined;
}

/** Sends and waits. Null if the network turned it away, so that nothing was applied. */
async function submit(
  signed: Transaction,
): Promise<{ hash: string; done: rpc.Api.GetSuccessfulTransactionResponse } | null> {
  const sent = await server.sendTransaction(signed);
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') return null;
  const done = await server.pollTransaction(sent.hash, {
    attempts: 60,
    sleepStrategy: () => 1000,
  });
  if (done.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash: sent.hash, done };
  if (done.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    throw new ChainError(`Still waiting for transaction ${sent.hash}. Reload before retrying.`);
  }
  return null;
}

/**
 * Simulates, signs and sends one contract operation, then waits for it to be in a ledger.
 *
 * A transaction is prepared against the ledger as it was a few seconds earlier. If the network
 * then turns it away, nothing was applied, so it is prepared afresh. A contract that refuses
 * does so in the simulation, which is reported and never retried.
 */
export async function send(signer: Signer, operation: xdr.Operation): Promise<Sent> {
  for (let attempt = 1; ; attempt++) {
    const account = await server.getAccount(signer.publicKey);
    let prepared: Transaction;
    try {
      prepared = await server.prepareTransaction(build(account, [operation]));
    } catch (error) {
      throw explain(error instanceof Error ? error.message : String(error));
    }
    const result = await submit(await signer.sign(prepared, NETWORK.passphrase));
    if (result) {
      const { hash, done } = result;
      return {
        hash,
        ledger: done.ledger,
        value: done.returnValue ? scValToNative(done.returnValue) : undefined,
      };
    }
    if (attempt >= 3) throw new ChainError('The network did not accept the transaction.');
    await sleep(3000);
  }
}

/** Ordinary account operations (create, trustline), which may need several signatures. */
export async function sendOperations(
  source: Signer,
  operations: xdr.Operation[],
  others: Signer[] = [],
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const account = await server.getAccount(source.publicKey);
    let signed = await source.sign(build(account, operations), NETWORK.passphrase);
    for (const other of others) signed = await other.sign(signed, NETWORK.passphrase);
    const result = await submit(signed);
    if (result) return result.hash;
    if (attempt >= 3) throw new ChainError('The network did not accept the transaction.');
    await sleep(3000);
  }
}

/** Waits until the RPC server knows an account, which lags a ledger behind friendbot. */
async function seen(publicKey: string): Promise<boolean> {
  try {
    await server.getAccount(publicKey);
    return true;
  } catch {
    return false;
  }
}

/** Creates and funds a test account. Does nothing if it already exists. */
export async function fund(publicKey: string): Promise<void> {
  if (await seen(publicKey)) return;
  let failure = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await fetch(`${NETWORK.friendbotUrl}/?addr=${publicKey}`);
      if (!response.ok) failure = `friendbot answered ${response.status}`;
    } catch (error) {
      failure = String(error);
    }
    for (let wait = 0; wait < 8; wait++) {
      if (await seen(publicKey)) return;
      await sleep(1000);
    }
  }
  throw new ChainError(`Could not fund a test account: ${failure || 'it never appeared'}.`);
}
