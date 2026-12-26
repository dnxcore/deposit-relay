// What a flat looks like and what can be done with it. No network calls, so it is all testable.
// The rules mirror contracts/flat: the contract decides, and this only chooses what to offer.

export interface NewShare {
  name: string;
  holder: string;
  amount: bigint;
}

export interface Share {
  name: string;
  holder: string;
  agreed: bigint;
  held: bigint;
  leaving: boolean;
  approved: string | null | undefined;
  approved_name: string;
  approved_amount: bigint;
  claim: bigint;
  claim_reason: string;
}

export const HANDOVER = 0;
export const DEDUCTION = 1;
export const RETURNED = 2;

export interface Entry {
  kind: number;
  seat: number;
  from: string;
  from_name: string;
  to: string;
  to_name: string;
  amount: bigint;
  note: string;
  ledger: number;
  at: bigint;
}

export interface Flat {
  landlord: string;
  token: string;
  lease_end: bigint;
  claim_window: bigint;
  released: boolean;
  full: boolean;
  shares: Share[];
  history: Entry[];
}

export const UNIT = 10_000_000n;

/** "1,200" or "12.5": a token amount with seven decimals, without trailing zeros. */
export function money(amount: bigint): string {
  const sign = amount < 0n ? '-' : '';
  const value = amount < 0n ? -amount : amount;
  const whole = (value / UNIT).toLocaleString('en-GB');
  const rest = (value % UNIT).toString().padStart(7, '0').replace(/0+$/, '');
  return sign + whole + (rest ? `.${rest}` : '');
}

/** The reverse of `money`. Null for anything that is not a plain positive amount. */
export function parseMoney(text: string): bigint | null {
  const found = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim().replaceAll(',', ''));
  if (!found) return null;
  const amount = BigInt(found[1]!) * UNIT + BigInt((found[2] ?? '').padEnd(7, '0'));
  return amount > 0n ? amount : null;
}

export const pot = (flat: Flat): bigint => flat.shares.reduce((sum, share) => sum + share.held, 0n);

/**
 * filling: waiting for shares to be paid in. running: the lease is on. claims: the lease is over
 * and the landlord may still ask for deductions. closed: shares can be sent home.
 */
export type Phase = 'filling' | 'running' | 'claims' | 'closed';

export function phase(flat: Flat, now: number): Phase {
  const end = Number(flat.lease_end);
  if (flat.released || now >= end + Number(flat.claim_window)) return 'closed';
  if (now >= end) return 'claims';
  return flat.full ? 'running' : 'filling';
}

export const returnsFrom = (flat: Flat): number =>
  Number(flat.lease_end) + (flat.released ? 0 : Number(flat.claim_window));

export const claimLapsesAt = (flat: Flat): number =>
  Number(flat.lease_end) + 2 * Number(flat.claim_window);

export function canClaim(flat: Flat, now: number): boolean {
  const last = Number(flat.lease_end) + Number(flat.claim_window);
  return flat.full && !flat.released && now < last;
}

/** A claim the holder can still accept. */
export const openClaim = (flat: Flat, share: Share, now: number): bigint =>
  now < claimLapsesAt(flat) ? share.claim : 0n;

/**
 * What a refund would pay for a share right now. While the flat is still filling only the holder
 * may ask (`holderOnly`); once shares are due home, anyone may send them.
 */
export function refundable(
  flat: Flat,
  share: Share,
  now: number,
): { amount: bigint; holderOnly: boolean } {
  const due = phase(flat, now) === 'closed';
  if (!due && flat.full) return { amount: 0n, holderOnly: false };
  return { amount: share.held - openClaim(flat, share, now), holderOnly: !due };
}

export interface Roles {
  landlord: boolean;
  /** Seats this account holds. */
  holds: number[];
  /** Seats the landlord has approved this account to take. */
  approvedFor: number[];
}

export function roles(flat: Flat, address: string | null): Roles {
  const seats = (test: (share: Share) => boolean) =>
    flat.shares.flatMap((share, seat) => (test(share) ? [seat] : []));
  return {
    landlord: address === flat.landlord,
    holds: seats((share) => share.holder === address),
    approvedFor: seats((share) => share.leaving && !!address && share.approved === address),
  };
}

/** What the handover will do, shown to the newcomer before they sign. */
export function preview(flat: Flat, seat: number) {
  const share = flat.shares[seat]!;
  return {
    leaver: share.name,
    newcomer: share.approved_name,
    pays: share.approved_amount,
    potBefore: pot(flat),
    potAfter: pot(flat),
    short: share.agreed - share.held,
  };
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

export const isAccount = (text: string) => /^G[A-Z2-7]{55}$/.test(text);

export const bytesOfName = (text: string) => new TextEncoder().encode(text).length;
