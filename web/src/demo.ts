// "Start a demo flat": five fresh testnet accounts and a real flat with three shares paid in.
import { createFlat, payIn } from './chain/flat.ts';
import { dollar, flatWasm } from './deployment.ts';
import { UNIT } from './model.ts';
import { addKeys, addressFor, tagKeys } from './session.ts';
import { newSecret, openAccounts } from './setup.ts';

export const DEMO_PEOPLE = ['Landlord', 'Ravi', 'Meera', 'Tom', 'Asha'] as const;
export const DEMO_SHARE = 400n * UNIT;
const YEAR = 365 * 24 * 60 * 60;
const TWO_WEEKS = 14 * 24 * 60 * 60;

/** Returns the new flat's id. `step` reports what is happening. */
export async function startDemo(step: (text: string) => void): Promise<string> {
  const keys = DEMO_PEOPLE.map((label) => ({ label, secret: newSecret() }));
  // Kept from the start, so nothing is lost if a later step fails.
  addKeys(keys);

  step('Creating five test accounts: a landlord, Ravi, Meera, Tom and Asha…');
  const [landlord, ravi, meera, tom] = await openAccounts(
    dollar,
    keys.map((k) => k.secret),
  );
  const tenants = [ravi!, meera!, tom!];

  step('Deploying the flat contract, signed by the landlord…');
  const flat = await createFlat(landlord!, flatWasm, {
    token: dollar.contract,
    shares: tenants.map((tenant, i) => ({
      name: DEMO_PEOPLE[i + 1]!,
      holder: tenant.publicKey,
      amount: DEMO_SHARE,
    })),
    leaseEnd: Math.floor(Date.now() / 1000) + YEAR,
    claimWindow: TWO_WEEKS,
  });
  tagKeys(
    keys.map((k) => k.secret),
    flat.id,
  );

  step('Ravi, Meera and Tom each pay in 400…');
  await Promise.all(tenants.map((tenant, seat) => payIn(flat.id, tenant, seat)));

  addKeys([], addressFor(keys[1]!.secret));
  return flat.id;
}
