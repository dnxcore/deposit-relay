// Read-only questions Horizon answers better than the contract RPC does.
import { NETWORK } from './network.ts';

export interface Trustline {
  balance: string;
  limit: string;
  authorized: boolean;
}

export interface AccountState {
  exists: boolean;
  /** The account's trustline for the asset, if it has one. */
  line: Trustline | null;
}

export async function accountState(
  account: string,
  code: string,
  issuer: string,
): Promise<AccountState> {
  const response = await fetch(`${NETWORK.horizonUrl}/accounts/${account}`);
  if (response.status === 404) return { exists: false, line: null };
  if (!response.ok) throw new Error(`Horizon answered ${response.status}.`);
  const body = (await response.json()) as {
    balances: {
      asset_code?: string;
      asset_issuer?: string;
      balance: string;
      limit: string;
      is_authorized?: boolean;
    }[];
  };
  const found = body.balances.find((b) => b.asset_code === code && b.asset_issuer === issuer);
  return {
    exists: true,
    line: found
      ? { balance: found.balance, limit: found.limit, authorized: found.is_authorized !== false }
      : null,
  };
}

/**
 * The transaction an account sent in one ledger. An account can have only one there, so this is
 * how a line of a flat's history finds its transaction, long after contract events have expired.
 */
export async function transactionIn(account: string, ledger: number): Promise<string | null> {
  // Contract addresses send nothing themselves.
  if (!account.startsWith('G')) return null;
  // Horizon orders by an id whose top 32 bits are the ledger, so it can start right there.
  const before = (BigInt(ledger + 1) << 32n).toString();
  const response = await fetch(
    `${NETWORK.horizonUrl}/accounts/${account}/transactions?order=desc&limit=5&cursor=${before}`,
  );
  if (!response.ok) return null;
  const body = (await response.json()) as {
    _embedded: { records: { hash: string; ledger: number }[] };
  };
  return body._embedded.records.find((record) => record.ledger === ledger)?.hash ?? null;
}
