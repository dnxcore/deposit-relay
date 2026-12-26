// Deploys the test dollar, its faucet and the flat code to testnet, then runs two real flats whose
// transactions anyone can check: one with a handover and a deduction, and one where the landlord
// never acts. Secret keys are made here, used, and thrown away.
//
//   stellar contract build && npm run deploy
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Address, Asset, Keypair, Operation } from '@stellar/stellar-sdk';
import { fund, send, sleep } from '../web/src/chain/client.ts';
import * as flat from '../web/src/chain/flat.ts';
import { NETWORK } from '../web/src/chain/network.ts';
import { keySigner, type Signer } from '../web/src/chain/signer.ts';
import { UNIT } from '../web/src/model.ts';
import { newSecret, openAccounts, type TestDollar } from '../web/src/setup.ts';

const DAY = 24 * 60 * 60;
const SHARE = 400n * UNIT;
const now = () => Math.floor(Date.now() / 1000);
const log = (text: string) => console.log(`· ${text}`);
const wasm = (name: string) => readFileSync(`target/wasm32v1-none/release/${name}.wasm`);
const toHex = (value: unknown) => Buffer.from(value as Uint8Array).toString('hex');

async function upload(who: Signer, name: string): Promise<string> {
  const sent = await send(who, Operation.uploadContractWasm({ wasm: wasm(name) }));
  return toHex(sent.value);
}

async function deployDollar(): Promise<{ dollar: TestDollar; tx: Record<string, string> }> {
  const issuer = keySigner(Keypair.random().secret());
  await fund(issuer.publicKey);
  const asset = new Asset('DEMOUSD', issuer.publicKey);
  const contract = asset.contractId(NETWORK.passphrase);
  const sac = await send(issuer, Operation.createStellarAssetContract({ asset }));
  log(`test dollar ${contract}`);

  const faucetWasm = await upload(issuer, 'faucet');
  const created = await send(
    issuer,
    Operation.createCustomContract({
      address: new Address(issuer.publicKey),
      wasmHash: Buffer.from(faucetWasm, 'hex'),
      constructorArgs: [new Address(contract).toScVal()],
    }),
  );
  const faucet = created.value as string;
  // From here only the faucet can mint through the token contract.
  const admin = await send(
    issuer,
    Operation.invokeContractFunction({
      contract,
      function: 'set_admin',
      args: [new Address(faucet).toScVal()],
    }),
  );
  log(`faucet ${faucet}`);
  return {
    dollar: { code: 'DEMOUSD', issuer: issuer.publicKey, contract, faucet },
    tx: { token: sac.hash, faucet: created.hash, faucetAdmin: admin.hash },
  };
}

