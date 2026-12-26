// Checks what deployments/testnet.json claims against testnet itself. Reads only.
//
//   npm run verify
import { readFileSync } from 'node:fs';
import { view } from '../web/src/chain/client.ts';
import { readFlat, tokenBalance } from '../web/src/chain/flat.ts';
import { NETWORK } from '../web/src/chain/network.ts';
import { HANDOVER, money, pot, UNIT } from '../web/src/model.ts';

const record = JSON.parse(readFileSync('deployments/testnet.json', 'utf8'));
let failures = 0;

function check(ok: boolean, text: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failures++;
}

async function horizon<T>(path: string): Promise<T> {
  const response = await fetch(`${NETWORK.horizonUrl}${path}`);
  if (!response.ok) throw new Error(`Horizon answered ${response.status} for ${path}`);
  return (await response.json()) as T;
}

interface Effect {
  type: string;
  account?: string;
  contract?: string;
  amount?: string;
}

const hashes: [string, string][] = [
  ...Object.entries<string>(record.tx),
  ...Object.entries<string>(record.demo.tx),
  ...Object.entries<string>(record.silent.tx),
];
for (const [label, hash] of hashes) {
  const tx = await horizon<{ successful: boolean }>(`/transactions/${hash}`);
  check(tx.successful, `${label.padEnd(12)} ${hash}`);
}

const symbol = await view(record.dollar.contract, 'symbol');
check(symbol === 'DEMOUSD', `test dollar ${record.dollar.contract}`);
const faucetToken = await view(record.dollar.faucet, 'token');
check(faucetToken === record.dollar.contract, `faucet ${record.dollar.faucet}`);

const demo = await readFlat(record.demo.id);
const balance = await tokenBalance(record.dollar.contract, record.demo.id);
check(demo.token === record.dollar.contract, `flat ${record.demo.id} uses the test dollar`);
check(balance === pot(demo), `its balance, ${money(balance)}, is the sum of its shares`);
const handover = demo.history.find((line) => line.kind === HANDOVER);
check(
  handover?.from === record.demo.people.Ravi &&
    handover?.to === record.demo.people.Asha &&
    handover?.amount === 400n * UNIT &&
    demo.shares[0]?.holder === record.demo.people.Asha,
  'its history shows Asha taking over from Ravi for 400, and the share now names Asha',
);

// The claim the project makes: in one transaction, Asha pays Ravi and the pot is untouched.
const effects = (
  await horizon<{ _embedded: { records: Effect[] } }>(
    `/transactions/${record.demo.tx.takeOver}/effects?limit=50`,
  )
)._embedded.records;
const moved = (type: string, account: string) =>
  effects.some((e) => e.type === type && e.account === account && e.amount === '400.0000000');
check(moved('account_debited', record.demo.people.Asha), 'the handover debits Asha 400');
check(moved('account_credited', record.demo.people.Ravi), 'and credits Ravi 400');
check(
  !effects.some((e) => e.type.startsWith('contract_')),
  'and nothing enters or leaves the flat contract',
);

const silent = await readFlat(record.silent.id);
check(
  pot(silent) === 0n && (await tokenBalance(record.dollar.contract, record.silent.id)) === 0n,
  `silent-landlord flat ${record.silent.id} has returned everything`,
);
check(
  record.silent.sentBy !== record.silent.landlord && !silent.released,
  'without the landlord releasing it',
);

console.log(failures ? `\n${failures} checks failed.` : '\nEverything resolves.');
process.exit(failures ? 1 : 0);
