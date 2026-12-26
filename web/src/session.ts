// Who is using the page: test keys kept in this browser, or Freighter.
//
// The test keys are for Stellar testnet, where the money is not real. They sit in localStorage so
// one person can play landlord, leaver and newcomer. A real flat would use a wallet.
import { Keypair } from '@stellar/stellar-sdk';
import { useSyncExternalStore } from 'react';
import { keySigner, type Signer } from './chain/signer.ts';
import { connectFreighter, freighterSigner } from './wallet.ts';

export interface Key {
  label: string;
  secret: string;
  /** The demo flat this key was made for. */
  flat?: string;
}

export interface Person {
  address: string;
  label: string;
}

interface State {
  keys: Key[];
  freighter: string | null;
  /** The address acting now. */
  current: string | null;
}

const STORE = 'deposit-relay';
const addressOf = (secret: string) => Keypair.fromSecret(secret).publicKey();

function stored(): State {
  try {
    const found = JSON.parse(localStorage.getItem(STORE) ?? '') as Partial<State>;
    return { keys: found.keys ?? [], freighter: null, current: found.current ?? null };
  } catch {
    return { keys: [], freighter: null, current: null };
  }
}

let state: State = stored();
const listeners = new Set<() => void>();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  localStorage.setItem(STORE, JSON.stringify({ keys: state.keys, current: state.current }));
  for (const listener of listeners) listener();
}

export function useSession() {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
  const people: Person[] = snapshot.keys.map((key) => ({
    address: addressOf(key.secret),
    label: key.label,
  }));
  if (snapshot.freighter) people.push({ address: snapshot.freighter, label: 'Freighter' });
  const current = people.some((p) => p.address === snapshot.current) ? snapshot.current : null;
  return { people, current, keys: snapshot.keys };
}

export const act = (address: string | null) => set({ current: address });

export function addKeys(keys: Key[], current?: string): void {
  set({ keys: [...state.keys, ...keys], current: current ?? state.current });
}

/** Demo keys made before their flat existed are tagged with it once it does. */
export function tagKeys(secrets: string[], flat: string): void {
  set({ keys: state.keys.map((k) => (secrets.includes(k.secret) ? { ...k, flat } : k)) });
}

export function forgetKeys(): void {
  set({ keys: [], current: state.freighter });
}

export async function addFreighter(): Promise<void> {
  const address = await connectFreighter();
  set({ freighter: address, current: address });
}

export function signerFor(address: string): Signer {
  if (address === state.freighter) return freighterSigner(address);
  const key = state.keys.find((k) => addressOf(k.secret) === address);
  if (!key) throw new Error('This browser holds no key for that account.');
  return keySigner(key.secret);
}

export const addressFor = addressOf;