/** A flat of three, a handover from Ravi to Asha, then a deduction from Tom and his top-up. */
async function handoverFlat(dollar: TestDollar, wasmHash: string) {
  const [landlord, ravi, meera, tom, asha] = (await openAccounts(
    dollar,
    Array.from({ length: 5 }, newSecret),
  )) as [Signer, Signer, Signer, Signer, Signer];
  const flatmates = [
    ['Ravi', ravi],
    ['Meera', meera],
    ['Tom', tom],
  ] as const;
  const created = await flat.createFlat(landlord, wasmHash, {
    token: dollar.contract,
    shares: flatmates.map(([name, s]) => ({ name, holder: s.publicKey, amount: SHARE })),
    leaseEnd: now() + 365 * DAY,
    claimWindow: 14 * DAY,
  });
  log(`flat ${created.id}`);
  const paid = await Promise.all(flatmates.map(([, s], seat) => flat.payIn(created.id, s, seat)));

  const potBefore = await flat.tokenBalance(dollar.contract, created.id);
  const marked = await flat.markLeaving(created.id, ravi, 0);
  const approved = await flat.approve(created.id, landlord, 0, asha.publicKey, 'Asha', SHARE);
  const raviBefore = await flat.tokenBalance(dollar.contract, ravi.publicKey);
  const ashaBefore = await flat.tokenBalance(dollar.contract, asha.publicKey);
  const took = await flat.takeOver(created.id, asha, 0, SHARE);
  const potAfter = await flat.tokenBalance(dollar.contract, created.id);
  const raviGot = (await flat.tokenBalance(dollar.contract, ravi.publicKey)) - raviBefore;
  const ashaPaid = ashaBefore - (await flat.tokenBalance(dollar.contract, asha.publicKey));
  if (potBefore !== potAfter || raviGot !== SHARE || ashaPaid !== SHARE) {
    throw new Error(`Handover went wrong: pot ${potBefore} to ${potAfter}, Ravi got ${raviGot}`);
  }
  log(`handover ${took.hash}`);

  const claimed = await flat.claim(created.id, landlord, 2, 30n * UNIT, 'Lost front door key');
  const accepted = await flat.acceptClaim(created.id, tom, 2, 30n * UNIT);
  const toppedUp = await flat.payIn(created.id, tom, 2);

  return {
    id: created.id,
    landlord: landlord.publicKey,
    people: {
      Ravi: ravi.publicKey,
      Meera: meera.publicKey,
      Tom: tom.publicKey,
      Asha: asha.publicKey,
    },
    tx: {
      deploy: created.hash,
      payInRavi: paid[0]!.hash,
      payInMeera: paid[1]!.hash,
      payInTom: paid[2]!.hash,
      markLeaving: marked.hash,
      approve: approved.hash,
      takeOver: took.hash,
      claim: claimed.hash,
      acceptClaim: accepted.hash,
      topUp: toppedUp.hash,
    },
  };
}

/** A short lease whose landlord does nothing. A stranger sends both shares home. */
async function silentLandlordFlat(dollar: TestDollar, wasmHash: string) {
  const [landlord, kim, lee, stranger] = (await openAccounts(
    dollar,
    Array.from({ length: 4 }, newSecret),
  )) as [Signer, Signer, Signer, Signer];
  const leaseEnd = now() + 90;
  const created = await flat.createFlat(landlord, wasmHash, {
    token: dollar.contract,
    shares: [
      { name: 'Kim', holder: kim.publicKey, amount: SHARE },
      { name: 'Lee', holder: lee.publicKey, amount: SHARE },
    ],
    leaseEnd,
    claimWindow: 30,
  });
  await Promise.all([flat.payIn(created.id, kim, 0), flat.payIn(created.id, lee, 1)]);
  log(`silent-landlord flat ${created.id}, waiting for its lease and claim window to pass`);
  while (now() < leaseEnd + 40) await sleep(5000);
  const first = await flat.refund(created.id, stranger, 0);
  const second = await flat.refund(created.id, stranger, 1);
  const left = await flat.tokenBalance(dollar.contract, created.id);
  if (left !== 0n) throw new Error(`The pot still holds ${left}`);
  return {
    id: created.id,
    landlord: landlord.publicKey,
    sentBy: stranger.publicKey,
    tx: { deploy: created.hash, refundKim: first.hash, refundLee: second.hash },
  };
}

const { dollar, tx } = await deployDollar();
const deployer = keySigner(Keypair.random().secret());
await fund(deployer.publicKey);
const flatWasm = await upload(deployer, 'flat');
log(`flat code ${flatWasm}`);
const [demo, silent] = await Promise.all([
  handoverFlat(dollar, flatWasm),
  silentLandlordFlat(dollar, flatWasm),
]);

mkdirSync('deployments', { recursive: true });
const record = {
  network: NETWORK.name,
  deployedAt: new Date().toISOString(),
  dollar,
  flatWasm,
  tx,
  demo,
  silent,
};
writeFileSync('deployments/testnet.json', `${JSON.stringify(record, null, 2)}\n`);
log('wrote deployments/testnet.json');
