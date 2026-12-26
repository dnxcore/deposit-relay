import { describe, expect, it } from 'vitest';
import { explain } from './chain/errors.ts';
import {
  canClaim,
  money,
  parseMoney,
  phase,
  pot,
  preview,
  refundable,
  roles,
  UNIT,
  type Flat,
  type Share,
} from './model.ts';

const share = (name: string, holder: string, part: Partial<Share> = {}): Share => ({
  name,
  holder,
  agreed: 400n * UNIT,
  held: 400n * UNIT,
  leaving: false,
  approved: undefined,
  approved_name: '',
  approved_amount: 0n,
  claim: 0n,
  claim_reason: '',
  ...part,
});

const flat = (part: Partial<Flat> = {}): Flat => ({
  landlord: 'LANDLORD',
  token: 'TOKEN',
  lease_end: 1000n,
  claim_window: 100n,
  released: false,
  full: true,
  shares: [share('Ravi', 'RAVI'), share('Meera', 'MEERA'), share('Tom', 'TOM')],
  history: [],
  ...part,
});

describe('money', () => {
  it('writes seven-decimal amounts plainly', () => {
    expect(money(1200n * UNIT)).toBe('1,200');
    expect(money(125n * (UNIT / 10n))).toBe('12.5');
    expect(money(1n)).toBe('0.0000001');
    expect(money(0n)).toBe('0');
  });
  it('reads them back, and refuses anything else', () => {
    expect(parseMoney('1,200')).toBe(1200n * UNIT);
    expect(parseMoney(' 0.0000001 ')).toBe(1n);
    for (const bad of ['', '0', '-5', '1e3', '1.00000001', 'ten']) {
      expect(parseMoney(bad), bad).toBeNull();
    }
  });
});

describe('the life of a flat', () => {
  it('goes from filling to running to claims to closed', () => {
    expect(phase(flat({ full: false }), 10)).toBe('filling');
    expect(phase(flat(), 999)).toBe('running');
    expect(phase(flat(), 1000)).toBe('claims');
    expect(phase(flat(), 1100)).toBe('closed');
    expect(phase(flat({ released: true }), 10)).toBe('closed');
  });
  it('lets the landlord claim until the window shuts, and not after a release', () => {
    expect(canClaim(flat(), 1099)).toBe(true);
    expect(canClaim(flat(), 1100)).toBe(false);
    expect(canClaim(flat({ released: true }), 10)).toBe(false);
    expect(canClaim(flat({ full: false }), 10)).toBe(false);
  });
});

describe('returning a share', () => {
  const claimed = share('Ravi', 'RAVI', { claim: 100n * UNIT });

  it('is locked while the lease runs', () => {
    expect(refundable(flat(), claimed, 500).amount).toBe(0n);
  });
  it('is the holder’s to take back while the flat is still filling', () => {
    const filling = flat({ full: false });
    expect(refundable(filling, share('Ravi', 'RAVI'), 500)).toEqual({
      amount: 400n * UNIT,
      holderOnly: true,
    });
  });
  it('holds an open claim back until it lapses', () => {
    expect(refundable(flat(), claimed, 1100)).toEqual({ amount: 300n * UNIT, holderOnly: false });
    expect(refundable(flat(), claimed, 1200).amount).toBe(400n * UNIT);
  });
});

describe('who is who', () => {
  const approved = flat({
    shares: [
      share('Ravi', 'RAVI', {
        leaving: true,
        approved: 'ASHA',
        approved_name: 'Asha',
        approved_amount: 400n * UNIT,
      }),
      share('Meera', 'MEERA'),
    ],
  });

  it('finds the landlord, the holders and the newcomer', () => {
    expect(roles(approved, 'LANDLORD').landlord).toBe(true);
    expect(roles(approved, 'MEERA').holds).toEqual([1]);
    expect(roles(approved, 'ASHA').approvedFor).toEqual([0]);
    expect(roles(approved, null)).toEqual({ landlord: false, holds: [], approvedFor: [] });
  });
  it('previews a handover that leaves the pot alone', () => {
    const view = preview(approved, 0);
    expect(view).toMatchObject({ leaver: 'Ravi', newcomer: 'Asha', pays: 400n * UNIT });
    expect(view.potBefore).toBe(view.potAfter);
    expect(pot(approved)).toBe(800n * UNIT);
  });
});

describe('refusals in words', () => {
  it('names the flat’s own errors', () => {
    expect(explain('HostError: Error(Contract, #13)').message).toMatch(/amount has changed/);
  });
  it('recognises the token’s refusals, whatever their numbers', () => {
    expect(explain('Error(Contract, #13) trustline entry is missing for account').code).toBe(8);
    expect(explain('Error(Contract, #10) balance is not sufficient to spend').message).toBe(
      'Not enough test dollars in this account.',
    );
  });
});
