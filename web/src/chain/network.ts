import { Networks } from '@stellar/stellar-sdk';

/** Testnet only. Nothing here can be pointed at real money. */
export const NETWORK = {
  name: 'testnet',
  passphrase: Networks.TESTNET,
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  friendbotUrl: 'https://friendbot.stellar.org',
  explorerUrl: 'https://stellar.expert/explorer/testnet',
} as const;

export const explorer = {
  contract: (id: string) => `${NETWORK.explorerUrl}/contract/${id}`,
  account: (id: string) => `${NETWORK.explorerUrl}/account/${id}`,
  tx: (hash: string) => `${NETWORK.explorerUrl}/tx/${hash}`,
  ledger: (sequence: number) => `${NETWORK.explorerUrl}/ledger/${sequence}`,
  address: (id: string) => (id.startsWith('C') ? explorer.contract(id) : explorer.account(id)),
};
