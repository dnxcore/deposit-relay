import record from '../../deployments/testnet.json' with { type: 'json' };
import type { TestDollar } from './setup.ts';

export const dollar: TestDollar = record.dollar;
export const flatWasm: string = record.flatWasm;
/** The finished flat the deploy script made, for anyone to look at. */
export const exampleFlat: string = record.demo.id;
