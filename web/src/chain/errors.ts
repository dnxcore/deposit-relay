/** The contract's own error numbers, in words. They match `Error` in contracts/flat. */
export const FLAT_ERRORS: Record<number, string> = {
  1: 'There is no such share in this flat.',
  2: 'A flat needs 1 to 8 flatmates, each a different account with an amount above zero, none of them the landlord.',
  3: 'A name is 1 to 24 characters, and a reason at most 80.',
  4: 'The lease has to end in the future, within five years, with a claim window of up to 60 days.',
  5: 'Not every flatmate has paid in yet.',
  6: 'The lease is over, so this can no longer be done.',
  7: 'This share is already paid in full.',
  8: 'That account cannot receive the test dollar: it has no trustline for it, or it is frozen.',
  9: 'This share is not marked as leaving.',
  10: 'A deduction is open on this share. It has to be accepted or withdrawn first.',
  11: 'The newcomer cannot be the landlord or the person leaving.',
  12: 'The landlord has not approved this account for this share.',
  13: 'The amount has changed since it was agreed. Nothing was paid.',
  14: 'There is no open deduction on this share.',
  15: 'A deduction has to be above zero and no more than the share holds.',
  16: 'The time for new deductions has passed.',
  17: 'There is nothing to return for this share.',
  18: 'Too early: the deposit is locked until the claim window after the lease has passed.',
  19: 'The flat has already been released.',
};

export class ChainError extends Error {
  /** The flat contract's own error number, when it was the flat that said no. */
  readonly code: number | null;

  constructor(message: string, code: number | null = null) {
    super(message);
    this.name = 'ChainError';
    this.code = code;
  }
}

/** Turns a failed simulation into something a flatmate can read. */
export function explain(raw: string): ChainError {
  // The token contract numbers its errors too, so its two common refusals go by their words.
  if (/trustline entry is missing|account entry is missing/i.test(raw)) {
    return new ChainError(FLAT_ERRORS[8]!, 8);
  }
  if (/balance is not sufficient/i.test(raw)) {
    return new ChainError('Not enough test dollars in this account.');
  }
  const found = /Error\(Contract, #(\d+)\)/.exec(raw);
  const known = found ? FLAT_ERRORS[Number(found[1])] : undefined;
  if (known) return new ChainError(known, Number(found![1]));
  return new ChainError(`The network refused the transaction: ${raw.split('\n')[0] ?? raw}`);
}
