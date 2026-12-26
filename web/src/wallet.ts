// Freighter, for people who would rather sign with their own testnet wallet.
import { walletSigner, type Signer } from './chain/signer.ts';
import { NETWORK } from './chain/network.ts';

/** Loaded only when someone uses Freighter. */
const freighter = () => import('@stellar/freighter-api');

async function signXdr(address: string, xdr: string, passphrase: string): Promise<string> {
  const { signTransaction } = await freighter();
  const signed = await signTransaction(xdr, { networkPassphrase: passphrase, address });
  if (signed.error) throw new Error(`Freighter did not sign: ${signed.error.message}`);
  return signed.signedTxXdr;
}

export function freighterSigner(address: string): Signer {
  return walletSigner(address, (xdr, passphrase) => signXdr(address, xdr, passphrase));
}

export async function connectFreighter(): Promise<string> {
  const { getNetworkDetails, isConnected, requestAccess } = await freighter();
  const present = await isConnected();
  if (present.error || !present.isConnected) {
    throw new Error('Freighter was not found in this browser. Test keys work without it.');
  }
  const access = await requestAccess();
  if (access.error) throw new Error(`Freighter said no: ${access.error.message}`);
  const details = await getNetworkDetails();
  if (details.error || details.networkPassphrase !== NETWORK.passphrase) {
    throw new Error(`Switch Freighter to ${NETWORK.name}, then connect again.`);
  }
  return access.address;
}
