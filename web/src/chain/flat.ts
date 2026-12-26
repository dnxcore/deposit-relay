// Every call the page or a script makes to a flat, the faucet and the test dollar.
import { Address, Asset, Contract, Operation, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import type { Flat, NewShare } from '../model.ts';
import { send, view, type Sent } from './client.ts';
import type { Signer } from './signer.ts';

const u32 = (value: number) => nativeToScVal(value, { type: 'u32' });
const u64 = (value: number) => nativeToScVal(BigInt(value), { type: 'u64' });
const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' });
const text = (value: string) => nativeToScVal(value, { type: 'string' });
const address = (value: string) => new Address(value).toScVal();

const call = (contractId: string, method: string, ...args: xdr.ScVal[]) =>
  new Contract(contractId).call(method, ...args);

/** A `NewShare` as the contract expects it: a map with its fields in name order. */
function newShare(share: NewShare): xdr.ScVal {
  const entry = (key: string, val: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  return xdr.ScVal.scvMap([
    entry('amount', i128(share.amount)),
    entry('holder', address(share.holder)),
    entry('name', text(share.name)),
  ]);
}

export interface NewFlat {
  token: string;
  shares: NewShare[];
  /** Seconds since 1970. */
  leaseEnd: number;
  /** Seconds. */
  claimWindow: number;
}

/** Deploys a flat of one's own. The signer is its landlord. */
export async function createFlat(
  landlord: Signer,
  wasmHash: string,
  terms: NewFlat,
): Promise<Sent & { id: string }> {
  const sent = await send(
    landlord,
    Operation.createCustomContract({
      address: new Address(landlord.publicKey),
      wasmHash: Uint8Array.from(wasmHash.match(/../g)!, (byte) => parseInt(byte, 16)) as Buffer,
      constructorArgs: [
        address(landlord.publicKey),
        address(terms.token),
        xdr.ScVal.scvVec(terms.shares.map(newShare)),
        u64(terms.leaseEnd),
        u64(terms.claimWindow),
      ],
    }),
  );
  return { ...sent, id: sent.value as string };
}

export async function readFlat(flatId: string): Promise<Flat> {
  return (await view(flatId, 'flat')) as Flat;
}

export async function tokenBalance(token: string, holder: string): Promise<bigint> {
  return (await view(token, 'balance', [address(holder)])) as bigint;
}

const act = (flatId: string, signer: Signer, method: string, ...args: xdr.ScVal[]) =>
  send(signer, call(flatId, method, ...args));

export const payIn = (flat: string, who: Signer, seat: number) =>
  act(flat, who, 'pay_in', u32(seat));
export const markLeaving = (flat: string, who: Signer, seat: number) =>
  act(flat, who, 'mark_leaving', u32(seat));
export const cancelLeaving = (flat: string, who: Signer, seat: number) =>
  act(flat, who, 'cancel_leaving', u32(seat));
export const approve = (
  flat: string,
  landlord: Signer,
  seat: number,
  newcomer: string,
  name: string,
  amount: bigint,
) => act(flat, landlord, 'approve', u32(seat), address(newcomer), text(name), i128(amount));
export const revokeApproval = (flat: string, landlord: Signer, seat: number) =>
  act(flat, landlord, 'revoke_approval', u32(seat));
export const takeOver = (flat: string, newcomer: Signer, seat: number, amount: bigint) =>
  act(flat, newcomer, 'take_over', u32(seat), address(newcomer.publicKey), i128(amount));
export const claim = (
  flat: string,
  landlord: Signer,
  seat: number,
  amount: bigint,
  reason: string,
) => act(flat, landlord, 'claim', u32(seat), i128(amount), text(reason));
export const withdrawClaim = (flat: string, landlord: Signer, seat: number) =>
  act(flat, landlord, 'withdraw_claim', u32(seat));
export const acceptClaim = (flat: string, holder: Signer, seat: number, amount: bigint) =>
  act(flat, holder, 'accept_claim', u32(seat), i128(amount));
export const release = (flat: string, landlord: Signer) => act(flat, landlord, 'release');
export const refund = (flat: string, anyone: Signer, seat: number) =>
  act(flat, anyone, 'refund', u32(seat));
export const keepAlive = (flat: string, anyone: Signer) => act(flat, anyone, 'keep_alive');

/** Test dollars for up to eight accounts, each of which already has a trustline. */
export const drip = (faucet: string, anyone: Signer, to: string[]) =>
  send(anyone, call(faucet, 'drip', xdr.ScVal.scvVec(to.map(address))));

export const trustOperation = (code: string, issuer: string, source?: string) =>
  Operation.changeTrust({ asset: new Asset(code, issuer), source });
