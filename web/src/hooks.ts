import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { readFlat, tokenBalance } from './chain/flat.ts';
import { transactionIn } from './chain/horizon.ts';
import { DEDUCTION, type Entry, type Flat } from './model.ts';

/** The part of the address after `#`, so the built page needs no server routes. */
export function useRoute(): string {
  return useSyncExternalStore(
    (listener) => {
      addEventListener('hashchange', listener);
      return () => removeEventListener('hashchange', listener);
    },
    () => location.hash.slice(1) || '/',
  );
}

export const go = (route: string) => {
  location.hash = route;
};

/** Seconds since 1970, a few behind: the ledger's clock trails the browser's. */
export function useNow(): number {
  const read = () => Math.floor(Date.now() / 1000) - 6;
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setNow(read()), 3000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export interface Loaded {
  flat: Flat;
  /** What the token contract says the flat holds. */
  balance: bigint;
}

/** A flat's state, read again every few seconds and whenever `reload` is called. */
export function useFlat(id: string) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const flat = await readFlat(id);
      const balance = await tokenBalance(flat.token, id);
      // A slow earlier read must not overwrite a newer one.
      if (turn !== latest.current) return;
      setData({ flat, balance });
      setError(null);
    } catch (failure) {
      if (turn !== latest.current) return;
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, [id]);

  useEffect(() => {
    setData(null);
    setError(null);
    void reload();
    const timer = setInterval(() => void reload(), 8000);
    return () => clearInterval(timer);
  }, [reload]);

  return { data, error, reload };
}

const found = new Map<string, string>();

/** The transaction behind a line of history, where Horizon can name it. */
export function useTransaction(entry: Entry): string | null {
  const signer = entry.kind === DEDUCTION ? entry.from : entry.to;
  const key = `${signer}:${entry.ledger}`;
  const [hash, setHash] = useState(found.get(key) ?? null);
  useEffect(() => {
    if (found.has(key)) return setHash(found.get(key)!);
    let live = true;
    transactionIn(signer, entry.ledger)
      .then((value) => {
        if (value) found.set(key, value);
        if (live) setHash(value);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key, signer, entry.ledger]);
  return hash;
}
